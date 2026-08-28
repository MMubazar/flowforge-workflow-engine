import { Injectable } from '@nestjs/common';
import {
  EXECUTION_STATUS,
  type MetricsSnapshot,
  type NodeDurationStat,
} from '@repo/shared';
import { asJsonObject } from '../../common/utils/serialization';
import { PrismaService } from '../../prisma/prisma.service';
import { ExecutionQueueService } from '../queue/execution-queue.service';

const DEFAULT_WINDOW_MINUTES = 60;
/** Cap on rows scanned for per-node durations: the JSON has to be walked in memory. */
const NODE_SAMPLE_LIMIT = 200;

/**
 * Execution metrics (Phase 5).
 *
 * Everything is derived from the executions table plus live queue counts — there is no
 * separate metrics store to fall out of sync, and no counter that resets when a process
 * restarts. The cost is that these are windowed aggregate queries rather than O(1)
 * counters, which is the right trade at this scale and is why the window is bounded.
 *
 * `organizationId` is optional: the authenticated endpoint always passes it (a tenant sees
 * only its own numbers), while the Prometheus endpoint reports instance-wide totals.
 */
@Injectable()
export class MetricsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly queue: ExecutionQueueService,
  ) {}

  async snapshot(options: {
    organizationId?: string;
    windowMinutes?: number;
    includeQueue?: boolean;
  }): Promise<MetricsSnapshot> {
    const windowMinutes = options.windowMinutes ?? DEFAULT_WINDOW_MINUTES;
    const since = new Date(Date.now() - windowMinutes * 60_000);

    const scope = {
      queuedAt: { gte: since },
      ...(options.organizationId ? { organizationId: options.organizationId } : {}),
    };

    const [byStatus, durations, nodeRows, queueCounts] = await Promise.all([
      this.prisma.execution.groupBy({ by: ['status'], where: scope, _count: { _all: true } }),
      this.prisma.execution.findMany({
        where: { ...scope, startedAt: { not: null } },
        select: { queuedAt: true, startedAt: true, finishedAt: true },
        take: 1_000,
        orderBy: { queuedAt: 'desc' },
      }),
      this.prisma.execution.findMany({
        where: { ...scope, status: { in: [EXECUTION_STATUS.SUCCESS, EXECUTION_STATUS.ERROR] } },
        select: { nodeResults: true },
        take: NODE_SAMPLE_LIMIT,
        orderBy: { queuedAt: 'desc' },
      }),
      options.includeQueue === false
        ? Promise.resolve(null)
        : this.queue.counts().catch(() => null),
    ]);

    const counts = new Map(byStatus.map((row) => [row.status, row._count._all]));
    const succeeded = counts.get(EXECUTION_STATUS.SUCCESS) ?? 0;
    const failed = counts.get(EXECUTION_STATUS.ERROR) ?? 0;
    const running = counts.get(EXECUTION_STATUS.RUNNING) ?? 0;
    const pending = counts.get(EXECUTION_STATUS.PENDING) ?? 0;
    const total = succeeded + failed + running + pending;

    // Rates are over *finished* runs: counting queued work as "not yet successful" would
    // make the success rate dip every time throughput rises, which is misleading.
    const finished = succeeded + failed;

    return {
      windowMinutes,
      executionsPerMinute: round(total / windowMinutes, 3),
      total,
      succeeded,
      failed,
      running,
      pending,
      successRate: finished === 0 ? 1 : round(succeeded / finished, 4),
      errorRate: finished === 0 ? 0 : round(failed / finished, 4),
      averageDurationMs: average(
        durations.map((row) => diff(row.startedAt, row.finishedAt)).filter(isNumber),
      ),
      averageQueueLatencyMs: average(
        durations.map((row) => diff(row.queuedAt, row.startedAt)).filter(isNumber),
      ),
      slowestNodes: slowestNodes(nodeRows.map((row) => row.nodeResults)),
      queue: queueCounts,
    };
  }

  /**
   * Prometheus text exposition. Hand-written rather than pulled from a client library: the
   * metrics are computed on scrape from the database, so there are no counters to register
   * and a 30-line formatter beats another dependency.
   */
  async prometheus(): Promise<string> {
    const snapshot = await this.snapshot({ windowMinutes: DEFAULT_WINDOW_MINUTES });
    const lines: string[] = [];

    const metric = (
      name: string,
      help: string,
      type: 'gauge' | 'counter',
      value: number | null,
      labels?: Record<string, string>,
    ): void => {
      if (value === null) return;
      lines.push(`# HELP ${name} ${help}`, `# TYPE ${name} ${type}`);
      const labelText = labels
        ? `{${Object.entries(labels)
            .map(([key, label]) => `${key}="${escapeLabel(label)}"`)
            .join(',')}}`
        : '';
      lines.push(`${name}${labelText} ${value}`);
    };

    metric(
      'flowforge_executions_per_minute',
      'Executions accepted per minute over the window',
      'gauge',
      snapshot.executionsPerMinute,
    );
    metric('flowforge_executions_total', 'Executions in the window', 'gauge', snapshot.total);
    metric('flowforge_executions_succeeded', 'Successful executions', 'gauge', snapshot.succeeded);
    metric('flowforge_executions_failed', 'Failed executions', 'gauge', snapshot.failed);
    metric('flowforge_executions_running', 'Executions currently running', 'gauge', snapshot.running);
    metric('flowforge_executions_pending', 'Executions waiting for a worker', 'gauge', snapshot.pending);
    metric('flowforge_success_rate', 'Successful / finished executions', 'gauge', snapshot.successRate);
    metric('flowforge_error_rate', 'Failed / finished executions', 'gauge', snapshot.errorRate);
    metric(
      'flowforge_execution_duration_ms_avg',
      'Average execution wall-clock duration',
      'gauge',
      snapshot.averageDurationMs,
    );
    metric(
      'flowforge_queue_latency_ms_avg',
      'Average time between accepting a run and a worker starting it',
      'gauge',
      snapshot.averageQueueLatencyMs,
    );

    for (const node of snapshot.slowestNodes) {
      metric(
        'flowforge_node_duration_ms_avg',
        'Average node execution duration',
        'gauge',
        node.averageMs,
        { node: node.nodeName },
      );
    }

    for (const [state, count] of Object.entries(snapshot.queue ?? {})) {
      metric('flowforge_queue_jobs', 'Jobs in the execution queue by state', 'gauge', count, {
        state,
      });
    }

    return `${lines.join('\n')}\n`;
  }
}

/** Averages per-node durations out of the stored result maps. */
function slowestNodes(rows: unknown[]): NodeDurationStat[] {
  const totals = new Map<string, { total: number; max: number; samples: number }>();

  for (const row of rows) {
    for (const record of Object.values(asJsonObject(row))) {
      const entry = asJsonObject(record);
      const duration = entry.durationMs;
      const status = entry.status;

      // Skipped nodes have a zero duration that would drag every average down.
      if (typeof duration !== 'number' || status === 'SKIPPED') continue;

      const name = typeof entry.nodeName === 'string' ? entry.nodeName : 'unknown';
      const current = totals.get(name) ?? { total: 0, max: 0, samples: 0 };
      totals.set(name, {
        total: current.total + duration,
        max: Math.max(current.max, duration),
        samples: current.samples + 1,
      });
    }
  }

  return [...totals.entries()]
    .map(([nodeName, stat]) => ({
      nodeName,
      averageMs: round(stat.total / stat.samples, 2),
      maxMs: stat.max,
      samples: stat.samples,
    }))
    .sort((a, b) => b.averageMs - a.averageMs)
    .slice(0, 10);
}

function diff(from: Date | null, to: Date | null): number | null {
  if (!from || !to) return null;
  return to.getTime() - from.getTime();
}

function isNumber(value: number | null): value is number {
  return value !== null;
}

function average(values: number[]): number | null {
  if (values.length === 0) return null;
  return round(values.reduce((sum, value) => sum + value, 0) / values.length, 2);
}

function round(value: number, places: number): number {
  const factor = 10 ** places;
  return Math.round(value * factor) / factor;
}

function escapeLabel(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, ' ');
}
