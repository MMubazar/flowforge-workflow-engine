'use client';

import {
  ERROR_PORT_ID,
  NODE_DEFINITIONS,
  NODE_UI_STATE,
  type NodeType,
  type NodeUiState,
} from '@repo/shared';
import { Handle, Position, type NodeProps } from '@xyflow/react';
import { AnimatePresence, motion } from 'framer-motion';
import { AlertCircle, AlertTriangle, Check, Loader2, MinusCircle } from 'lucide-react';
import { memo } from 'react';
import { useGraphValidation } from '@/hooks/use-graph-validation';
import { getNodeIcon } from '@/lib/node-icons';
import { cn } from '@/lib/utils';
import {
  selectNodeAttempt,
  selectNodeUiState,
  useExecutionUiStore,
} from '@/stores/execution-ui-store';
import type { EditorNode } from '@/types/editor';

/**
 * The single custom node renderer, driven entirely by the shared NodeDefinition.
 * A new integration gets a correctly-rendered node (icon, ports, category accent)
 * without a new component — the reason the sidebar and canvas never need touching
 * when nodes are added.
 */
const STATE_STYLES: Record<NodeUiState, { ring: string; badge: string; dim: boolean }> = {
  [NODE_UI_STATE.IDLE]: { ring: 'ring-transparent', badge: '', dim: false },
  [NODE_UI_STATE.RUNNING]: { ring: 'ring-primary/70', badge: 'text-primary', dim: false },
  [NODE_UI_STATE.SUCCESS]: { ring: 'ring-success/70', badge: 'text-success', dim: false },
  [NODE_UI_STATE.ERROR]: { ring: 'ring-destructive/80', badge: 'text-destructive', dim: false },
  // A skipped node is faded rather than coloured: nothing went wrong, the branch
  // simply was not taken.
  [NODE_UI_STATE.SKIPPED]: { ring: 'ring-transparent', badge: 'text-muted-foreground', dim: true },
};

const CATEGORY_ACCENT: Record<string, string> = {
  triggers: 'from-warning/25 to-warning/5 text-warning',
  actions: 'from-primary/25 to-primary/5 text-primary',
  utilities: 'from-success/25 to-success/5 text-success',
};

function WorkflowNodeCardComponent({ id, type, data, selected }: NodeProps<EditorNode>) {
  const definition = NODE_DEFINITIONS[type as NodeType];
  const uiState = useExecutionUiStore((state) => selectNodeUiState(state, id));
  const attempt = useExecutionUiStore((state) => selectNodeAttempt(state, id));

  /*
   * Inline validation (Phase 4): the same rules the server would reject on Run, shown
   * here as they happen. A node with a problem gets an amber marker and a tooltip, so an
   * empty URL or a duplicate name is visible without pressing Run first.
   */
  const validation = useGraphValidation();
  const issues = validation.byNode.get(id) ?? [];

  if (!definition) {
    return (
      <div className="rounded-lg border border-destructive bg-surface px-4 py-3 text-xs text-destructive">
        Unknown node type “{String(type)}”
      </div>
    );
  }

  const Icon = getNodeIcon(definition.icon);
  const stateStyle = STATE_STYLES[uiState];

  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.96, y: -4 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      transition={{ type: 'spring', stiffness: 420, damping: 32 }}
      className={cn(
        'group relative w-[264px] rounded-xl border bg-surface-raised shadow-node ring-2 transition-all',
        stateStyle.ring,
        stateStyle.dim && 'opacity-50 saturate-50',
        selected ? 'border-primary' : 'border-border hover:border-muted-foreground/40',
      )}
    >
      {uiState === NODE_UI_STATE.RUNNING && (
        <span className="pointer-events-none absolute inset-0 animate-pulse-ring rounded-xl ring-2 ring-primary/60" />
      )}

      {definition.inputs.map((port) => (
        <Handle
          key={`in-${port.id}`}
          id={port.id}
          type="target"
          position={Position.Left}
          className="!-left-1.5"
          aria-label={`${definition.label} input`}
        />
      ))}

      {issues.length > 0 && (
        <span
          title={issues.map((issue) => issue.message).join('\n')}
          className="absolute -right-2 -top-2 z-10 flex h-5 w-5 items-center justify-center rounded-full border border-warning/50 bg-warning/20 text-warning"
          aria-label={`${issues.length} configuration ${issues.length === 1 ? 'issue' : 'issues'}`}
        >
          <AlertTriangle className="h-3 w-3" />
        </span>
      )}

      <div className="flex items-start gap-3 p-3.5">
        <div
          className={cn(
            'flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br',
            CATEGORY_ACCENT[definition.category] ?? CATEGORY_ACCENT.actions,
          )}
        >
          <Icon className="h-4.5 w-4.5" strokeWidth={2} />
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <p className="truncate text-sm font-semibold leading-tight">{data.label}</p>
            <AnimatePresence>
              {uiState !== NODE_UI_STATE.IDLE && (
                <motion.span
                  initial={{ opacity: 0, scale: 0.7 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.7 }}
                  className={cn('shrink-0', stateStyle.badge)}
                >
                  {uiState === NODE_UI_STATE.RUNNING && (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  )}
                  {uiState === NODE_UI_STATE.SUCCESS && <Check className="h-3.5 w-3.5" />}
                  {uiState === NODE_UI_STATE.ERROR && <AlertCircle className="h-3.5 w-3.5" />}
                  {uiState === NODE_UI_STATE.SKIPPED && <MinusCircle className="h-3.5 w-3.5" />}
                </motion.span>
              )}
            </AnimatePresence>
          </div>
          <p className="mt-0.5 truncate text-xs text-muted-foreground">
            {definition.description}
          </p>
        </div>
      </div>

      <div className="flex items-center justify-between border-t border-border/70 px-3.5 py-2">
        <span className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground/80">
          {/* A live retry is the one thing worth interrupting the node chrome for. */}
          {attempt !== null
            ? `Retry ${attempt}`
            : definition.isTrigger
              ? 'Trigger'
              : definition.category}
        </span>
        <span className="font-mono text-[10px] text-muted-foreground/60">{definition.type}</span>
      </div>

      {/*
        Nodes that can fail mid-flow have two outputs: `main` and `error`. With more
        than one port they are spread vertically and the error port is red, so an
        error branch is visually obvious on the canvas rather than being a mystery
        second connector.
      */}
      {definition.outputs.map((port, index) => {
        const multiple = definition.outputs.length > 1;
        const isError = port.id === ERROR_PORT_ID;

        return (
          <Handle
            key={`out-${port.id}`}
            id={port.id}
            type="source"
            position={Position.Right}
            style={multiple ? { top: `${32 + index * 26}%` } : undefined}
            className={cn('!-right-1.5', isError && '!bg-destructive hover:!bg-destructive')}
            title={multiple ? port.label : undefined}
            aria-label={`${definition.label} ${port.label} output`}
          />
        );
      })}

      {definition.outputs.length > 1 && (
        <span className="pointer-events-none absolute -right-1 top-[58%] translate-x-full pl-2 text-[9px] font-medium uppercase tracking-wide text-destructive/80">
          err
        </span>
      )}
    </motion.div>
  );
}

export const WorkflowNodeCard = memo(WorkflowNodeCardComponent);
