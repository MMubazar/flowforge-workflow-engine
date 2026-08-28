'use client';

import type { WorkflowValidationIssue } from '@repo/shared';
import { AlertTriangle, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useWorkflowEditorStore } from '@/stores/workflow-editor-store';

interface ValidationIssuesBannerProps {
  title: string;
  issues: WorkflowValidationIssue[];
  onDismiss: () => void;
}

/**
 * Structured graph-validation errors from the API (§8). Issues carrying a nodeId are
 * clickable so the user lands on the offending node.
 */
export function ValidationIssuesBanner({
  title,
  issues,
  onDismiss,
}: ValidationIssuesBannerProps) {
  const selectNode = useWorkflowEditorStore((state) => state.selectNode);
  const nodes = useWorkflowEditorStore((state) => state.nodes);

  // Per-node duplicates (e.g. one CYCLE_DETECTED summary plus one per node) add noise.
  const unique = issues.filter(
    (issue, index) =>
      issues.findIndex((other) => other.code === issue.code && other.message === issue.message) ===
      index,
  );

  return (
    <div className="pointer-events-auto absolute left-1/2 top-4 z-20 w-[min(560px,calc(100%-2rem))] -translate-x-1/2 rounded-xl border border-destructive/40 bg-popover/95 p-4 shadow-panel backdrop-blur">
      <div className="flex items-start gap-3">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-destructive">{title}</p>
          <ul className="mt-2 space-y-1.5">
            {unique.slice(0, 6).map((issue, index) => {
              const nodeExists = issue.nodeId
                ? nodes.some((node) => node.id === issue.nodeId)
                : false;

              return (
                <li key={`${issue.code}-${index}`} className="text-xs leading-relaxed">
                  <span className="text-muted-foreground">{issue.message}</span>
                  {nodeExists && issue.nodeId && (
                    <button
                      type="button"
                      onClick={() => selectNode(issue.nodeId as string)}
                      className="ml-1.5 text-primary underline-offset-2 hover:underline"
                    >
                      show node
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
          {unique.length > 6 && (
            <p className="mt-2 text-[11px] text-muted-foreground">
              …and {unique.length - 6} more.
            </p>
          )}
        </div>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Dismiss"
          onClick={onDismiss}
          className="shrink-0 text-muted-foreground"
        >
          <X />
        </Button>
      </div>
    </div>
  );
}
