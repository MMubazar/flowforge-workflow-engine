'use client';

import { NODE_EXECUTION_STATUS, type NodeExecutionRecord } from '@repo/shared';
import { AlertTriangle, Clock, Timer } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { formatDuration, formatTimestamp } from '@/lib/utils';
import { JsonViewer } from './json-viewer';

interface NodeResultViewProps {
  record: NodeExecutionRecord | null;
  nodeLabel: string;
}

/** Per-node run detail: status, duration, input, output, error (§34). */
export function NodeResultView({ record, nodeLabel }: NodeResultViewProps) {
  if (!record) {
    return (
      <div className="rounded-lg border border-dashed border-border p-6 text-center">
        <p className="text-sm font-medium">No result yet</p>
        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
          Run the workflow to see what “{nodeLabel}” received and produced.
        </p>
      </div>
    );
  }

  const failed = record.status === NODE_EXECUTION_STATUS.ERROR;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant={failed ? 'destructive' : 'success'}>{record.status}</Badge>
        <Badge variant="outline">
          <Timer className="h-3 w-3" /> {formatDuration(record.durationMs)}
        </Badge>
        <Badge variant="outline">
          <Clock className="h-3 w-3" /> {formatTimestamp(record.startedAt)}
        </Badge>
      </div>

      {record.error && (
        <div className="rounded-lg border border-destructive/40 bg-destructive/10 p-3">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-destructive">
            <AlertTriangle className="h-3.5 w-3.5" />
            {record.error.code ?? 'Error'}
          </p>
          <p className="mt-1.5 break-words text-xs leading-relaxed text-destructive/90">
            {record.error.message}
          </p>
        </div>
      )}

      <section className="space-y-1.5">
        <h4 className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
          Input
        </h4>
        <JsonViewer value={record.input?.json ?? null} emptyLabel="No input data" />
      </section>

      <section className="space-y-1.5">
        <h4 className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
          Output
        </h4>
        <JsonViewer
          value={record.output?.json ?? null}
          emptyLabel={failed ? 'Node failed before producing output' : 'No output data'}
        />
      </section>
    </div>
  );
}
