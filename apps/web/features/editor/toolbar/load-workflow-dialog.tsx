'use client';

import { FileWarning, Loader2, Workflow } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Skeleton } from '@/components/ui/skeleton';
import { useWorkflowsQuery } from '@/hooks/use-workflow-queries';
import { formatRelativeTime } from '@/lib/utils';

interface LoadWorkflowDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  currentWorkflowId: string | null;
  hasUnsavedChanges: boolean;
}

export function LoadWorkflowDialog({
  open,
  onOpenChange,
  currentWorkflowId,
  hasUnsavedChanges,
}: LoadWorkflowDialogProps) {
  const router = useRouter();
  const { data, isPending, isError, error, refetch } = useWorkflowsQuery();

  const handleOpen = (id: string) => {
    onOpenChange(false);
    router.push(`/workflows/${id}`);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Load workflow</DialogTitle>
          <DialogDescription>
            {hasUnsavedChanges
              ? 'You have unsaved changes — save first if you want to keep them.'
              : 'Open a saved workflow in the editor.'}
          </DialogDescription>
        </DialogHeader>

        {isPending && (
          <div className="space-y-2">
            <Skeleton className="h-14 w-full" />
            <Skeleton className="h-14 w-full" />
            <Skeleton className="h-14 w-full" />
          </div>
        )}

        {isError && (
          <div className="rounded-lg border border-destructive/40 bg-destructive/10 p-4 text-center">
            <FileWarning className="mx-auto mb-2 h-5 w-5 text-destructive" />
            <p className="text-xs text-destructive">{error.message}</p>
            <Button variant="outline" size="sm" onClick={() => void refetch()} className="mt-3">
              Try again
            </Button>
          </div>
        )}

        {data && data.length === 0 && (
          <p className="rounded-lg border border-dashed border-border p-6 text-center text-xs text-muted-foreground">
            No workflows saved yet.
          </p>
        )}

        {data && data.length > 0 && (
          <ScrollArea className="max-h-[340px]">
            <div className="space-y-1.5 pr-2">
              {data.map((workflow) => (
                <button
                  key={workflow.id}
                  type="button"
                  onClick={() => handleOpen(workflow.id)}
                  className="flex w-full items-center gap-3 rounded-lg border border-border bg-surface-raised p-3 text-left transition-colors hover:border-primary/50 hover:bg-secondary/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-secondary text-muted-foreground">
                    <Workflow className="h-4 w-4" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2">
                      <span className="truncate text-sm font-medium">{workflow.name}</span>
                      {workflow.id === currentWorkflowId && (
                        <span className="shrink-0 text-[10px] uppercase tracking-wide text-primary">
                          current
                        </span>
                      )}
                    </span>
                    <span className="block truncate text-[11px] text-muted-foreground">
                      {workflow.nodeCount} node{workflow.nodeCount === 1 ? '' : 's'} · updated{' '}
                      {formatRelativeTime(workflow.updatedAt)}
                    </span>
                  </span>
                  {isPending && <Loader2 className="h-4 w-4 animate-spin" />}
                </button>
              ))}
            </div>
          </ScrollArea>
        )}
      </DialogContent>
    </Dialog>
  );
}
