import { Injectable } from '@nestjs/common';
import { NodeExecutionError } from '../errors/node-execution.error';
import type { CodeRunner } from '../interfaces/code-runner.interface';

/**
 * Bound in the API process. User JavaScript is only ever executed by the worker,
 * so if a Code node somehow runs here it fails loudly instead of silently.
 */
@Injectable()
export class UnavailableCodeRunner implements CodeRunner {
  readonly available = false;

  run(): Promise<Record<string, unknown>> {
    return Promise.reject(
      new NodeExecutionError(
        'The Code node can only run in the worker process. Start the worker (pnpm dev:worker).',
        { code: 'CODE_RUNNER_UNAVAILABLE' },
      ),
    );
  }
}
