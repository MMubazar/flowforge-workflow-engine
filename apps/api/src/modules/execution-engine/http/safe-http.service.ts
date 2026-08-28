import { Injectable } from '@nestjs/common';
import { AppConfigService } from '../../../config/app-config.service';
import { HttpRequestError } from '../errors/node-execution.error';
import { SsrfGuardService } from './ssrf-guard.service';

export interface SafeHttpRequest {
  method: string;
  url: string;
  headers: Record<string, string>;
  /** Already-serialized body, or undefined for bodiless methods. */
  body?: string;
  timeoutMs: number;
  signal?: AbortSignal;
}

export interface SafeHttpResponse {
  status: number;
  statusText: string;
  /** Parsed JSON when the response is JSON, otherwise the raw text. Never `any`. */
  body: unknown;
  contentType: string | null;
  truncated: boolean;
}

const BODYLESS_METHODS = new Set(['GET', 'HEAD']);

/**
 * The only outbound HTTP client available to node executors.
 *
 * Responsibilities kept here (so no executor can forget them):
 *  - SSRF validation of the initial URL and of every redirect hop;
 *  - hard timeout;
 *  - response size cap with streaming read;
 *  - JSON parsing that yields `unknown`, never `any`;
 *  - response headers are NOT returned, so `set-cookie` / auth echoes cannot leak
 *    into persisted node results.
 */
@Injectable()
export class SafeHttpService {
  constructor(
    private readonly ssrfGuard: SsrfGuardService,
    private readonly config: AppConfigService,
  ) {}

  async request(request: SafeHttpRequest): Promise<SafeHttpResponse> {
    const { allowPrivateNetwork, maxRedirects, maxResponseBytes } = this.config.httpNode;

    const timeoutSignal = AbortSignal.timeout(request.timeoutMs);
    const signal = request.signal
      ? AbortSignal.any([timeoutSignal, request.signal])
      : timeoutSignal;

    let currentUrl = request.url;
    let currentMethod = request.method.toUpperCase();
    let currentBody = BODYLESS_METHODS.has(currentMethod) ? undefined : request.body;

    for (let hop = 0; hop <= maxRedirects; hop += 1) {
      const checked = await this.ssrfGuard.check(currentUrl, allowPrivateNetwork);

      let response: Response;
      try {
        response = await fetch(checked.url, {
          method: currentMethod,
          headers: request.headers,
          body: currentBody,
          redirect: 'manual',
          signal,
        });
      } catch (error) {
        throw this.toRequestError(error, checked.url, request.timeoutMs);
      }

      if (isRedirect(response.status)) {
        const location = response.headers.get('location');
        if (!location) {
          throw new HttpRequestError(
            `Received ${response.status} redirect without a Location header from ${checked.url.host}`,
          );
        }
        if (hop === maxRedirects) {
          throw new HttpRequestError(`Too many redirects (limit ${maxRedirects})`);
        }

        // 303, and 301/302 on POST, degrade to GET per fetch semantics.
        if (response.status === 303 || (currentMethod === 'POST' && response.status !== 307 && response.status !== 308)) {
          currentMethod = 'GET';
          currentBody = undefined;
        }
        // Re-validated on the next loop iteration — this is what stops an
        // open redirect from being used to reach an internal address.
        currentUrl = new URL(location, checked.url).toString();
        continue;
      }

      const { text, truncated } = await this.readBody(response, maxResponseBytes, checked.url);
      const contentType = response.headers.get('content-type');

      return {
        status: response.status,
        statusText: response.statusText,
        body: parseBody(text, contentType),
        contentType,
        truncated,
      };
    }

    throw new HttpRequestError(`Too many redirects (limit ${maxRedirects})`);
  }

  private async readBody(
    response: Response,
    maxBytes: number,
    url: URL,
  ): Promise<{ text: string; truncated: boolean }> {
    if (!response.body) return { text: '', truncated: false };

    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let received = 0;
    let truncated = false;

    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value) continue;

        if (received + value.byteLength > maxBytes) {
          chunks.push(value.subarray(0, Math.max(0, maxBytes - received)));
          received = maxBytes;
          truncated = true;
          break;
        }
        chunks.push(value);
        received += value.byteLength;
      }
    } catch (error) {
      throw this.toRequestError(error, url, 0);
    } finally {
      await reader.cancel().catch(() => undefined);
    }

    return { text: Buffer.concat(chunks).toString('utf8'), truncated };
  }

  /**
   * Transport-level failures are retryable: a timeout or a dropped connection may
   * succeed on a second attempt, so the engine's node-level retry can act on them.
   */
  private toRequestError(error: unknown, url: URL, timeoutMs: number): HttpRequestError {
    if (error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')) {
      return new HttpRequestError(`Request to ${url.host} was aborted after ${timeoutMs}ms`, {
        code: 'HTTP_REQUEST_TIMEOUT',
        cause: error,
        retryable: true,
      });
    }
    const reason = error instanceof Error ? error.message : 'unknown error';
    return new HttpRequestError(`Request to ${url.host} failed: ${reason}`, {
      cause: error,
      retryable: true,
    });
  }
}

function isRedirect(status: number): boolean {
  return status === 301 || status === 302 || status === 303 || status === 307 || status === 308;
}

/**
 * Third-party responses have no schema we control, so the parsed value is
 * `unknown` and stays that way all the way into the node output (§15).
 */
function parseBody(text: string, contentType: string | null): unknown {
  if (text.length === 0) return null;

  const looksJson = contentType?.toLowerCase().includes('json') ?? false;
  if (!looksJson) return text;

  try {
    return JSON.parse(text) as unknown;
  } catch {
    // A JSON content-type with an unparseable body: keep the raw text rather than failing.
    return text;
  }
}
