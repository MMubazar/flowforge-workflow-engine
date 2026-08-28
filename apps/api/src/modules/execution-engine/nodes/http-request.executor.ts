import { Injectable } from '@nestjs/common';
import {
  CREDENTIAL_TYPES,
  NODE_TYPES,
  createNodeData,
  type HttpRequestConfig,
  type NodeExecutionResult,
} from '@repo/shared';
import { HttpRequestError, NodeExecutionError } from '../errors/node-execution.error';
import { SafeHttpService } from '../http/safe-http.service';
import type {
  INodeExecutor,
  NodeExecutionContext,
} from '../interfaces/node-executor.interface';

const BODYLESS_METHODS = new Set(['GET', 'DELETE']);

/**
 * Sends one outbound HTTP request. Expressions are supported in the URL, in every
 * header value and anywhere inside the body template.
 *
 * Security notes:
 *  - the URL never reaches `fetch` directly; SafeHttpService applies the SSRF guard
 *    to it and to every redirect hop;
 *  - request headers are never logged or persisted (they are the most likely place
 *    for a user to paste a token before credentials exist);
 *  - the response body is `unknown` — we do not pretend to know a third party's schema.
 *
 * Phase 1 policy: a 4xx/5xx response fails the node and stops the execution.
 * Per-node error policies (continue / error branch) arrive in Phase 3.
 */
@Injectable()
export class HttpRequestExecutor implements INodeExecutor<HttpRequestConfig> {
  readonly type = NODE_TYPES.HTTP_REQUEST;

  constructor(private readonly http: SafeHttpService) {}

  async execute(context: NodeExecutionContext<HttpRequestConfig>): Promise<NodeExecutionResult> {
    const config = context.node.data.config;

    const url = context.expressions.resolveString(config.url).trim();
    if (url.length === 0) {
      throw new NodeExecutionError('URL is empty after resolving expressions', {
        code: 'HTTP_URL_EMPTY',
      });
    }

    const headers = this.buildHeaders(context);
    await this.applyCredential(context, headers);
    const body = this.buildBody(context, headers);

    context.logger.info(`${config.method} request`, { url: stripQuery(url) });

    const response = await this.http.request({
      method: config.method,
      url,
      headers,
      body,
      // The node's own timeout never outlives the engine's per-node deadline.
      timeoutMs: Math.min(config.timeoutMs, context.node.data.runtime.timeoutMs),
      signal: context.signal,
    });

    if (response.truncated) {
      context.logger.warn('Response body was truncated by the size limit');
    }

    if (response.status >= 400) {
      throw new HttpRequestError(
        `Request failed with status ${response.status} ${response.statusText}`.trim(),
        {
          code: 'HTTP_STATUS_ERROR',
          // 429 and 5xx are the remote service asking us to come back later; a 4xx
          // is our request being wrong and will fail identically on a retry.
          retryable: response.status === 429 || response.status >= 500,
        },
      );
    }

    return {
      output: createNodeData({
        status: response.status,
        body: response.body,
      }),
    };
  }

  /**
   * Adds the configured credential's header.
   *
   * Applied *after* the user's own headers so a credential always wins over a
   * hand-typed value, and never logged: the resolved value is a live secret that
   * exists only for the duration of this call.
   */
  private async applyCredential(
    context: NodeExecutionContext<HttpRequestConfig>,
    headers: Record<string, string>,
  ): Promise<void> {
    const { credentialId } = context.node.data.config;
    if (credentialId === null) return;

    const data = await context.credentials.resolve(credentialId, [
      CREDENTIAL_TYPES.HTTP_HEADER_AUTH,
    ]);

    const name = data.headerName?.trim();
    const value = data.headerValue;
    if (!name || value === undefined) {
      throw new NodeExecutionError(
        'The selected credential does not contain a header name and value',
        { code: 'CREDENTIAL_INVALID' },
      );
    }

    // Drop any same-named header the user typed, case-insensitively.
    for (const key of Object.keys(headers)) {
      if (key.toLowerCase() === name.toLowerCase()) delete headers[key];
    }
    headers[name] = value;

    context.logger.debug('Applied credential header', { header: name });
  }

  private buildHeaders(context: NodeExecutionContext<HttpRequestConfig>): Record<string, string> {
    const { headers, contentType, method } = context.node.data.config;
    const result: Record<string, string> = {};

    for (const header of headers) {
      const key = header.key.trim();
      if (key.length === 0) continue;
      result[key] = context.expressions.resolveString(header.value);
    }

    const hasContentType = Object.keys(result).some(
      (key) => key.toLowerCase() === 'content-type',
    );
    if (!hasContentType && contentType !== 'none' && !BODYLESS_METHODS.has(method)) {
      result['content-type'] = contentType === 'json' ? 'application/json' : 'text/plain';
    }

    return result;
  }

  private buildBody(
    context: NodeExecutionContext<HttpRequestConfig>,
    headers: Record<string, string>,
  ): string | undefined {
    const { method, body, contentType } = context.node.data.config;

    if (BODYLESS_METHODS.has(method) || contentType === 'none') return undefined;

    const resolved = context.expressions.resolveString(body).trim();
    if (resolved.length === 0) return undefined;

    if (contentType === 'json') {
      // Validate here so the user gets "your template is not valid JSON" instead of
      // a confusing 400 from the remote service.
      try {
        JSON.parse(resolved);
      } catch (error) {
        throw new NodeExecutionError(
          `Request body is not valid JSON after resolving expressions: ${
            error instanceof Error ? error.message : 'parse error'
          }`,
          { code: 'HTTP_BODY_INVALID_JSON' },
        );
      }
    }

    void headers;
    return resolved;
  }
}

/** Query strings can carry tokens, so only the origin+path is ever logged. */
function stripQuery(rawUrl: string): string {
  try {
    const url = new URL(rawUrl);
    return `${url.origin}${url.pathname}`;
  } catch {
    return '[unparseable url]';
  }
}
