'use client';

import { NODE_TYPES, getDefaultNodeConfig } from '@repo/shared';
import {
  AlertCircle,
  ArrowRight,
  GitBranch,
  LayoutTemplate,
  Loader2,
  Plus,
  Workflow as WorkflowIcon,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { InsightsCard } from '@/components/app/insights-card';
import { UserMenu } from '@/components/app/user-menu';
import { usePermissions } from '@/hooks/use-permissions';
import { useCreateWorkflowMutation, useWorkflowsQuery } from '@/hooks/use-workflow-queries';
import { formatRelativeTime } from '@/lib/utils';

/**
 * Workflow list / entry point. A new workflow is created with a Webhook Trigger
 * already on the canvas, because every executable workflow needs one.
 */
export default function HomePage() {
  const router = useRouter();
  const { data, isPending, isError, error, refetch } = useWorkflowsQuery();
  const createMutation = useCreateWorkflowMutation();
  const { can } = usePermissions();
  const canCreate = can('EDIT_WORKFLOW');

  const handleCreate = () => {
    createMutation.mutate(
      {
        name: 'Untitled workflow',
        nodes: [
          {
            id: 'trigger-1',
            type: NODE_TYPES.WEBHOOK_TRIGGER,
            position: { x: 120, y: 200 },
            data: {
              label: 'Webhook Trigger',
              config: getDefaultNodeConfig(NODE_TYPES.WEBHOOK_TRIGGER),
            },
          },
        ],
        edges: [],
      },
      { onSuccess: (workflow) => router.push(`/workflows/${workflow.id}`) },
    );
  };

  return (
    <div className="mx-auto max-w-5xl px-6 py-8">
      <nav className="mb-8 flex items-center justify-between gap-4">
        <span className="flex items-center gap-2">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary/15 text-primary">
            <GitBranch className="h-4 w-4" />
          </span>
          <span className="text-sm font-semibold tracking-tight">FlowForge</span>
          <Badge variant="outline">Phase 5</Badge>
        </span>
        <UserMenu />
      </nav>

      <header className="mb-10 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Workflows</h1>
          <p className="mt-1.5 max-w-xl text-sm leading-relaxed text-muted-foreground">
            Build automations on a canvas: connect a trigger to actions, configure each node,
            then run it on a schedule, from a webhook, or by hand — and watch every node
            execute live.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button variant="outline" asChild>
            <Link href="/templates">
              <LayoutTemplate /> Templates
            </Link>
          </Button>
          <Button onClick={handleCreate} disabled={!canCreate || createMutation.isPending}>
            {createMutation.isPending ? <Loader2 className="animate-spin" /> : <Plus />}
            New workflow
          </Button>
        </div>
      </header>

      <InsightsCard />

      {createMutation.isError && (
        <div className="mb-6 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-xs">
          <span className="font-medium text-destructive">Could not create workflow: </span>
          <span className="text-muted-foreground">{createMutation.error.message}</span>
        </div>
      )}

      {isPending && (
        <div className="grid gap-3 sm:grid-cols-2">
          <Skeleton className="h-[104px] w-full" />
          <Skeleton className="h-[104px] w-full" />
          <Skeleton className="h-[104px] w-full" />
        </div>
      )}

      {isError && (
        <Card className="border-destructive/40 bg-destructive/5">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-destructive">
              <AlertCircle className="h-4 w-4" /> Cannot reach the API
            </CardTitle>
            <CardDescription>{error.message}</CardDescription>
          </CardHeader>
          <CardContent>
            <p className="mb-3 text-xs leading-relaxed text-muted-foreground">
              Start the backend with <code className="font-mono">pnpm dev:api</code> and make sure
              PostgreSQL is running.
            </p>
            <Button variant="outline" size="sm" onClick={() => void refetch()}>
              Try again
            </Button>
          </CardContent>
        </Card>
      )}

      {data && data.length === 0 && (
        <Card className="border-dashed">
          <CardContent className="flex flex-col items-center py-14 text-center">
            <span className="mb-4 flex h-11 w-11 items-center justify-center rounded-xl bg-secondary text-muted-foreground">
              <WorkflowIcon className="h-5 w-5" />
            </span>
            <CardTitle>No workflows yet</CardTitle>
            <CardDescription className="mt-1.5 max-w-sm">
              Start from a template, create a blank workflow, or run{' '}
              <code className="font-mono">pnpm db:seed</code> for the example.
            </CardDescription>
            <div className="mt-6 flex gap-2">
              <Button variant="outline" asChild>
                <Link href="/templates">
                  <LayoutTemplate /> Browse templates
                </Link>
              </Button>
              <Button onClick={handleCreate} disabled={!canCreate || createMutation.isPending}>
                <Plus /> New workflow
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {data && data.length > 0 && (
        <div className="grid gap-3 sm:grid-cols-2">
          {data.map((workflow) => (
            <Link
              key={workflow.id}
              href={`/workflows/${workflow.id}`}
              className="group rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Card className="h-full transition-colors group-hover:border-primary/50 group-hover:bg-secondary/30">
                <CardHeader>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <CardTitle className="truncate">{workflow.name}</CardTitle>
                      <CardDescription className="mt-1">
                        {workflow.nodeCount} node{workflow.nodeCount === 1 ? '' : 's'} · updated{' '}
                        {formatRelativeTime(workflow.updatedAt)}
                      </CardDescription>
                    </div>
                    <ArrowRight className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-foreground" />
                  </div>
                </CardHeader>
              </Card>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
