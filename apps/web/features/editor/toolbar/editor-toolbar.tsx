'use client';

import { useReactFlow } from '@xyflow/react';
import {
  AlertTriangle,
  ArrowLeft,
  Command,
  Copy,
  Download,
  FolderOpen,
  Grid3x3,
  Keyboard,
  Loader2,
  Maximize,
  Play,
  Redo2,
  Save,
  Trash2,
  Undo2,
  Upload,
  Wand2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import Link from 'next/link';
import { UserMenu } from '@/components/app/user-menu';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Separator } from '@/components/ui/separator';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { usePermissions } from '@/hooks/use-permissions';
import { cn } from '@/lib/utils';
import { useWorkflowEditorStore } from '@/stores/workflow-editor-store';

interface EditorToolbarProps {
  onSave: () => void;
  isSaving: boolean;
  onOpenRun: () => void;
  isRunning: boolean;
  onOpenLoad: () => void;
  canRun: boolean;
  liveConnected: boolean;
  issueCount: number;
  onOpenPalette: () => void;
  onOpenShortcuts: () => void;
  onExport: () => void;
  onImport: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
  isMutating: boolean;
}

export function EditorToolbar({
  onSave,
  isSaving,
  onOpenRun,
  isRunning,
  onOpenLoad,
  canRun,
  liveConnected,
  issueCount,
  onOpenPalette,
  onOpenShortcuts,
  onExport,
  onImport,
  onDuplicate,
  onDelete,
  isMutating,
}: EditorToolbarProps) {
  const workflowName = useWorkflowEditorStore((state) => state.workflowName);
  const setWorkflowName = useWorkflowEditorStore((state) => state.setWorkflowName);
  const dirty = useWorkflowEditorStore((state) => state.dirty);
  const undo = useWorkflowEditorStore((state) => state.undo);
  const redo = useWorkflowEditorStore((state) => state.redo);
  const hasPast = useWorkflowEditorStore((state) => state.past.length > 0);
  const hasFuture = useWorkflowEditorStore((state) => state.future.length > 0);
  const snapToGrid = useWorkflowEditorStore((state) => state.snapToGrid);
  const toggleSnapToGrid = useWorkflowEditorStore((state) => state.toggleSnapToGrid);
  const autoLayout = useWorkflowEditorStore((state) => state.autoLayout);

  const { can } = usePermissions();
  const canEdit = can('EDIT_WORKFLOW');
  const canDelete = can('DELETE_WORKFLOW');

  const { zoomIn, zoomOut, fitView } = useReactFlow();

  return (
    <header className="flex h-14 shrink-0 items-center gap-2 border-b border-border bg-surface px-3">
      <Button variant="ghost" size="icon-sm" asChild aria-label="Back to workflows">
        <Link href="/">
          <ArrowLeft />
        </Link>
      </Button>

      <Input
        value={workflowName}
        onChange={(event) => setWorkflowName(event.target.value)}
        disabled={!canEdit}
        aria-label="Workflow name"
        className="h-8 w-[200px] border-transparent bg-transparent text-sm font-semibold hover:border-input focus-visible:border-input disabled:opacity-100"
      />

      {canEdit ? (
        dirty ? (
          <Badge variant="warning">Unsaved</Badge>
        ) : (
          <Badge variant="outline">Saved</Badge>
        )
      ) : (
        <Badge variant="outline">Read only</Badge>
      )}

      {/* Inline validation summary: the same rules the server enforces on Run. */}
      {issueCount > 0 && (
        <Tooltip>
          <TooltipTrigger asChild>
            <Badge variant="warning" className="cursor-default">
              <AlertTriangle className="h-3 w-3" /> {issueCount}
            </Badge>
          </TooltipTrigger>
          <TooltipContent>
            {issueCount} {issueCount === 1 ? 'issue' : 'issues'} would block a run
          </TooltipContent>
        </Tooltip>
      )}

      <Tooltip>
        <TooltipTrigger asChild>
          <Badge variant={liveConnected ? 'success' : 'outline'} className="cursor-default">
            <span
              className={cn(
                'h-1.5 w-1.5 rounded-full',
                liveConnected ? 'animate-pulse bg-success' : 'bg-muted-foreground',
              )}
            />
            {liveConnected ? 'Live' : 'Offline'}
          </Badge>
        </TooltipTrigger>
        <TooltipContent>
          {liveConnected
            ? 'Streaming execution events from the API'
            : 'Not connected — node status will not update live'}
        </TooltipContent>
      </Tooltip>

      <div className="ml-auto flex items-center gap-1">
        <IconAction label="Command palette (⌘K)" onClick={onOpenPalette}>
          <Command />
        </IconAction>
        <IconAction label="Keyboard shortcuts (?)" onClick={onOpenShortcuts}>
          <Keyboard />
        </IconAction>

        <Separator orientation="vertical" className="mx-1 h-6" />

        {canEdit && (
          <>
            <IconAction label="Undo (⌘Z)" onClick={undo} disabled={!hasPast}>
              <Undo2 />
            </IconAction>
            <IconAction label="Redo (⌘⇧Z)" onClick={redo} disabled={!hasFuture}>
              <Redo2 />
            </IconAction>
            <IconAction label="Tidy up (auto-layout)" onClick={autoLayout}>
              <Wand2 />
            </IconAction>
            <IconAction
              label={snapToGrid ? 'Grid snapping: on' : 'Grid snapping: off'}
              onClick={toggleSnapToGrid}
              active={snapToGrid}
            >
              <Grid3x3 />
            </IconAction>

            <Separator orientation="vertical" className="mx-1 h-6" />
          </>
        )}

        <IconAction label="Zoom out" onClick={() => zoomOut({ duration: 200 })}>
          <ZoomOut />
        </IconAction>
        <IconAction label="Zoom in" onClick={() => zoomIn({ duration: 200 })}>
          <ZoomIn />
        </IconAction>
        <IconAction label="Fit view" onClick={() => void fitView({ padding: 0.25, duration: 300 })}>
          <Maximize />
        </IconAction>

        <Separator orientation="vertical" className="mx-1 h-6" />

        <IconAction label="Export as JSON" onClick={onExport}>
          <Download />
        </IconAction>
        {canEdit && (
          <>
            <IconAction label="Import from JSON" onClick={onImport}>
              <Upload />
            </IconAction>
            <IconAction label="Duplicate workflow" onClick={onDuplicate} disabled={isMutating}>
              <Copy />
            </IconAction>
          </>
        )}
        {canDelete && (
          <IconAction
            label="Delete workflow"
            onClick={onDelete}
            disabled={isMutating}
            destructive
          >
            <Trash2 />
          </IconAction>
        )}

        <Separator orientation="vertical" className="mx-1 h-6" />

        <Button variant="outline" size="sm" onClick={onOpenLoad}>
          <FolderOpen /> Load
        </Button>

        {canEdit && (
          <Button variant="secondary" size="sm" onClick={onSave} disabled={isSaving}>
            {isSaving ? <Loader2 className="animate-spin" /> : <Save />}
            {isSaving ? 'Saving…' : 'Save'}
          </Button>
        )}

        {can('RUN_WORKFLOW') && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button size="sm" onClick={onOpenRun} disabled={isRunning || !canRun}>
                {isRunning ? <Loader2 className="animate-spin" /> : <Play />}
                {isRunning ? 'Running…' : 'Run'}
              </Button>
            </TooltipTrigger>
            <TooltipContent>
              {canRun ? 'Run this workflow with runtime input' : 'Add a node first'}
            </TooltipContent>
          </Tooltip>
        )}

        <Separator orientation="vertical" className="mx-1 h-6" />
        <UserMenu compact />
      </div>
    </header>
  );
}

function IconAction({
  label,
  onClick,
  disabled,
  active,
  destructive,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  active?: boolean;
  destructive?: boolean;
  children: React.ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          onClick={onClick}
          disabled={disabled}
          aria-label={label}
          aria-pressed={active}
          className={cn(
            'text-muted-foreground',
            active && 'bg-secondary text-foreground',
            destructive && 'hover:bg-destructive/10 hover:text-destructive',
          )}
        >
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}
