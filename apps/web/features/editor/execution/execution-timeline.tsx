'use client';

import { NODE_EXECUTION_STATUS, type ExecutionDto } from '@repo/shared';
import { formatDuration } from '@/lib/utils';
import type { EditorNode } from '@/types/editor';

interface ExecutionTimelineProps {
  execution: ExecutionDto;
  nodes: EditorNode[];
}

/**
 * Gantt-style view of one run: each node's bar is positioned by when it started and
 * sized by how long it took, so a slow node is obvious at a glance rather than
 * requiring a scan of duration numbers.
 *
 * Node order comes from the recorded results (which the engine writes in topological
 * order), not from the canvas, so the timeline reflects what actually happened.
 */
export function ExecutionTimeline({ execution, nodes }: ExecutionTimelineProps) {
  const entries = Object.entries(execution.nodeResults);
  if (entries.length === 0) {
    return (
      <p className="rounded-md border border-dashed border-border px-3 py-4 text-center text-xs text-muted-foreground">
        No node has run yet.
      </p>
    );
  }

  const times = entries.flatMap(([, record]) => {
    const start = Date.parse(record.startedAt);
    const end = record.finishedAt ? Date.parse(record.finishedAt) : start;
    return Number.isNaN(start) ? [] : [{ start, end }];
  });

  const first = Math.min(...times.map((time) => time.start));
  const last = Math.max(...times.map((time) => time.end));
  // Avoid a zero-width scale when everything completed inside the same millisecond.
  const span = Math.max(last - first, 1);

  return (
    <div className="space-y-2">
      {entries.map(([nodeId, record]) => {
        const label = nodes.find((node) => node.id === nodeId)?.data.label ?? nodeId;
        const start = Date.parse(record.startedAt);
        const end = record.finishedAt ? Date.parse(record.finishedAt) : start;

        const offsetPercent = Number.isNaN(start) ? 0 : ((start - first) / span) * 100;
        const widthPercent = Number.isNaN(start)
          ? 0
          : Math.max(((end - start) / span) * 100, 2);

        const failed = record.status === NODE_EXECUTION_STATUS.ERROR;

        return (
          <div key={nodeId} className="space-y-1">
            <div className="flex items-baseline justify-between gap-2">
              <span className="truncate text-[11px] font-medium">{label}</span>
              <span className="shrink-0 font-mono text-[10px] text-muted-foreground">
                {formatDuration(record.durationMs)}
                {record.attempts > 1 ? ` · ${record.attempts} attempts` : ''}
              </span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-surface-sunken">
              <div
                className={`h-full rounded-full ${failed ? 'bg-destructive' : 'bg-success'}`}
                style={{
                  marginLeft: `${offsetPercent.toFixed(2)}%`,
                  width: `${widthPercent.toFixed(2)}%`,
                }}
              />
            </div>
          </div>
        );
      })}

      <p className="pt-1 text-right font-mono text-[10px] text-muted-foreground">
        total {formatDuration(last - first)}
      </p>
    </div>
  );
}
