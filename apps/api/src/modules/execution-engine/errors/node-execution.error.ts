/**
 * Failure of a single node. Carries a message that is safe to show in the UI —
 * executors are responsible for not putting secrets in it.
 *
 * `retryable` drives node-level retries (Phase 2): a timeout, a dropped connection
 * or a 503 from a third party is worth another attempt; a bad expression, an invalid
 * config or a 400 never is. Defaulting to `false` means a new executor has to opt
 * in deliberately rather than accidentally hammering someone's API.
 */
export class NodeExecutionError extends Error {
  readonly code: string;
  readonly nodeId: string | undefined;
  readonly nodeName: string | undefined;
  readonly retryable: boolean;

  constructor(
    message: string,
    options: {
      code?: string;
      nodeId?: string;
      nodeName?: string;
      cause?: unknown;
      retryable?: boolean;
    } = {},
  ) {
    super(message);
    this.name = 'NodeExecutionError';
    this.code = options.code ?? 'NODE_EXECUTION_FAILED';
    this.nodeId = options.nodeId;
    this.nodeName = options.nodeName;
    this.retryable = options.retryable ?? false;
    if (options.cause !== undefined) {
      this.cause = options.cause;
    }
  }
}

/** Invalid or unresolvable `{{ ... }}` expression. Never retryable. */
export class ExpressionError extends NodeExecutionError {
  constructor(message: string, options: { nodeId?: string; nodeName?: string } = {}) {
    super(message, { ...options, code: 'EXPRESSION_ERROR', retryable: false });
    this.name = 'ExpressionError';
  }
}

/** Blocked or failed outbound HTTP call. */
export class HttpRequestError extends NodeExecutionError {
  constructor(
    message: string,
    options: { code?: string; cause?: unknown; retryable?: boolean } = {},
  ) {
    super(message, {
      code: options.code ?? 'HTTP_REQUEST_FAILED',
      cause: options.cause,
      retryable: options.retryable ?? false,
    });
    this.name = 'HttpRequestError';
  }
}

/** An SSRF block is a configuration problem: retrying changes nothing. */
export class SsrfBlockedError extends HttpRequestError {
  constructor(message: string) {
    super(message, { code: 'SSRF_BLOCKED', retryable: false });
    this.name = 'SsrfBlockedError';
  }
}

/** The engine's per-node deadline elapsed. */
export class NodeTimeoutError extends NodeExecutionError {
  constructor(nodeName: string, timeoutMs: number) {
    super(`"${nodeName}" exceeded its ${timeoutMs}ms timeout`, {
      code: 'NODE_TIMEOUT',
      nodeName,
      retryable: true,
    });
    this.name = 'NodeTimeoutError';
  }
}
