'use client';

import { EXECUTION_STATUS, NODE_EXECUTION_STATUS, type ExecutionDto } from '@repo/shared';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronRight,
  Clock,
  Loader2,
  PlayCircle,
  XCircle,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Separator } from '@/components/ui/separator';
import { formatDuration, formatTimestamp } from '@/lib/utils';
import type { EditorNode } from '@/types/editor';
import { ExecutionTimeline } from './execution-timeline';

interface ExecutionSummaryProps {
  execution: ExecutionDto | null;
  isRunning: boolean;
  nodes: EditorNode[];
  onSelectNode: (nodeId: string) => void;
}

/**
 * Status of the currently-viewed execution.
 *
 * Phase 2 makes this a live view: the execution is queued first (PENDING), then
 * RUNNING with node results streaming in, then terminal. The queued state is shown
 * explicitly rather than hidden behind a spinner, because "waiting for a worker" and
 * "executing" are genuinely different situations to debug.
 */
export function ExecutionSummary({
  execution,
  isRunning,
  nodes,
  onSelectNode,
}: ExecutionSummaryProps) {
  if (!execution) {
    return (
      <div className="rounded-lg border border-dashed border-border p-8 text-center">
        <PlayCircle className="mx-auto mb-3 h-6 w-6 text-muted-foreground" />
        <p className="text-sm font-medium">No execution yet</p>
        <p className="mx-auto mt-1.5 max-w-[26ch] text-xs leading-relaxed text-muted-foreground">
          Press Run to queue this workflow. Node results appear here as the worker
          executes them.
        </p>
      </div>
    );
  }

  const queued = execution.status === EXECUTION_STATUS.PENDING;
  const running = execution.status === EXECUTION_STATUS.RUNNING || isRunning;
  const succeeded = execution.status === EXECUTION_STATUS.SUCCESS;
  const failed = execution.status === EXECUTION_STATUS.ERROR;

  const executedNodeIds = Object.keys(execution.nodeResults);

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-border bg-surface-sunken p-3">
        <div className="flex items-center justify-between gap-2">
          <span
            className="flex items-center gap-1.5 text-sm font-semibold"
            data-testid="execution-status"
            data-status={execution.status}
          >
            {queued ? (
              <Clock className="h-4 w-4 text-primary" />
            ) : running ? (
              <Loader2 className="h-4 w-4 animate-spin text-primary" />
            ) : succeeded ? (
              <CheckCircle2 className="h-4 w-4 text-success" />
            ) : (
              <XCircle className="h-4 w-4 text-destructive" />
            )}
            {queued
              ? 'Waiting for a worker'
              : running
                ? 'Running…'
                : succeeded
                  ? 'Execution succeeded'
                  : 'Execution failed'}
          </span>
          <Badge
            variant={succeeded ? 'success' : failed ? 'destructive' : 'primary'}
          >
            {execution.status}
          </Badge>
        </div>

        <dl className="mt-3 grid grid-cols-3 gap-2 text-[11px]">
          <div>
            <dt className="text-muted-foreground">Nodes</dt>
            <dd className="font-medium">{executedNodeIds.length}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Duration</dt>
            <dd className="font-medium">
              {formatDuration(durationBetween(execution.startedAt, execution.finishedAt))}
            </dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Queued for</dt>
            <dd className="font-medium">
              {formatDuration(durationBetween(execution.queuedAt, execution.startedAt))}
            </dd>
          </div>
        </dl>

        <div className="mt-2 flex items-center justify-between gap-2">
          <p className="truncate font-mono text-[10px] text-muted-foreground/70">
            {execution.id}
          </p>
          <p className="shrink-0 text-[10px] text-muted-foreground/70">
            {execution.attempts > 1 && `delivery attempt ${execution.attempts} · `}
            {formatTimestamp(execution.queuedAt)}
          </p>
        </div>
      </div>

      {execution.error && (
        <div className="rounded-lg border border-destructive/40 bg-destructive/10 p-3">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-destructive">
            <AlertTriangle className="h-3.5 w-3.5" />
            {execution.error.nodeName ? `Failed at “${execution.error.nodeName}”` : 'Failed'}
          </p>
          <p className="mt-1.5 break-words text-xs leading-relaxed text-destructive/90">
            {execution.error.message}
          </p>
        </div>
      )}

      {executedNodeIds.length > 0 && (
        <>
          <Separator />
          <div className="space-y-2">
            <h4 className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
              Timeline
            </h4>
            <ExecutionTimeline execution={execution} nodes={nodes} />
          </div>
        </>
      )}

      <Separator />

      <div className="space-y-1.5">
        <h4 className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
          Node results
        </h4>

        {executedNodeIds.length === 0 && (
          <p className="text-xs text-muted-foreground">
            {queued ? 'The run has not started yet.' : 'No node has produced a result yet.'}
          </p>
        )}

        {executedNodeIds.map((nodeId) => {
          const record = execution.nodeResults[nodeId];
          if (!record) return null;
          const label = nodes.find((node) => node.id === nodeId)?.data.label ?? nodeId;
          const nodeFailed = record.status === NODE_EXECUTION_STATUS.ERROR;

          return (
            <button
              key={nodeId}
              type="button"
              onClick={() => onSelectNode(nodeId)}
              className="flex w-full items-center justify-between gap-2 rounded-md border border-border bg-surface-raised px-2.5 py-2 text-left transition-colors hover:border-primary/50 hover:bg-secondary/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span className="flex min-w-0 items-center gap-2">
                {nodeFailed ? (
                  <XCircle className="h-3.5 w-3.5 shrink-0 text-destructive" />
                ) : (
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-success" />
                )}
                <span className="truncate text-xs font-medium">{label}</span>
                {record.attempts > 1 && (
                  <Badge variant="warning" className="shrink-0 px-1.5 py-0 text-[9px]">
                    {record.attempts}×
                  </Badge>
                )}
              </span>
              <span className="flex shrink-0 items-center gap-1.5 text-[11px] text-muted-foreground">
                {formatDuration(record.durationMs)}
                <ChevronRight className="h-3.5 w-3.5" />
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function durationBetween(from: string | null, to: string | null): number | null {
  if (!from || !to) return null;
  const start = Date.parse(from);
  const end = Date.parse(to);
  if (Number.isNaN(start) || Number.isNaN(end)) return null;
  return end - start;
}
