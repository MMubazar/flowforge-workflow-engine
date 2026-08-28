import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { type ExecutionDto, type TriggerSource } from '@repo/shared';
import { WorkflowValidationException } from '../../common/exceptions/workflow-validation.exception';
import { GraphValidatorService } from '../execution-engine/services/graph-validator.service';
import { ExecutionsService } from '../executions/executions.service';
import { ExecutionQueueService } from '../queue/execution-queue.service';
import { WorkflowsRepository } from '../workflows/workflows.repository';

export interface LaunchParams {
  workflowId: string;
  /** Tenant scope. Comes from the verified session, a job payload, or the workflow row. */
  organizationId: string;
  input: Record<string, unknown>;
  source: TriggerSource;
  /**
   * Which trigger caused this run. Set for webhook and schedule launches so only that
   * trigger fires; null for a manual run, where every trigger receives the input.
   */
  triggerNodeId?: string | null;
}

/**
 * The single path from "something happened" to "an execution is queued".
 *
 * Phase 3 gave this three callers — the manual Run endpoint, the public webhook
 * endpoints, and the schedule processor — so it was extracted out of WorkflowsService.
 * Everything they must agree on lives here: validate before creating a row (§8), create
 * PENDING, enqueue, and record the execution as ERROR if the queue is unreachable
 * rather than leaving it PENDING forever.
 */
@Injectable()
export class ExecutionLauncherService {
  private readonly logger = new Logger(ExecutionLauncherService.name);

  constructor(
    private readonly workflows: WorkflowsRepository,
    private readonly validator: GraphValidatorService,
    private readonly executions: ExecutionsService,
    private readonly queue: ExecutionQueueService,
  ) {}

  async launch(params: LaunchParams): Promise<ExecutionDto> {
    const workflow = await this.workflows.findByIdOrThrow(
      params.workflowId,
      params.organizationId,
    );
    const { nodes, edges } = this.workflows.parseGraph(workflow);

    const validation = this.validator.validate({ nodes, edges });
    if (!validation.valid) {
      throw new WorkflowValidationException(validation.issues);
    }

    const execution = await this.executions.create(workflow.id, params.organizationId);

    try {
      await this.queue.enqueue({
        executionId: execution.id,
        workflowId: workflow.id,
        organizationId: params.organizationId,
        input: params.input,
        source: params.source,
        triggerNodeId: params.triggerNodeId ?? null,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'unknown error';
      this.logger.error(`Could not enqueue execution ${execution.id}: ${message}`);

      await this.executions.failWith(execution.id, {
        message: 'The execution could not be queued. Is Redis reachable?',
        code: 'ENQUEUE_FAILED',
      });

      throw new ServiceUnavailableException({
        code: 'ENQUEUE_FAILED',
        message: 'The execution queue is unavailable. Check that Redis is running.',
      });
    }

    return this.executions.toDto(execution);
  }
}
