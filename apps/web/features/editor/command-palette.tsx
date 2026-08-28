'use client';

import {
  NODE_CATEGORY_LABELS,
  NODE_DEFINITION_LIST,
  type NodeDefinition,
} from '@repo/shared';
import { useReactFlow } from '@xyflow/react';
import {
  ClipboardPaste,
  Copy,
  Grid3x3,
  KeyRound,
  LayoutTemplate,
  Maximize,
  Play,
  Plus,
  Redo2,
  Save,
  Trash2,
  Undo2,
  Wand2,
} from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { getNodeIcon } from '@/lib/node-icons';
import { cn } from '@/lib/utils';
import { useWorkflowEditorStore } from '@/stores/workflow-editor-store';

interface Command {
  id: string;
  label: string;
  hint?: string;
  group: string;
  icon: ReactNode;
  run: () => void;
}

interface CommandPaletteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSave: () => void;
  onRun: () => void;
  canRun: boolean;
  canEdit: boolean;
}

/**
 * ⌘K palette.
 *
 * The point is not the search box — it is that every canvas action has *one* definition
 * that the palette, the toolbar and the keyboard shortcuts all invoke. Adding a node from
 * here goes through the same `addNode` the sidebar drag does, so there is no second code
 * path to keep in sync.
 */
export function CommandPalette({
  open,
  onOpenChange,
  onSave,
  onRun,
  canRun,
  canEdit,
}: CommandPaletteProps) {
  const router = useRouter();
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const addNode = useWorkflowEditorStore((state) => state.addNode);
  const undo = useWorkflowEditorStore((state) => state.undo);
  const redo = useWorkflowEditorStore((state) => state.redo);
  const copySelection = useWorkflowEditorStore((state) => state.copySelection);
  const paste = useWorkflowEditorStore((state) => state.paste);
  const duplicateSelection = useWorkflowEditorStore((state) => state.duplicateSelection);
  const deleteSelection = useWorkflowEditorStore((state) => state.deleteSelection);
  const toggleSnapToGrid = useWorkflowEditorStore((state) => state.toggleSnapToGrid);
  const autoLayout = useWorkflowEditorStore((state) => state.autoLayout);
  const snapToGrid = useWorkflowEditorStore((state) => state.snapToGrid);
  const nodeCount = useWorkflowEditorStore((state) => state.nodes.length);

  const { fitView } = useReactFlow();

  const commands = useMemo<Command[]>(() => {
    const close = (action: () => void) => () => {
      action();
      onOpenChange(false);
    };

    const nodeCommands: Command[] = canEdit
      ? NODE_DEFINITION_LIST.map((definition: NodeDefinition) => {
          const Icon = getNodeIcon(definition.icon);
          return {
            id: `add:${definition.type}`,
            label: `Add ${definition.label}`,
            hint: definition.description,
            group: NODE_CATEGORY_LABELS[definition.category],
            icon: <Icon className="h-4 w-4" />,
            run: close(() =>
              addNode(definition.type, {
                x: 160 + nodeCount * 40,
                y: 160 + nodeCount * 30,
              }),
            ),
          };
        })
      : [];

    const actions: Command[] = [
      {
        id: 'run',
        label: 'Run workflow',
        hint: canRun ? undefined : 'Add a node first',
        group: 'Actions',
        icon: <Play className="h-4 w-4" />,
        run: close(onRun),
      },
      {
        id: 'save',
        label: 'Save workflow',
        group: 'Actions',
        icon: <Save className="h-4 w-4" />,
        run: close(onSave),
      },
      {
        id: 'layout',
        label: 'Tidy up (auto-layout)',
        hint: 'Arrange nodes in execution order',
        group: 'Canvas',
        icon: <Wand2 className="h-4 w-4" />,
        run: close(autoLayout),
      },
      {
        id: 'snap',
        label: snapToGrid ? 'Turn off grid snapping' : 'Turn on grid snapping',
        group: 'Canvas',
        icon: <Grid3x3 className="h-4 w-4" />,
        run: close(toggleSnapToGrid),
      },
      {
        id: 'fit',
        label: 'Fit view',
        group: 'Canvas',
        icon: <Maximize className="h-4 w-4" />,
        run: close(() => void fitView({ padding: 0.25, duration: 300 })),
      },
      {
        id: 'copy',
        label: 'Copy selection',
        group: 'Canvas',
        icon: <Copy className="h-4 w-4" />,
        run: close(() => void copySelection()),
      },
      {
        id: 'paste',
        label: 'Paste',
        group: 'Canvas',
        icon: <ClipboardPaste className="h-4 w-4" />,
        run: close(() => void paste()),
      },
      {
        id: 'duplicate',
        label: 'Duplicate selection',
        group: 'Canvas',
        icon: <Plus className="h-4 w-4" />,
        run: close(() => void duplicateSelection()),
      },
      {
        id: 'delete',
        label: 'Delete selection',
        group: 'Canvas',
        icon: <Trash2 className="h-4 w-4" />,
        run: close(() => void deleteSelection()),
      },
      {
        id: 'undo',
        label: 'Undo',
        group: 'Canvas',
        icon: <Undo2 className="h-4 w-4" />,
        run: close(undo),
      },
      {
        id: 'redo',
        label: 'Redo',
        group: 'Canvas',
        icon: <Redo2 className="h-4 w-4" />,
        run: close(redo),
      },
      {
        id: 'go:templates',
        label: 'Go to templates',
        group: 'Navigate',
        icon: <LayoutTemplate className="h-4 w-4" />,
        run: close(() => router.push('/templates')),
      },
      {
        id: 'go:credentials',
        label: 'Go to credentials',
        group: 'Navigate',
        icon: <KeyRound className="h-4 w-4" />,
        run: close(() => router.push('/credentials')),
      },
    ];

    // Viewers get navigation and view commands, but nothing that mutates.
    const editingIds = new Set(['run', 'save', 'layout', 'copy', 'paste', 'duplicate', 'delete', 'undo', 'redo']);
    const allowed = canEdit ? actions : actions.filter((command) => !editingIds.has(command.id));

    return [...allowed, ...nodeCommands];
  }, [
    addNode,
    autoLayout,
    canEdit,
    canRun,
    copySelection,
    deleteSelection,
    duplicateSelection,
    fitView,
    nodeCount,
    onOpenChange,
    onRun,
    onSave,
    paste,
    redo,
    router,
    snapToGrid,
    toggleSnapToGrid,
    undo,
  ]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (needle.length === 0) return commands;

    return commands.filter(
      (command) =>
        command.label.toLowerCase().includes(needle) ||
        command.group.toLowerCase().includes(needle) ||
        (command.hint?.toLowerCase().includes(needle) ?? false),
    );
  }, [commands, query]);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIndex(0);
      // Focus after the dialog's mount animation, or the caret lands nowhere.
      const timer = window.setTimeout(() => inputRef.current?.focus(), 30);
      return () => window.clearTimeout(timer);
    }
    return undefined;
  }, [open]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  const handleKeyDown = (event: React.KeyboardEvent): void => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex((index) => Math.min(index + 1, filtered.length - 1));
      return;
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((index) => Math.max(index - 1, 0));
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      filtered[activeIndex]?.run();
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl p-0">
        <DialogTitle className="sr-only">Command palette</DialogTitle>

        <input
          ref={inputRef}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Type a command or a node name…"
          aria-label="Command"
          className="w-full border-b border-border bg-transparent px-4 py-3.5 text-sm outline-none placeholder:text-muted-foreground/70"
        />

        <div className="max-h-[380px] overflow-y-auto p-1.5">
          {filtered.length === 0 && (
            <p className="px-3 py-6 text-center text-xs text-muted-foreground">
              Nothing matches “{query}”.
            </p>
          )}

          {filtered.map((command, index) => (
            <button
              key={command.id}
              type="button"
              onMouseEnter={() => setActiveIndex(index)}
              onClick={command.run}
              className={cn(
                'flex w-full items-center gap-3 rounded-md px-2.5 py-2 text-left transition-colors',
                index === activeIndex ? 'bg-secondary' : 'hover:bg-secondary/60',
              )}
            >
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-surface-sunken text-muted-foreground">
                {command.icon}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-xs font-medium">{command.label}</span>
                {command.hint && (
                  <span className="block truncate text-[11px] text-muted-foreground">
                    {command.hint}
                  </span>
                )}
              </span>
              <span className="shrink-0 text-[10px] uppercase tracking-wide text-muted-foreground/70">
                {command.group}
              </span>
            </button>
          ))}
        </div>

        <div className="flex items-center gap-3 border-t border-border px-4 py-2 text-[10px] text-muted-foreground">
          <span>↑↓ navigate</span>
          <span>↵ run</span>
          <span>esc close</span>
        </div>
      </DialogContent>
    </Dialog>
  );
}
