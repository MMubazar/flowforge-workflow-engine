'use client';

import {
  buildNodeExpression,
  createExpressionScope,
  tryResolveExpression,
  type NodeData,
} from '@repo/shared';
import { ArrowDownToLine, Braces, Eye, MousePointerClick } from 'lucide-react';
import { useMemo } from 'react';
import { Badge } from '@/components/ui/badge';
import { Separator } from '@/components/ui/separator';
import { cn } from '@/lib/utils';
import { useExecutionUiStore } from '@/stores/execution-ui-store';
import { useExpressionTargetStore } from '@/stores/expression-target-store';
import { useWorkflowEditorStore } from '@/stores/workflow-editor-store';
import type { EditorNode } from '@/types/editor';

interface MappedField {
  nodeName: string;
  path: string;
  expression: string;
  preview: string;
  type: string;
}

/**
 * The data browser: what upstream nodes produced, and one click to reference it.
 *
 * Two things make expressions usable, and both are here:
 *
 *  - **click-to-insert** — the exact `{{ $node["X"].json.a.b }}` string, inserted at the
 *    caret of whichever expression field you were editing. No typing a node name by hand
 *    and no discovering a typo at run time.
 *  - **live resolved preview** — the field's current text run through the *same* resolver
 *    the engine uses (it lives in @repo/shared), against the last execution's data. So the
 *    preview cannot disagree with what the server will produce.
 *
 * It needs a previous run to show values: that is honest rather than a limitation to hide,
 * and the empty state says so.
 */
export function DataMappingPanel({ node }: { node: EditorNode }) {
  const nodes = useWorkflowEditorStore((state) => state.nodes);
  const edges = useWorkflowEditorStore((state) => state.edges);
  const execution = useExecutionUiStore((state) => state.execution);
  const target = useExpressionTargetStore((state) => state.target);

  /** Nodes that can be referenced: everything upstream of this one. */
  const upstreamIds = useMemo(
    () => collectUpstream(node.id, edges),
    [edges, node.id],
  );

  const scope = useMemo(() => {
    const entries = nodes
      .map((candidate) => {
        const output = execution?.nodeResults[candidate.id]?.output;
        return output ? { id: candidate.id, name: candidate.data.label, data: output } : null;
      })
      .filter((entry): entry is { id: string; name: string; data: NodeData } => entry !== null);

    return createExpressionScope(entries);
  }, [execution, nodes]);

  const fields = useMemo<MappedField[]>(() => {
    const collected: MappedField[] = [];

    for (const candidate of nodes) {
      if (!upstreamIds.has(candidate.id)) continue;

      const output = execution?.nodeResults[candidate.id]?.output;
      if (!output) continue;

      for (const [path, value] of flatten(output.json)) {
        collected.push({
          nodeName: candidate.data.label,
          path,
          expression: buildNodeExpression(candidate.data.label, path),
          preview: previewOf(value),
          type: typeOf(value),
        });
      }
    }

    return collected;
  }, [execution, nodes, upstreamIds]);

  const resolved = useMemo(() => {
    if (!target || target.value.trim().length === 0) return null;
    return tryResolveExpression(target.value, scope);
  }, [scope, target]);

  return (
    <div className="space-y-4">
      {/* --- live preview of the field being edited --- */}
      <section className="space-y-2">
        <h4 className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
          <Eye className="h-3 w-3" /> Preview
        </h4>

        {!target ? (
          <p className="rounded-md border border-dashed border-border px-3 py-3 text-[11px] leading-relaxed text-muted-foreground">
            Click into a field that accepts expressions to preview it here.
          </p>
        ) : (
          <div className="space-y-1.5 rounded-md border border-border bg-surface-sunken p-2.5">
            <p className="text-[10px] uppercase tracking-wide text-muted-foreground">
              {target.label}
            </p>
            {resolved === null ? (
              <p className="text-[11px] text-muted-foreground">The field is empty.</p>
            ) : resolved.ok ? (
              <pre className="max-h-32 overflow-auto whitespace-pre-wrap break-words font-mono text-[11px] text-success">
                {previewOf(resolved.value)}
              </pre>
            ) : (
              <p className="break-words text-[11px] leading-relaxed text-destructive">
                {resolved.error}
              </p>
            )}
          </div>
        )}
      </section>

      <Separator />

      {/* --- upstream data browser --- */}
      <section className="space-y-2">
        <h4 className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
          <Braces className="h-3 w-3" /> Upstream data
        </h4>

        {upstreamIds.size === 0 && (
          <p className="rounded-md border border-dashed border-border px-3 py-4 text-center text-[11px] leading-relaxed text-muted-foreground">
            Nothing upstream yet. Connect this node to a trigger or another node first.
          </p>
        )}

        {upstreamIds.size > 0 && fields.length === 0 && (
          <p className="rounded-md border border-dashed border-border px-3 py-4 text-center text-[11px] leading-relaxed text-muted-foreground">
            Run the workflow once and the upstream fields will be listed here, with their
            values, ready to insert.
          </p>
        )}

        {fields.length > 0 && (
          <div className="space-y-1">
            {fields.map((field) => (
              <button
                key={`${field.nodeName}:${field.path}`}
                type="button"
                disabled={!target}
                title={
                  target
                    ? `Insert into "${target.label}"`
                    : 'Click into an expression field first'
                }
                onClick={() => target?.insert(field.expression)}
                className={cn(
                  'group flex w-full items-center gap-2 rounded-md border border-border bg-surface-raised px-2.5 py-1.5 text-left transition-colors',
                  target
                    ? 'hover:border-primary/50 hover:bg-secondary/50'
                    : 'cursor-not-allowed opacity-60',
                )}
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-mono text-[11px]">
                    <span className="text-muted-foreground">{field.nodeName}</span>
                    <span className="text-muted-foreground/50"> · </span>
                    {field.path}
                  </span>
                  <span className="block truncate text-[10px] text-muted-foreground">
                    {field.preview}
                  </span>
                </span>

                <Badge variant="outline" className="shrink-0 px-1.5 py-0 text-[9px]">
                  {field.type}
                </Badge>

                {target && (
                  <ArrowDownToLine className="h-3.5 w-3.5 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
                )}
              </button>
            ))}
          </div>
        )}
      </section>

      {!target && fields.length > 0 && (
        <p className="flex items-start gap-1.5 rounded-md border border-border bg-surface-sunken p-2.5 text-[11px] leading-relaxed text-muted-foreground">
          <MousePointerClick className="mt-px h-3.5 w-3.5 shrink-0" />
          Go to the Config tab, click into a field, then come back and click a value to
          insert its expression.
        </p>
      )}
    </div>
  );
}

/** Ids of every node that can reach `nodeId`, walking edges backwards. */
function collectUpstream(
  nodeId: string,
  edges: Array<{ source: string; target: string }>,
): Set<string> {
  const upstream = new Set<string>();
  const queue = [nodeId];

  while (queue.length > 0) {
    const current = queue.shift() as string;
    for (const edge of edges) {
      if (edge.target !== current) continue;
      if (upstream.has(edge.source)) continue;
      upstream.add(edge.source);
      queue.push(edge.source);
    }
  }

  return upstream;
}

/** Flattens an object into `a.b[0].c` paths, so each leaf is directly referenceable. */
function flatten(value: unknown, prefix = '', depth = 0): Array<[string, unknown]> {
  // A depth cap keeps a pathological payload from producing thousands of rows.
  if (depth > 4) return [[prefix, value]];

  if (Array.isArray(value)) {
    if (value.length === 0) return [[prefix, value]];
    return value
      .slice(0, 5)
      .flatMap((item, index) => flatten(item, `${prefix}[${index}]`, depth + 1));
  }

  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>);
    if (entries.length === 0) return [[prefix, value]];
    return entries.flatMap(([key, item]) =>
      flatten(item, prefix.length > 0 ? `${prefix}.${key}` : key, depth + 1),
    );
  }

  return [[prefix, value]];
}

function typeOf(value: unknown): string {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  return typeof value;
}

function previewOf(value: unknown): string {
  if (value === null) return 'null';
  if (value === undefined) return 'undefined';
  if (typeof value === 'string') return value.length > 120 ? `${value.slice(0, 120)}…` : value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);

  try {
    const json = JSON.stringify(value);
    return json.length > 120 ? `${json.slice(0, 120)}…` : json;
  } catch {
    return String(value);
  }
}
