import { Injectable, Logger } from '@nestjs/common';
import {
  NODE_TYPES,
  TRIGGER_SOURCES,
  WEBHOOK_MODES,
  WORKFLOW_EXPORT_VERSION,
  stripCredentialReferences,
  webhookPath,
  webhookTriggerConfigSchema,
  type ExecutionDto,
  type ExecutionSummaryDto,
  type ListExecutionsQuery,
  type PaginatedDto,
  type ScheduleStatusDto,
  type WebhookEndpointDto,
  type WorkflowDto,
  type WorkflowExport,
  type WorkflowNode,
  type WorkflowSummaryDto,
} from '@repo/shared';
import type { Workflow } from '@prisma/client';
import { asJsonArray, toIso } from '../../common/utils/serialization';
import { ExecutionsService } from '../executions/executions.service';
import { ExecutionLauncherService } from '../launcher/execution-launcher.service';
import { ScheduleSyncService } from '../schedules/schedule-sync.service';
import type {
  CreateWorkflowInput,
  RunWorkflowInput,
  UpdateWorkflowInput,
} from './dto/workflow.dto';
import { WorkflowsRepository } from './workflows.repository';

/**
 * Workflow domain service.
 *
 * Every method takes the caller's organizationId, which comes from the verified session —
 * never from the request body or path. Combined with the repository requiring scope as an
 * argument, that means a tenant leak would have to be written deliberately.
 */
@Injectable()
export class WorkflowsService {
  private readonly logger = new Logger(WorkflowsService.name);

  constructor(
    private readonly workflows: WorkflowsRepository,
    private readonly executions: ExecutionsService,
    private readonly launcher: ExecutionLauncherService,
    private readonly schedules: ScheduleSyncService,
  ) {}

  async create(organizationId: string, input: CreateWorkflowInput): Promise<WorkflowDto> {
    const workflow = await this.workflows.create({
      organizationId,
      name: input.name,
      nodes: input.nodes,
      edges: input.edges,
    });

    await this.syncSchedules(workflow.id, organizationId, input.nodes);
    return this.toDto(workflow);
  }

  async findAll(organizationId: string): Promise<WorkflowSummaryDto[]> {
    const workflows = await this.workflows.findMany(organizationId);

    return workflows.map((workflow) => ({
      id: workflow.id,
      name: workflow.name,
      nodeCount: asJsonArray(workflow.nodes).length,
      createdAt: toIso(workflow.createdAt),
      updatedAt: toIso(workflow.updatedAt),
    }));
  }

  async findOne(id: string, organizationId: string): Promise<WorkflowDto> {
    return this.toDto(await this.workflows.findByIdOrThrow(id, organizationId));
  }

  async update(
    id: string,
    organizationId: string,
    input: UpdateWorkflowInput,
  ): Promise<WorkflowDto> {
    const workflow = await this.workflows.update(id, organizationId, {
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.nodes !== undefined ? { nodes: input.nodes } : {}),
      ...(input.edges !== undefined ? { edges: input.edges } : {}),
    });

    // Reconcile schedules against what was just saved, so deactivating or deleting a
    // Schedule Trigger actually stops it firing.
    const { nodes } = this.workflows.parseGraph(workflow);
    await this.syncSchedules(workflow.id, organizationId, nodes);

    return this.toDto(workflow);
  }

  /** Deleting also unregisters the workflow's schedules, or they would fire forever. */
  async remove(id: string, organizationId: string): Promise<void> {
    await this.workflows.findByIdOrThrow(id, organizationId);

    try {
      await this.schedules.removeAll(id);
    } catch (error) {
      this.logger.error(
        `Could not unregister schedules for ${id}: ${
          error instanceof Error ? error.message : 'unknown error'
        }`,
      );
    }

    await this.workflows.delete(id, organizationId);
    this.logger.log(`Deleted workflow ${id}`);
  }

  /** Duplicate. Credential references are kept: it is the same organization. */
  async duplicate(id: string, organizationId: string): Promise<WorkflowDto> {
    const source = await this.workflows.findByIdOrThrow(id, organizationId);
    const { nodes, edges } = this.workflows.parseGraph(source);

    const copy = await this.workflows.create({
      organizationId,
      name: `${source.name} (copy)`,
      // Schedules start inactive on a copy so duplicating never doubles a cron job.
      nodes: deactivateSchedules(nodes),
      edges,
    });

    return this.toDto(copy);
  }

  /**
   * Portable document.
   *
   * Credential references are stripped: an export is meant to be shared, and a workflow
   * pointing at another organization's credential id is at best broken and at worst a
   * leak of which credentials exist.
   */
  async export(id: string, organizationId: string): Promise<WorkflowExport> {
    const workflow = await this.workflows.findByIdOrThrow(id, organizationId);
    const { nodes, edges } = this.workflows.parseGraph(workflow);

    return {
      version: WORKFLOW_EXPORT_VERSION,
      name: workflow.name,
      nodes: stripCredentialReferences(deactivateSchedules(nodes)),
      edges,
      exportedAt: new Date().toISOString(),
    };
  }

  async import(organizationId: string, document: WorkflowExport): Promise<WorkflowDto> {
    const workflow = await this.workflows.create({
      organizationId,
      name: document.name,
      // Belt and braces: an imported document may have been hand-edited.
      nodes: stripCredentialReferences(deactivateSchedules(document.nodes)),
      edges: document.edges,
    });

    this.logger.log(`Imported workflow ${workflow.id} ("${document.name}")`);
    return this.toDto(workflow);
  }

  async listExecutions(
    id: string,
    organizationId: string,
    query: ListExecutionsQuery,
  ): Promise<PaginatedDto<ExecutionSummaryDto>> {
    await this.workflows.findByIdOrThrow(id, organizationId);
    return this.executions.listForWorkflow(id, organizationId, query.limit, query.offset);
  }

  /**
   * Accepts a manual run. Delegates to the launcher, which is the one path shared with
   * the webhook endpoints and the schedule processor.
   *
   * `triggerNodeId` is left null: a manual run activates every trigger in the graph,
   * which is what makes "Run" useful for testing a scheduled or webhook workflow.
   */
  async run(
    id: string,
    organizationId: string,
    input: RunWorkflowInput,
  ): Promise<ExecutionDto> {
    return this.launcher.launch({
      workflowId: id,
      organizationId,
      input: input.input,
      source: TRIGGER_SOURCES.MANUAL,
      triggerNodeId: null,
    });
  }

  /** Schedule Trigger config plus the queue's live next-run time. */
  async listSchedules(id: string, organizationId: string): Promise<ScheduleStatusDto[]> {
    const workflow = await this.workflows.findByIdOrThrow(id, organizationId);
    const { nodes } = this.workflows.parseGraph(workflow);
    return this.schedules.status(id, nodes);
  }

  /** The webhook URLs the editor should display for this workflow. */
  async listWebhooks(id: string, organizationId: string): Promise<WebhookEndpointDto[]> {
    const workflow = await this.workflows.findByIdOrThrow(id, organizationId);
    const { nodes } = this.workflows.parseGraph(workflow);

    return nodes
      .filter((node) => node.type === NODE_TYPES.WEBHOOK_TRIGGER)
      .map((node) => {
        const parsed = webhookTriggerConfigSchema.safeParse(node.data.config ?? {});
        return {
          workflowId: id,
          nodeId: node.id,
          nodeName: node.data.label,
          httpMethod: parsed.success ? parsed.data.httpMethod : 'POST',
          productionPath: webhookPath(id, node.id, WEBHOOK_MODES.PRODUCTION),
          testPath: webhookPath(id, node.id, WEBHOOK_MODES.TEST),
        };
      });
  }

  /**
   * Schedule reconciliation must never fail a save: a Redis outage should stop schedules
   * from firing, not stop the user from editing their workflow.
   */
  private async syncSchedules(
    workflowId: string,
    organizationId: string,
    nodes: WorkflowNode[],
  ): Promise<void> {
    try {
      await this.schedules.sync(workflowId, organizationId, nodes);
    } catch (error) {
      this.logger.error(
        `Could not sync schedules for workflow ${workflowId}: ${
          error instanceof Error ? error.message : 'unknown error'
        }`,
      );
    }
  }

  private toDto(workflow: Workflow): WorkflowDto {
    const { nodes, edges } = this.workflows.parseGraph(workflow);
    return {
      id: workflow.id,
      name: workflow.name,
      nodes,
      edges,
      createdAt: toIso(workflow.createdAt),
      updatedAt: toIso(workflow.updatedAt),
    };
  }
}

/**
 * Turns every Schedule Trigger off.
 *
 * Applied on duplicate, export and import: a copy of a workflow must not silently start
 * firing a second cron job, and an imported workflow must not start running before its
 * new owner has looked at it.
 */
function deactivateSchedules(nodes: WorkflowNode[]): WorkflowNode[] {
  return nodes.map((node) => {
    if (node.type !== NODE_TYPES.SCHEDULE_TRIGGER) return node;

    const config =
      node.data.config !== null && typeof node.data.config === 'object'
        ? (node.data.config as Record<string, unknown>)
        : {};

    return { ...node, data: { ...node.data, config: { ...config, active: false } } };
  });
}
