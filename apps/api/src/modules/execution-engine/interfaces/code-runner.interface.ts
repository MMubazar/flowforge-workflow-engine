export interface CodeRunnerParams {
  /** Function body. Receives `input` and must return an object. */
  code: string;
  input: Record<string, unknown>;
  timeoutMs: number;
  memoryLimitMb: number;
}

/**
 * Executes user-supplied JavaScript in a sandbox.
 *
 * The interface exists so the *engine* never imports a native module: the
 * isolated-vm implementation is provided by the worker process (the only process
 * that runs user code), while the API binds an implementation that always refuses.
 * That keeps the web-facing process free of a V8-isolate dependency and makes the
 * "no user JS in the API" rule structural rather than a convention.
 */
export interface CodeRunner {
  readonly available: boolean;
  run(params: CodeRunnerParams): Promise<Record<string, unknown>>;
}

export const CODE_RUNNER = 'CODE_RUNNER';
