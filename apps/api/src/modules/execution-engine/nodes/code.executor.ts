import { Inject, Injectable } from '@nestjs/common';
import {
  NODE_TYPES,
  createNodeData,
  type CodeConfig,
  type NodeExecutionResult,
} from '@repo/shared';
import { AppConfigService } from '../../../config/app-config.service';
import { NodeExecutionError } from '../errors/node-execution.error';
import { CODE_RUNNER, type CodeRunner } from '../interfaces/code-runner.interface';
import type { INodeExecutor, NodeExecutionContext } from '../interfaces/node-executor.interface';

/**
 * Runs user-supplied JavaScript against the upstream data.
 *
 * Security (§32): the code never touches this process's V8 context. It is executed
 * by a CodeRunner — in production the worker's isolated-vm implementation, with a
 * memory cap, a wall-clock timeout, and no require / network / timers / host
 * globals. `vm2` is never used. Expressions are deliberately NOT resolved inside the
 * code body: the script gets data through `input`, so there is exactly one way for
 * data to enter the sandbox.
 *
 * Server ceilings from config always win over the node's own limits, so a workflow
 * cannot ask for more memory or time than the operator allows.
 */
@Injectable()
export class CodeExecutor implements INodeExecutor<CodeConfig> {
  readonly type = NODE_TYPES.CODE;

  constructor(
    @Inject(CODE_RUNNER) private readonly runner: CodeRunner,
    private readonly config: AppConfigService,
  ) {}

  async execute(context: NodeExecutionContext<CodeConfig>): Promise<NodeExecutionResult> {
    const { code, memoryLimitMb } = context.node.data.config;
    const ceilings = this.config.codeNode;

    const memory = Math.min(memoryLimitMb, ceilings.maxMemoryMb);

    /*
     * The sandbox deadline is deliberately set just *inside* the node deadline (90%,
     * floored at 100ms). Both timers race, and whichever fires first produces the
     * error the user sees — so giving the isolate a head start means they get
     * "the code did not finish within 1350ms" instead of the generic
     * "node exceeded its 1500ms timeout". Same outcome, more actionable message.
     */
    const nodeTimeoutMs = context.node.data.runtime.timeoutMs;
    const timeoutMs = Math.max(
      100,
      Math.min(Math.floor(nodeTimeoutMs * 0.9), ceilings.maxTimeoutMs),
    );

    context.logger.debug('Running sandboxed code', { memoryLimitMb: memory, timeoutMs });

    const output = await this.runner.run({
      code,
      input: context.input.json,
      timeoutMs,
      memoryLimitMb: memory,
    });

    if (output === null || typeof output !== 'object' || Array.isArray(output)) {
      throw new NodeExecutionError(
        'The code must return an object (for example: return { ...input, score: 1 })',
        { code: 'CODE_INVALID_RETURN' },
      );
    }

    return { output: createNodeData(output) };
  }
}
