'use client';

import {
  NODE_CATEGORY_LABELS,
  NODE_CATEGORY_ORDER,
  NODE_DEFINITION_LIST,
  type NodeDefinition,
} from '@repo/shared';
import { Search, X } from 'lucide-react';
import { useMemo, useState, type DragEvent } from 'react';
import { Input } from '@/components/ui/input';
import { ScrollArea } from '@/components/ui/scroll-area';
import { getNodeIcon } from '@/lib/node-icons';
import { cn } from '@/lib/utils';
import { NODE_DRAG_MIME } from '../nodes/node-types';

interface NodePaletteProps {
  /** Fallback for keyboard/click users: adds the node at a default position. */
  onAddNode: (definition: NodeDefinition) => void;
}

export function NodePalette({ onAddNode }: NodePaletteProps) {
  const [query, setQuery] = useState('');

  const grouped = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const matches = NODE_DEFINITION_LIST.filter((definition) => {
      if (needle.length === 0) return true;
      return (
        definition.label.toLowerCase().includes(needle) ||
        definition.description.toLowerCase().includes(needle) ||
        definition.type.toLowerCase().includes(needle)
      );
    });

    return NODE_CATEGORY_ORDER.map((category) => ({
      category,
      label: NODE_CATEGORY_LABELS[category],
      items: matches.filter((definition) => definition.category === category),
    })).filter((group) => group.items.length > 0);
  }, [query]);

  const handleDragStart = (event: DragEvent<HTMLButtonElement>, definition: NodeDefinition) => {
    event.dataTransfer.setData(NODE_DRAG_MIME, definition.type);
    event.dataTransfer.effectAllowed = 'move';
  };

  return (
    <aside className="flex h-full w-[272px] shrink-0 flex-col border-r border-border bg-surface">
      <div className="border-b border-border p-3">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search nodes"
            aria-label="Search nodes"
            className="h-8 pl-8 pr-8 text-xs"
          />
          {query.length > 0 && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear search"
              className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      <ScrollArea className="flex-1">
        <div className="space-y-5 p-3">
          {grouped.length === 0 && (
            <p className="px-1 py-6 text-center text-xs text-muted-foreground">
              No nodes match “{query}”.
            </p>
          )}

          {grouped.map((group) => (
            <section key={group.category}>
              <h3 className="mb-2 px-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                {group.label}
              </h3>
              <div className="space-y-1.5">
                {group.items.map((definition) => {
                  const Icon = getNodeIcon(definition.icon);
                  return (
                    <button
                      key={definition.type}
                      type="button"
                      // Stable hook for the E2E suite: the visible label is a product
                      // decision and may be reworded, the node type may not.
                      data-testid={`palette-${definition.type}`}
                      draggable
                      onDragStart={(event) => handleDragStart(event, definition)}
                      onClick={() => onAddNode(definition)}
                      title={`Drag onto the canvas, or click to add ${definition.label}`}
                      className={cn(
                        'group flex w-full cursor-grab items-start gap-2.5 rounded-lg border border-border bg-surface-raised p-2.5 text-left transition-all',
                        'hover:border-primary/50 hover:bg-secondary/50 active:cursor-grabbing',
                        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                      )}
                    >
                      <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-secondary text-muted-foreground group-hover:text-foreground">
                        <Icon className="h-4 w-4" />
                      </span>
                      <span className="min-w-0">
                        <span className="block truncate text-xs font-medium">
                          {definition.label}
                        </span>
                        <span className="block truncate text-[11px] text-muted-foreground">
                          {definition.description}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      </ScrollArea>

      <p className="border-t border-border px-3 py-2.5 text-[11px] leading-relaxed text-muted-foreground">
        Drag a node onto the canvas or click to add it.
      </p>
    </aside>
  );
}
