/**
 * Execution metrics (Phase 5).
 *
 * In shared rather than in the API because the dashboard renders exactly this shape —
 * `GET /metrics/summary` returns it verbatim, and one definition means the card cannot
 * drift from what the endpoint computes.
 */

export interface NodeDurationStat {
  nodeName: string;
  averageMs: number;
  maxMs: number;
  samples: number;
}

export interface MetricsSnapshot {
  /** How far back the aggregate looks. */
  windowMinutes: number;
  /** Executions accepted per minute over the window. */
  executionsPerMinute: number;
  total: number;
  succeeded: number;
  failed: number;
  running: number;
  pending: number;
  /** Over *finished* runs only, so a queue full of pending work does not read as failure. */
  successRate: number;
  errorRate: number;
  /** startedAt -> finishedAt, averaged. */
  averageDurationMs: number | null;
  /** queuedAt -> startedAt, averaged. The number that says "add another worker". */
  averageQueueLatencyMs: number | null;
  slowestNodes: NodeDurationStat[];
  /** Live BullMQ counts. Null when the queue could not be reached. */
  queue: Record<string, number> | null;
}
