import { Injectable } from '@nestjs/common';
import type { NormalizedWorkflowNode } from '@repo/shared';
import { PinoLoggerService } from '../../../common/logging/pino-logger.service';
import { redactSecrets } from '../../../common/utils/redact';
import type { NodeLogger } from '../interfaces/node-executor.interface';

/**
 * Builds the per-node logger. Two guarantees live here so no executor has to
 * remember them:
 *  - every line is tagged with executionId / nodeId / node name;
 *  - metadata is redacted before it reaches the log stream (§17, §32).
 *
 * Phase 5 swaps the Nest logger for Pino with correlation ids; the executor-facing
 * interface does not change.
 */
@Injectable()
export class NodeLoggerFactory {
  private readonly logger;

  
  constructor(pinoLogger: PinoLoggerService) {
    this.logger = pinoLogger.child('NodeExecution');
  }

  create(executionId: string, node: NormalizedWorkflowNode): NodeLogger {
    // Bound once per node: every line from this executor carries the ids needed to trace
    // it, without the executor passing them and without string-prefixing a message.
    const bound = this.logger.child({
      executionId,
      nodeId: node.id,
      nodeName: node.data.label,
      nodeType: node.type,
    });

    return {
      debug: (message, meta) => bound.debug(fields(meta), message),
      info: (message, meta) => bound.info(fields(meta), message),
      warn: (message, meta) => bound.warn(fields(meta), message),
      error: (message, meta) => bound.error(fields(meta), message),
    };
  }
}

function fields(meta?: Record<string, unknown>): Record<string, unknown> {
  return meta && Object.keys(meta).length > 0 ? { meta: redactSecrets(meta) } : {};
}
