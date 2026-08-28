import { Injectable } from '@nestjs/common';
import {
  EXECUTION_STATUS,
  type ExecutionDto,
  type ExecutionErrorInfo,
  type ExecutionStatus,
  type ExecutionSummaryDto,
  type NodeExecutionRecordMap,
  type PaginatedDto,
} from '@repo/shared';
import type { Execution } from '@prisma/client';
import { ResourceNotFoundException } from '../../common/exceptions/resource-not-found.exception';
import { asJsonObject, toIso, toIsoOrNull, toPrismaJson } from '../../common/utils/serialization';
import { redactSecrets } from '../../common/utils/redact';
import { PrismaService } from '../../prisma/prisma.service';

/**
 * Owns Execution persistence. The execution engine calls into this service and
 * never touches Prisma itself, which keeps the "engine ≠ storage" boundary intact
 * and is what let the engine move into the worker process in Phase 2 unchanged.
 */
@Injectable()
export class ExecutionsService {
  constructor(private readonly prisma: PrismaService) {}

  /** Created by the API when a run is accepted; `queuedAt` defaults to now. */
  async create(workflowId: string, organizationId: string): Promise<Execution> {
    return this.prisma.execution.create({
      data: {
        workflowId,
        organizationId,
        status: EXECUTION_STATUS.PENDING,
        nodeResults: toPrismaJson({}),
      },
    });
  }

  /**
   * Called by the worker when it picks the job up. `startedAt` is set here rather
   * than at creation time, which is what makes queue latency measurable.
   * A queue retry re-enters this method, so node results are cleared to avoid
   * mixing a previous attempt's records into the new run.
   */
  async markRunning(executionId: string, attempt: number): Promise<Execution> {
    return this.prisma.execution.update({
      where: { id: executionId },
      data: {
        status: EXECUTION_STATUS.RUNNING,
        startedAt: new Date(),
        finishedAt: null,
        attempts: attempt,
        error: null,
        nodeResults: toPrismaJson({}),
      },
    });
  }

  async setStatus(executionId: string, status: ExecutionStatus): Promise<Execution> {
    return this.prisma.execution.update({
      where: { id: executionId },
      data: { status },
    });
  }

  /**
   * Writes the node result map. Called after each node so a long-running execution
   * is inspectable while it runs, and so a crashed worker still leaves partial
   * results behind. Secrets are redacted here as a last line of defence.
   */
  async saveNodeResults(executionId: string, nodeResults: NodeExecutionRecordMap): Promise<void> {
    await this.prisma.execution.update({
      where: { id: executionId },
      data: { nodeResults: toPrismaJson(redactSecrets(nodeResults)) },
    });
  }

  async finish(
    executionId: string,
    params: {
      status: Extract<ExecutionStatus, 'SUCCESS' | 'ERROR'>;
      nodeResults: NodeExecutionRecordMap;
      error?: ExecutionErrorInfo | null;
    },
  ): Promise<Execution> {
    return this.prisma.execution.update({
      where: { id: executionId },
      data: {
        status: params.status,
        nodeResults: toPrismaJson(redactSecrets(params.nodeResults)),
        error: params.error ? serializeError(params.error) : null,
        finishedAt: new Date(),
      },
    });
  }

  /**
   * Terminal failure that happened before/around the run itself (the job could not
   * be enqueued, or the queue gave up after all delivery attempts).
   */
  async failWith(executionId: string, error: ExecutionErrorInfo): Promise<Execution> {
    return this.prisma.execution.update({
      where: { id: executionId },
      data: {
        status: EXECUTION_STATUS.ERROR,
        error: serializeError(error),
        finishedAt: new Date(),
      },
    });
  }

  async findByIdOrThrow(executionId: string, organizationId: string): Promise<Execution> {
    const execution = await this.prisma.execution.findFirst({
      where: { id: executionId, organizationId },
    });
    if (!execution) throw ResourceNotFoundException.execution(executionId);
    return execution;
  }

  /** Execution history for one workflow, newest first. */
  async listForWorkflow(
    workflowId: string,
    organizationId: string,
    limit: number,
    offset: number,
  ): Promise<PaginatedDto<ExecutionSummaryDto>> {
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.execution.findMany({
        where: { workflowId, organizationId },
        orderBy: { queuedAt: 'desc' },
        take: limit,
        skip: offset,
      }),
      this.prisma.execution.count({ where: { workflowId, organizationId } }),
    ]);

    return {
      items: rows.map((row) => this.toSummaryDto(row)),
      total,
      limit,
      offset,
    };
  }

  toDto(execution: Execution): ExecutionDto {
    return {
      id: execution.id,
      workflowId: execution.workflowId,
      status: execution.status as ExecutionStatus,
      nodeResults: asJsonObject(execution.nodeResults) as NodeExecutionRecordMap,
      error: parseError(execution.error),
      queuedAt: toIso(execution.queuedAt),
      startedAt: toIsoOrNull(execution.startedAt),
      finishedAt: toIsoOrNull(execution.finishedAt),
      attempts: execution.attempts,
    };
  }

  toSummaryDto(execution: Execution): ExecutionSummaryDto {
    const nodeResults = asJsonObject(execution.nodeResults);

    return {
      id: execution.id,
      workflowId: execution.workflowId,
      status: execution.status as ExecutionStatus,
      queuedAt: toIso(execution.queuedAt),
      startedAt: toIsoOrNull(execution.startedAt),
      finishedAt: toIsoOrNull(execution.finishedAt),
      durationMs: durationBetween(execution.startedAt, execution.finishedAt),
      queueLatencyMs: durationBetween(execution.queuedAt, execution.startedAt),
      nodeCount: Object.keys(nodeResults).length,
      errorMessage: parseError(execution.error)?.message ?? null,
    };
  }
}

function durationBetween(from: Date | null, to: Date | null): number | null {
  if (!from || !to) return null;
  return to.getTime() - from.getTime();
}

/**
 * `error` is a single text column (per the Phase 1 schema), so the structured
 * ExecutionErrorInfo is stored as JSON inside it. Both directions live next to each
 * other to keep the encoding honest.
 */
function serializeError(error: ExecutionErrorInfo): string {
  return JSON.stringify(error);
}

function parseError(raw: string | null): ExecutionErrorInfo | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed !== null && typeof parsed === 'object' && 'message' in parsed) {
      return parsed as ExecutionErrorInfo;
    }
    return { message: raw };
  } catch {
    return { message: raw };
  }
}
