import { Injectable } from '@nestjs/common';
import { CREDENTIAL_TYPES, type CredentialResolver } from '@repo/shared';
import { NodeExecutionError } from '../errors/node-execution.error';
import { SafeHttpService } from '../http/safe-http.service';

export interface GoogleApiRequest {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  url: string;
  accessToken: string;
  body?: unknown;
  timeoutMs: number;
  signal?: AbortSignal;
}

/**
 * Thin Google REST client shared by the Gmail and Sheets nodes.
 *
 * Design points:
 *  - it goes through SafeHttpService, so the same timeout, response-size cap and
 *    header-hygiene rules apply as to the user-facing HTTP node;
 *  - the access token is passed in per call and never stored on the instance;
 *  - Google's error envelope is mapped to the engine's error model here, once,
 *    including the retryability decision (429/5xx retryable, 400/403 not).
 */
@Injectable()
export class GoogleApiService {
  constructor(private readonly http: SafeHttpService) {}

  /**
   * Resolves the OAuth access token for a node.
   *
   * The resolver (Phase 3) decrypts the credential and refreshes the access token if
   * it is close to expiry, so this method always returns a usable token or throws a
   * readable error. Nodes ask for a token by credential id and never see, store, or
   * refresh one themselves.
   */
  async resolveAccessToken(
    credentials: CredentialResolver,
    credentialId: string | null,
    nodeLabel: string,
  ): Promise<string> {
    if (!credentialId) {
      throw new NodeExecutionError(
        `"${nodeLabel}" needs a Google credential. Connect one on the Credentials page ` +
          'and select it on this node.',
        { code: 'CREDENTIAL_REQUIRED', retryable: false },
      );
    }

    const data = await credentials.resolve(credentialId, [CREDENTIAL_TYPES.GOOGLE_OAUTH2]);
    const accessToken = data.accessToken;
    if (!accessToken) {
      throw new NodeExecutionError(
        `Credential "${credentialId}" does not contain a Google access token`,
        { code: 'CREDENTIAL_INVALID', retryable: false },
      );
    }
    return accessToken;
  }

  async request(request: GoogleApiRequest): Promise<unknown> {
    const response = await this.http.request({
      method: request.method,
      url: request.url,
      headers: {
        authorization: `Bearer ${request.accessToken}`,
        ...(request.body !== undefined ? { 'content-type': 'application/json' } : {}),
        accept: 'application/json',
      },
      ...(request.body !== undefined ? { body: JSON.stringify(request.body) } : {}),
      timeoutMs: request.timeoutMs,
      ...(request.signal ? { signal: request.signal } : {}),
    });

    if (response.status >= 400) {
      throw new NodeExecutionError(
        `Google API error ${response.status}: ${extractGoogleErrorMessage(response.body)}`,
        {
          code: `GOOGLE_API_${response.status}`,
          // 429 and 5xx are transient; 400/401/403/404 mean the request or the
          // credential is wrong and will fail identically on a retry.
          retryable: response.status === 429 || response.status >= 500,
        },
      );
    }

    return response.body;
  }
}

/** Google returns `{ error: { message } }`; fall back to a generic line. */
function extractGoogleErrorMessage(body: unknown): string {
  if (body !== null && typeof body === 'object' && 'error' in body) {
    const error = (body as { error: unknown }).error;
    if (error !== null && typeof error === 'object' && 'message' in error) {
      const message = (error as { message: unknown }).message;
      if (typeof message === 'string') return message;
    }
  }
  if (typeof body === 'string' && body.length > 0) return body.slice(0, 300);
  return 'request rejected';
}
