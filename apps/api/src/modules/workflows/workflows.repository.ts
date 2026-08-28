import { Injectable, InternalServerErrorException, Logger } from '@nestjs/common';
import {
  workflowEdgesSchema,
  workflowNodesSchema,
  type WorkflowEdge,
  type WorkflowNode,
} from '@repo/shared';
import type { Workflow } from '@prisma/client';
import { ResourceNotFoundException } from '../../common/exceptions/resource-not-found.exception';
import { toPrismaJson } from '../../common/utils/serialization';
import { PrismaService } from '../../prisma/prisma.service';

/**
 * Data access for workflows. No knowledge of the queue, the engine or HTTP.
 *
 * **Every method takes an organizationId.** Scope is a required argument rather than an
 * ambient value, so forgetting to filter is a type error instead of a data leak. The one
 * exception is `findByIdUnscoped`, which exists solely for the public webhook routes —
 * they have no session and must resolve a workflow *in order to* discover its org.
 */
@Injectable()
export class WorkflowsRepository {
  private readonly logger = new Logger(WorkflowsRepository.name);

  constructor(private readonly prisma: PrismaService) {}

  async create(data: {
    organizationId: string;
    name: string;
    nodes: WorkflowNode[];
    edges: WorkflowEdge[];
  }): Promise<Workflow> {
    return this.prisma.workflow.create({
      data: {
        organizationId: data.organizationId,
        name: data.name,
        nodes: toPrismaJson(data.nodes),
        edges: toPrismaJson(data.edges),
      },
    });
  }

  async findMany(organizationId: string, limit = 100): Promise<Workflow[]> {
    return this.prisma.workflow.findMany({
      where: { organizationId },
      orderBy: { updatedAt: 'desc' },
      take: limit,
    });
  }

  async findByIdOrThrow(id: string, organizationId: string): Promise<Workflow> {
    const workflow = await this.prisma.workflow.findFirst({ where: { id, organizationId } });
    // A workflow in another organization reports as "not found", never "forbidden":
    // a 403 would confirm that the id exists.
    if (!workflow) throw ResourceNotFoundException.workflow(id);
    return workflow;
  }

  /**
   * Unscoped lookup for the public webhook endpoints only.
   *
   * The caller has no session, so the workflow itself is what establishes the tenant. Any
   * authenticated path must use `findByIdOrThrow`.
   */
  async findByIdUnscoped(id: string): Promise<Workflow> {
    const workflow = await this.prisma.workflow.findUnique({ where: { id } });
    if (!workflow) throw ResourceNotFoundException.workflow(id);
    return workflow;
  }

  async update(
    id: string,
    organizationId: string,
    data: { name?: string; nodes?: WorkflowNode[]; edges?: WorkflowEdge[] },
  ): Promise<Workflow> {
    await this.findByIdOrThrow(id, organizationId);

    return this.prisma.workflow.update({
      where: { id },
      data: {
        ...(data.name !== undefined ? { name: data.name } : {}),
        ...(data.nodes !== undefined ? { nodes: toPrismaJson(data.nodes) } : {}),
        ...(data.edges !== undefined ? { edges: toPrismaJson(data.edges) } : {}),
      },
    });
  }

  async delete(id: string, organizationId: string): Promise<void> {
    await this.findByIdOrThrow(id, organizationId);
    // Executions cascade with the workflow (see the Prisma relation).
    await this.prisma.workflow.delete({ where: { id } });
  }

  /**
   * Graph columns are Json, so their contents are `unknown` on read. They were validated
   * on write, but re-parsing here means a corrupt row surfaces as a clear server error
   * instead of a mystery crash inside the engine.
   */
  parseGraph(workflow: Workflow): { nodes: WorkflowNode[]; edges: WorkflowEdge[] } {
    const nodes = workflowNodesSchema.safeParse(workflow.nodes);
    if (!nodes.success) {
      this.logger.error(`Workflow ${workflow.id} has corrupt nodes: ${nodes.error.message}`);
      throw new InternalServerErrorException('Stored workflow graph is invalid');
    }

    const edges = workflowEdgesSchema.safeParse(workflow.edges);
    if (!edges.success) {
      this.logger.error(`Workflow ${workflow.id} has corrupt edges: ${edges.error.message}`);
      throw new InternalServerErrorException('Stored workflow graph is invalid');
    }

    return { nodes: nodes.data, edges: edges.data };
  }
}
