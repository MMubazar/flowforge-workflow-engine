'use client';

import { EXECUTION_STATUS, type ExecutionSummaryDto } from '@repo/shared';
import { useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Loader2,
  XCircle,
} from 'lucide-react';
import { useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { queryKeys, useExecutionsQuery } from '@/hooks/use-workflow-queries';
import { api } from '@/lib/api-client';
import { formatDuration, formatRelativeTime } from '@/lib/utils';
import { useExecutionUiStore } from '@/stores/execution-ui-store';

const PAGE_SIZE = 10;

/**
 * Execution history for the current workflow.
 *
 * Selecting a row loads that execution into the canvas projection, which is how a
 * past run can be replayed visually: node colours, per-node input/output and the
 * timeline all come from the same ExecutionDto the live stream produces.
 */
export function ExecutionList({ workflowId }: { workflowId: string }) {
  const [offset, setOffset] = useState(0);
  const { data, isPending, isError, error, refetch } = useExecutionsQuery(workflowId, {
    limit: PAGE_SIZE,
    offset,
  });

  const queryClient = useQueryClient();
  const setExecution = useExecutionUiStore((state) => state.setExecution);
  const currentId = useExecutionUiStore((state) => state.execution?.id ?? null);
  const [loadingId, setLoadingId] = useState<string | null>(null);

  const open = async (executionId: string): Promise<void> => {
    setLoadingId(executionId);
    try {
      const execution = await queryClient.fetchQuery({
        queryKey: queryKeys.execution(executionId),
        queryFn: () => api.getExecution(executionId),
      });
      setExecution(execution);
    } finally {
      setLoadingId(null);
    }
  };

  if (isPending) {
    return (
      <div className="space-y-2">
        <Skeleton className="h-14 w-full" />
        <Skeleton className="h-14 w-full" />
        <Skeleton className="h-14 w-full" />
      </div>
    );
  }

  if (isError) {
    return (
      <div className="rounded-lg border border-destructive/40 bg-destructive/10 p-4 text-center">
        <AlertCircle className="mx-auto mb-2 h-5 w-5 text-destructive" />
        <p className="text-xs text-destructive">{error.message}</p>
        <Button variant="outline" size="sm" onClick={() => void refetch()} className="mt-3">
          Try again
        </Button>
      </div>
    );
  }

  if (data.items.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-border p-8 text-center">
        <Clock className="mx-auto mb-3 h-5 w-5 text-muted-foreground" />
        <p className="text-sm font-medium">No runs yet</p>
        <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
          Every run of this workflow is recorded here.
        </p>
      </div>
    );
  }

  const shownTo = Math.min(offset + data.items.length, data.total);

  return (
    <div className="space-y-3">
      <div className="space-y-1.5">
        {data.items.map((execution) => (
          <ExecutionRow
            key={execution.id}
            execution={execution}
            active={execution.id === currentId}
            loading={loadingId === execution.id}
            onOpen={() => void open(execution.id)}
          />
        ))}
      </div>

      <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
        <span>
          {offset + 1}–{shownTo} of {data.total}
        </span>
        <div className="flex gap-1">
          <Button
            variant="outline"
            size="icon-sm"
            aria-label="Previous page"
            disabled={offset === 0}
            onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}
          >
            <ChevronLeft />
          </Button>
          <Button
            variant="outline"
            size="icon-sm"
            aria-label="Next page"
            disabled={shownTo >= data.total}
            onClick={() => setOffset(offset + PAGE_SIZE)}
          >
            <ChevronRight />
          </Button>
        </div>
      </div>
    </div>
  );
}

function ExecutionRow({
  execution,
  active,
  loading,
  onOpen,
}: {
  execution: ExecutionSummaryDto;
  active: boolean;
  loading: boolean;
  onOpen: () => void;
}) {
  const inFlight =
    execution.status === EXECUTION_STATUS.PENDING ||
    execution.status === EXECUTION_STATUS.RUNNING;

  return (
    <button
      type="button"
      onClick={onOpen}
      className={`flex w-full items-start gap-2.5 rounded-lg border p-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
        active
          ? 'border-primary bg-secondary/40'
          : 'border-border bg-surface-raised hover:border-primary/50 hover:bg-secondary/40'
      }`}
    >
      <span className="mt-0.5 shrink-0">
        {loading ? (
          <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
        ) : inFlight ? (
          <Loader2 className="h-4 w-4 animate-spin text-primary" />
        ) : execution.status === EXECUTION_STATUS.SUCCESS ? (
          <CheckCircle2 className="h-4 w-4 text-success" />
        ) : (
          <XCircle className="h-4 w-4 text-destructive" />
        )}
      </span>

      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2">
          <span className="text-xs font-medium">{formatRelativeTime(execution.queuedAt)}</span>
          <Badge
            variant={
              execution.status === EXECUTION_STATUS.SUCCESS
                ? 'success'
                : inFlight
                  ? 'primary'
                  : 'destructive'
            }
            className="px-1.5 py-0 text-[9px]"
          >
            {execution.status}
          </Badge>
        </span>

        <span className="mt-0.5 block truncate text-[11px] text-muted-foreground">
          {execution.errorMessage
            ? execution.errorMessage
            : `${execution.nodeCount} node${execution.nodeCount === 1 ? '' : 's'} · ${formatDuration(
                execution.durationMs,
              )}${
                execution.queueLatencyMs !== null
                  ? ` · queued ${formatDuration(execution.queueLatencyMs)}`
                  : ''
              }`}
        </span>
      </span>
    </button>
  );
}
