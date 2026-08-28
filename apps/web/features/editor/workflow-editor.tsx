'use client';

import { WORKFLOW_EXPORT_VERSION, workflowExportSchema, type NodeDefinition } from '@repo/shared';
import { ReactFlowProvider } from '@xyflow/react';
import { AlertCircle, Loader2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { TooltipProvider } from '@/components/ui/tooltip';
import { useExecutionEvents } from '@/hooks/use-execution-events';
import { useGraphValidation } from '@/hooks/use-graph-validation';
import { usePermissions } from '@/hooks/use-permissions';
import {
  useRunWorkflowMutation,
  useUpdateWorkflowMutation,
  useWorkflowQuery,
} from '@/hooks/use-workflow-queries';
import { ApiError, api } from '@/lib/api-client';
import { useExecutionUiStore } from '@/stores/execution-ui-store';
import { useWorkflowEditorStore } from '@/stores/workflow-editor-store';
import { toWorkflowEdges, toWorkflowNodes } from '@/types/editor';
import { WorkflowCanvas } from './canvas/workflow-canvas';
import { CommandPalette } from './command-palette';
import { ConfigPanel } from './config/config-panel';
import { ShortcutsDialog } from './shortcuts-dialog';
import { NodePalette } from './sidebar/node-palette';
import { EditorToolbar } from './toolbar/editor-toolbar';
import { LoadWorkflowDialog } from './toolbar/load-workflow-dialog';
import { RunDialog } from './toolbar/run-dialog';
import { ValidationIssuesBanner } from './validation-issues-banner';

interface WorkflowEditorProps {
  workflowId: string;
}

/**
 * Composition root of the editor.
 *
 * It is the only place where server state (React Query) and editor state (Zustand) meet:
 * the fetched workflow is hydrated into the store once, and saving reads the store back
 * out. Child components talk to exactly one of the two.
 *
 * It also owns the keyboard layer, because shortcuts are cross-cutting: they must work
 * whether focus is on the canvas, the sidebar or a panel — but never while the user is
 * typing in a field.
 */
export function WorkflowEditor({ workflowId }: WorkflowEditorProps) {
  return (
    <ReactFlowProvider>
      <TooltipProvider delayDuration={300}>
        <EditorShell workflowId={workflowId} />
      </TooltipProvider>
    </ReactFlowProvider>
  );
}

function EditorShell({ workflowId }: WorkflowEditorProps) {
  const router = useRouter();
  const query = useWorkflowQuery(workflowId);
  const saveMutation = useUpdateWorkflowMutation(workflowId);
  const runMutation = useRunWorkflowMutation(workflowId);
  const { can } = usePermissions();
  const canEdit = can('EDIT_WORKFLOW');

  const hydrate = useWorkflowEditorStore((state) => state.hydrate);
  const markSaved = useWorkflowEditorStore((state) => state.markSaved);
  const addNode = useWorkflowEditorStore((state) => state.addNode);
  const undo = useWorkflowEditorStore((state) => state.undo);
  const redo = useWorkflowEditorStore((state) => state.redo);
  const copySelection = useWorkflowEditorStore((state) => state.copySelection);
  const paste = useWorkflowEditorStore((state) => state.paste);
  const duplicateSelection = useWorkflowEditorStore((state) => state.duplicateSelection);
  const selectAll = useWorkflowEditorStore((state) => state.selectAll);
  const dirty = useWorkflowEditorStore((state) => state.dirty);
  const loadedId = useWorkflowEditorStore((state) => state.workflowId);
  const nodeCount = useWorkflowEditorStore((state) => state.nodes.length);

  const setExecution = useExecutionUiStore((state) => state.setExecution);
  const setRunning = useExecutionUiStore((state) => state.setRunning);
  const clearExecution = useExecutionUiStore((state) => state.clear);
  const executionInFlight = useExecutionUiStore((state) => state.isRunning);

  const { connected: liveConnected } = useExecutionEvents(workflowId);
  const validation = useGraphValidation();

  const [runDialogOpen, setRunDialogOpen] = useState(false);
  const [loadDialogOpen, setLoadDialogOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [dismissedIssues, setDismissedIssues] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [isMutating, setIsMutating] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);

  // Hydrate once per workflow id: React Query owns the fetched copy, the store owns the
  // working copy, and a refetch must never overwrite in-progress edits.
  useEffect(() => {
    if (query.data && query.data.id !== loadedId) {
      hydrate(query.data);
      clearExecution();
    }
  }, [clearExecution, hydrate, loadedId, query.data]);

  const handleSave = useCallback(() => {
    if (!canEdit) return;

    const state = useWorkflowEditorStore.getState();
    saveMutation.mutate(
      {
        name:
          state.workflowName.trim().length > 0 ? state.workflowName.trim() : 'Untitled workflow',
        nodes: toWorkflowNodes(state.nodes),
        edges: toWorkflowEdges(state.edges),
      },
      { onSuccess: () => markSaved() },
    );
  }, [canEdit, markSaved, saveMutation]);

  const handleRun = useCallback(
    (input: Record<string, unknown>) => {
      setDismissedIssues(false);
      runMutation.mutate(input, {
        onSuccess: (execution) => {
          setExecution(execution);
          setRunDialogOpen(false);
        },
        onError: () => setRunning(false),
      });
    },
    [runMutation, setExecution, setRunning],
  );

  const handleAddFromPalette = useCallback(
    (definition: NodeDefinition) => {
      addNode(definition.type, { x: 120 + nodeCount * 40, y: 120 + nodeCount * 30 });
    },
    [addNode, nodeCount],
  );

  /** Downloads the workflow as a file. Credential references are stripped server-side. */
  const handleExport = useCallback(() => {
    setActionError(null);
    void api
      .exportWorkflow(workflowId)
      .then((document) => {
        const blob = new Blob([JSON.stringify(document, null, 2)], {
          type: 'application/json',
        });
        const url = URL.createObjectURL(blob);
        const link = window.document.createElement('a');
        link.href = url;
        link.download = `${slugify(document.name)}.flowforge.json`;
        link.click();
        URL.revokeObjectURL(url);
      })
      .catch((error: ApiError) => setActionError(error.message));
  }, [workflowId]);

  const handleImportFile = useCallback(
    async (file: File): Promise<void> => {
      setActionError(null);
      setIsMutating(true);

      try {
        const parsed = workflowExportSchema.safeParse(JSON.parse(await file.text()) as unknown);
        if (!parsed.success) {
          setActionError(
            `That file is not a FlowForge export (expected version ${WORKFLOW_EXPORT_VERSION}).`,
          );
          return;
        }

        const created = await api.importWorkflow(parsed.data);
        router.push(`/workflows/${created.id}`);
      } catch (error) {
        setActionError(
          error instanceof ApiError ? error.message : 'That file could not be read as JSON.',
        );
      } finally {
        setIsMutating(false);
      }
    },
    [router],
  );

  const handleDuplicate = useCallback(() => {
    setActionError(null);
    setIsMutating(true);
    void api
      .duplicateWorkflow(workflowId)
      .then((created) => router.push(`/workflows/${created.id}`))
      .catch((error: ApiError) => setActionError(error.message))
      .finally(() => setIsMutating(false));
  }, [router, workflowId]);

  const handleDelete = useCallback(() => {
    if (!window.confirm('Delete this workflow and its execution history? This cannot be undone.')) {
      return;
    }

    setActionError(null);
    setIsMutating(true);
    void api
      .deleteWorkflow(workflowId)
      .then(() => router.push('/'))
      .catch((error: ApiError) => setActionError(error.message))
      .finally(() => setIsMutating(false));
  }, [router, workflowId]);

  /**
   * Keyboard layer.
   *
   * Shortcuts are ignored while the user is typing — otherwise ⌘A inside a text field
   * would select every node instead of the text, and Backspace would delete nodes while
   * someone edits a URL.
   */
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (isTypingTarget(event.target)) return;

      const modifier = event.metaKey || event.ctrlKey;
      const key = event.key.toLowerCase();

      if (!modifier && event.key === '?') {
        event.preventDefault();
        setShortcutsOpen(true);
        return;
      }

      if (!modifier) return;

      if (key === 'k') {
        event.preventDefault();
        setPaletteOpen((open) => !open);
        return;
      }
      if (key === 's') {
        event.preventDefault();
        handleSave();
        return;
      }
      if (key === 'z') {
        event.preventDefault();
        if (event.shiftKey) redo();
        else undo();
        return;
      }
      if (!canEdit) return;

      if (key === 'c') {
        event.preventDefault();
        copySelection();
        return;
      }
      if (key === 'v') {
        event.preventDefault();
        paste();
        return;
      }
      if (key === 'd') {
        event.preventDefault();
        duplicateSelection();
        return;
      }
      if (key === 'a') {
        event.preventDefault();
        selectAll();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    canEdit,
    copySelection,
    duplicateSelection,
    handleSave,
    paste,
    redo,
    selectAll,
    undo,
  ]);

  if (query.isPending) {
    return (
      <div className="flex h-full items-center justify-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" /> Loading workflow…
      </div>
    );
  }

  if (query.isError) {
    return (
      <div className="flex h-full items-center justify-center p-8">
        <div className="max-w-md rounded-xl border border-destructive/40 bg-destructive/10 p-6 text-center">
          <AlertCircle className="mx-auto mb-3 h-6 w-6 text-destructive" />
          <p className="text-sm font-semibold">Could not load this workflow</p>
          <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
            {query.error.message}
          </p>
          <div className="mt-4 flex justify-center gap-2">
            <Button variant="outline" size="sm" onClick={() => void query.refetch()}>
              Try again
            </Button>
            <Button variant="ghost" size="sm" onClick={() => router.push('/')}>
              Back to workflows
            </Button>
          </div>
        </div>
      </div>
    );
  }

  const runError = runMutation.error;
  const serverIssues =
    runError instanceof ApiError && runError.issues.length > 0 ? runError.issues : [];
  const showIssues = !dismissedIssues && serverIssues.length > 0;
  const genericRunError =
    runError instanceof ApiError && serverIssues.length === 0 ? runError.message : null;

  return (
    <div className="flex h-full flex-col">
      <EditorToolbar
        onSave={handleSave}
        isSaving={saveMutation.isPending}
        onOpenRun={() => setRunDialogOpen(true)}
        isRunning={runMutation.isPending || executionInFlight}
        onOpenLoad={() => setLoadDialogOpen(true)}
        canRun={nodeCount > 0}
        liveConnected={liveConnected}
        issueCount={validation.issues.length}
        onOpenPalette={() => setPaletteOpen(true)}
        onOpenShortcuts={() => setShortcutsOpen(true)}
        onExport={handleExport}
        onImport={() => fileInputRef.current?.click()}
        onDuplicate={handleDuplicate}
        onDelete={handleDelete}
        isMutating={isMutating}
      />

      <div className="flex min-h-0 flex-1">
        <NodePalette onAddNode={handleAddFromPalette} />

        <main className="relative min-w-0 flex-1">
          <WorkflowCanvas />

          {showIssues && (
            <ValidationIssuesBanner
              title="This workflow cannot run yet"
              issues={serverIssues}
              onDismiss={() => setDismissedIssues(true)}
            />
          )}

          {genericRunError && !showIssues && (
            <Notice tone="error" title="Run failed" message={genericRunError} />
          )}

          {actionError && <Notice tone="error" title="Action failed" message={actionError} />}

          {saveMutation.isError && (
            <div className="pointer-events-auto absolute bottom-4 left-1/2 z-20 -translate-x-1/2 rounded-lg border border-destructive/40 bg-popover/95 px-3.5 py-2 text-xs shadow-panel backdrop-blur">
              <span className="font-medium text-destructive">Save failed: </span>
              <span className="text-muted-foreground">{saveMutation.error.message}</span>
            </div>
          )}
        </main>

        <ConfigPanel workflowId={workflowId} />
      </div>

      <RunDialog
        open={runDialogOpen}
        onOpenChange={setRunDialogOpen}
        onRun={handleRun}
        isRunning={runMutation.isPending}
      />

      <LoadWorkflowDialog
        open={loadDialogOpen}
        onOpenChange={setLoadDialogOpen}
        currentWorkflowId={workflowId}
        hasUnsavedChanges={dirty}
      />

      <CommandPalette
        open={paletteOpen}
        onOpenChange={setPaletteOpen}
        onSave={handleSave}
        onRun={() => setRunDialogOpen(true)}
        canRun={nodeCount > 0}
        canEdit={canEdit}
      />

      <ShortcutsDialog open={shortcutsOpen} onOpenChange={setShortcutsOpen} />

      {/* Hidden picker: a styled button triggers it, so the browser's default file input
          never appears in the toolbar. */}
      <input
        ref={fileInputRef}
        type="file"
        accept="application/json,.json"
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file) void handleImportFile(file);
        }}
      />
    </div>
  );
}

function Notice({
  tone,
  title,
  message,
}: {
  tone: 'error';
  title: string;
  message: string;
}) {
  return (
    <div
      className={`pointer-events-auto absolute left-1/2 top-4 z-20 w-[min(520px,calc(100%-2rem))] -translate-x-1/2 rounded-xl border p-3.5 text-xs shadow-panel backdrop-blur ${
        tone === 'error' ? 'border-destructive/40 bg-popover/95' : 'border-border bg-popover/95'
      }`}
    >
      <p className="font-semibold text-destructive">{title}</p>
      <p className="mt-1 leading-relaxed text-muted-foreground">{message}</p>
    </div>
  );
}

/** True when focus is in a text field, where shortcuts must not hijack the keystroke. */
function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;

  const tag = target.tagName;
  return (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    target.isContentEditable ||
    target.getAttribute('role') === 'textbox'
  );
}

function slugify(value: string): string {
  return (
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'workflow'
  );
}
