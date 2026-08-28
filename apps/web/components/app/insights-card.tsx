'use client';

import { Activity, AlertTriangle, CheckCircle2, Clock, Hourglass, Timer } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useMetricsQuery } from '@/hooks/use-metrics-query';
import { formatDuration } from '@/lib/utils';

/**
 * Workspace execution metrics (Phase 5).
 *
 * Deliberately small: five numbers a person can read at a glance and act on. Queue latency
 * earns its place because it is the one metric that says "add another worker" rather than
 * "fix a workflow" — a rising latency with a healthy success rate is a capacity problem.
 *
 * The card hides itself when nothing has run yet: an empty dashboard full of zeroes reads
 * as broken, and a new workspace has no story to tell.
 */
export function InsightsCard({ windowMinutes = 60 }: { windowMinutes?: number }) {
  const { data, isPending, isError } = useMetricsQuery(windowMinutes);

  if (isPending) {
    return <Skeleton className="mb-6 h-[104px] w-full" />;
  }

  // A metrics failure must never be the thing standing between someone and their
  // workflows, so this degrades to nothing at all.
  if (isError || !data || data.total === 0) return null;

  const healthy = data.errorRate === 0;

  return (
    <Card className="mb-6">
      <CardHeader className="flex-row items-center justify-between gap-2 pb-3">
        <CardTitle className="flex items-center gap-2 text-sm">
          <Activity className="h-4 w-4 text-primary" />
          Last {formatWindow(data.windowMinutes)}
        </CardTitle>
        <Badge variant={healthy ? 'success' : data.errorRate > 0.2 ? 'destructive' : 'warning'}>
          {formatPercent(data.successRate)} success
        </Badge>
      </CardHeader>

      <CardContent>
        <dl className="grid grid-cols-2 gap-4 sm:grid-cols-5">
          <Stat
            icon={<Activity className="h-3.5 w-3.5" />}
            label="Runs"
            value={String(data.total)}
            hint={`${data.executionsPerMinute.toFixed(1)}/min`}
          />
          <Stat
            icon={<CheckCircle2 className="h-3.5 w-3.5 text-success" />}
            label="Succeeded"
            value={String(data.succeeded)}
          />
          <Stat
            icon={<AlertTriangle className="h-3.5 w-3.5 text-destructive" />}
            label="Failed"
            value={String(data.failed)}
            hint={data.failed > 0 ? `${formatPercent(data.errorRate)} of finished` : undefined}
          />
          <Stat
            icon={<Timer className="h-3.5 w-3.5" />}
            label="Avg duration"
            value={formatDuration(data.averageDurationMs)}
          />
          <Stat
            icon={<Hourglass className="h-3.5 w-3.5" />}
            label="Queue wait"
            value={formatDuration(data.averageQueueLatencyMs)}
            hint={data.pending > 0 ? `${data.pending} waiting` : undefined}
          />
        </dl>

        {data.slowestNodes.length > 0 && (
          <div className="mt-4 border-t border-border pt-3">
            <p className="mb-2 flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
              <Clock className="h-3 w-3" /> Slowest nodes
            </p>
            <ul className="flex flex-wrap gap-1.5">
              {data.slowestNodes.slice(0, 5).map((node) => (
                <li
                  key={node.nodeName}
                  className="rounded-md border border-border bg-surface-sunken px-2 py-1 text-[11px]"
                  title={`${node.samples} ${node.samples === 1 ? 'run' : 'runs'}, slowest ${formatDuration(node.maxMs)}`}
                >
                  <span className="font-medium">{node.nodeName}</span>
                  <span className="ml-1.5 text-muted-foreground">
                    {formatDuration(node.averageMs)}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function Stat({
  icon,
  label,
  value,
  hint,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  hint?: string;
}) {
  return (
    <div>
      <dt className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
        {icon} {label}
      </dt>
      <dd className="mt-0.5 text-lg font-semibold tabular-nums leading-none">{value}</dd>
      {hint && <p className="mt-1 text-[10px] text-muted-foreground">{hint}</p>}
    </div>
  );
}

function formatPercent(ratio: number): string {
  return `${Math.round(ratio * 100)}%`;
}

function formatWindow(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.round(minutes / 60);
  return hours === 1 ? 'hour' : `${hours} hours`;
}
