import {
  NodeExecutionError,
  type CodeRunner,
  type CodeRunnerParams,
} from '@repo/api/contracts';
import ivm from 'isolated-vm';

/**
 * The Code node's sandbox — the only place user-supplied JavaScript is executed.
 *
 * Isolation properties (§32):
 *  - `isolated-vm`, never `vm2` (which is unmaintained and has known escapes);
 *  - a fresh V8 isolate per run, disposed in `finally`, so nothing persists between
 *    executions and one script cannot observe another's data;
 *  - a hard memory limit enforced by V8 itself;
 *  - a wall-clock timeout enforced by the isolate, not by a racing promise;
 *  - the isolate is created empty: no `require`, no `fetch`, no timers, no `process`,
 *    no host globals. Data enters only as the `input` global, and leaves only as the
 *    copied return value.
 *
 * Because there is no async surface inside the sandbox, scripts are synchronous by
 * design — that is a deliberate restriction, not an oversight: a script that could
 * await would need a scheduler and a way to reach the outside world.
 */
export class IsolatedVmCodeRunner implements CodeRunner {
  readonly available = true;

  async run(params: CodeRunnerParams): Promise<Record<string, unknown>> {
    const isolate = new ivm.Isolate({ memoryLimit: params.memoryLimitMb });

    try {
      const context = await isolate.createContext();

      // ExternalCopy only accepts transferable values; a JSON round-trip guarantees
      // that and simultaneously strips anything non-serializable (functions,
      // undefined, prototypes) before it can reach the sandbox.
      const transferable = toTransferable(params.input);
      const copy = new ivm.ExternalCopy(transferable);
      try {
        await context.global.set('input', copy.copyInto({ release: false }));
      } finally {
        copy.release();
      }

      const script = await isolate.compileScript(
        `(function (input) {\n"use strict";\n${params.code}\n})(input)`,
      );

      const result: unknown = await script.run(context, {
        timeout: params.timeoutMs,
        copy: true,
      });

      if (result === null || typeof result !== 'object' || Array.isArray(result)) {
        throw new NodeExecutionError(
          'The code must return an object (for example: return { ...input, score: 1 })',
          { code: 'CODE_INVALID_RETURN' },
        );
      }

      return result as Record<string, unknown>;
    } catch (error) {
      throw toNodeError(error, params.timeoutMs, params.memoryLimitMb);
    } finally {
      /*
       * Frees the isolate's heap even if the script was killed mid-execution.
       *
       * V8 disposes the isolate itself when the memory limit is hit, and calling
       * dispose() again throws "Isolate is already disposed". Because this runs in a
       * `finally`, an unguarded throw here would REPLACE the real error (the OOM) with
       * a confusing one — so the second dispose is explicitly tolerated.
       */
      try {
        isolate.dispose();
      } catch {
        // already disposed by V8; nothing left to release
      }
    }
  }
}

function toTransferable(input: Record<string, unknown>): Record<string, unknown> {
  try {
    return JSON.parse(JSON.stringify(input)) as Record<string, unknown>;
  } catch {
    throw new NodeExecutionError(
      'The incoming data cannot be passed to the Code node (it is not JSON-serializable)',
      { code: 'CODE_INPUT_NOT_SERIALIZABLE' },
    );
  }
}

/**
 * Sandbox failures are reported by message, so they are matched here and turned into
 * the engine's error model. A syntax or runtime error in the user's code is not
 * retryable; only the resource limits are worth surfacing distinctly.
 */
function toNodeError(error: unknown, timeoutMs: number, memoryLimitMb: number): Error {
  if (error instanceof NodeExecutionError) return error;

  const message = error instanceof Error ? error.message : String(error);

  if (/timed out/i.test(message)) {
    return new NodeExecutionError(
      `The code did not finish within ${timeoutMs}ms`,
      { code: 'CODE_TIMEOUT', retryable: false },
    );
  }

  if (/memory limit|out of memory|isolate (?:was|is) (?:already )?disposed|array buffer allocation failed/i.test(message)) {
    return new NodeExecutionError(
      `The code exceeded its ${memoryLimitMb}MB memory limit`,
      { code: 'CODE_MEMORY_LIMIT', retryable: false },
    );
  }

  // Everything else is a fault in the user's script; the message is V8's own and
  // contains no host details.
  return new NodeExecutionError(`Code error: ${message}`, {
    code: 'CODE_RUNTIME_ERROR',
    retryable: false,
  });
}
