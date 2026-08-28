'use client';

import { NODE_DEFINITIONS, type NodeType } from '@repo/shared';
import { Braces, History, PanelRightClose, Settings2, Trash2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Separator } from '@/components/ui/separator';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { getNodeIcon } from '@/lib/node-icons';
import { selectNodeRecord, useExecutionUiStore } from '@/stores/execution-ui-store';
import { useWorkflowEditorStore } from '@/stores/workflow-editor-store';
import type { EditorNode } from '@/types/editor';
import { ExecutionList } from '../execution/execution-list';
import { ExecutionSummary } from '../execution/execution-summary';
import { NodeResultView } from '../execution/node-result-view';
import { DataMappingPanel } from './data-mapping-panel';
import { Field } from './field';
import { NODE_CONFIG_FORMS } from './forms/registry';
import { NodeRuntimeForm } from './node-runtime-form';

/**
 * Right-hand panel. Two modes:
 *  - a node is selected -> its name, type-specific config, runtime policy, and the
 *    result of that node in the currently-viewed execution;
 *  - nothing selected   -> the current run, or the workflow's execution history.
 */
export function ConfigPanel({ workflowId }: { workflowId: string }) {
  const selectedNodeId = useWorkflowEditorStore((state) => state.selectedNodeId);
  const nodes = useWorkflowEditorStore((state) => state.nodes);
  const selectNode = useWorkflowEditorStore((state) => state.selectNode);
  const execution = useExecutionUiStore((state) => state.execution);
  const isRunning = useExecutionUiStore((state) => state.isRunning);

  const selectedNode = nodes.find((node) => node.id === selectedNodeId) ?? null;

  if (selectedNode) {
    return (
      <aside className="flex h-full w-[400px] shrink-0 flex-col border-l border-border bg-surface">
        <NodeConfiguration node={selectedNode} />
      </aside>
    );
  }

  return (
    <aside className="flex h-full w-[400px] shrink-0 flex-col border-l border-border bg-surface">
      <div className="flex items-start gap-3 border-b border-border p-4">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-secondary">
          <Settings2 className="h-4 w-4 text-muted-foreground" />
        </span>
        <div className="min-w-0">
          <p className="text-sm font-semibold">Executions</p>
          <p className="truncate text-[11px] text-muted-foreground">
            Live status and past runs
          </p>
        </div>
      </div>

      <Tabs defaultValue="current" className="flex min-h-0 flex-1 flex-col">
        <div className="px-4 pt-3">
          <TabsList className="w-full">
            <TabsTrigger value="current" className="flex-1">
              Current run
            </TabsTrigger>
            <TabsTrigger value="history" className="flex-1">
              <History className="h-3 w-3" /> History
            </TabsTrigger>
          </TabsList>
        </div>

        <ScrollArea className="min-h-0 flex-1">
          <TabsContent value="current" className="m-0 p-4">
            <ExecutionSummary
              execution={execution}
              isRunning={isRunning}
              nodes={nodes}
              onSelectNode={selectNode}
            />
          </TabsContent>

          <TabsContent value="history" className="m-0 p-4">
            <ExecutionList workflowId={workflowId} />
          </TabsContent>
        </ScrollArea>
      </Tabs>
    </aside>
  );
}

function NodeConfiguration({ node }: { node: EditorNode }) {
  const updateNodeLabel = useWorkflowEditorStore((state) => state.updateNodeLabel);
  const deleteNode = useWorkflowEditorStore((state) => state.deleteNode);
  const selectNode = useWorkflowEditorStore((state) => state.selectNode);
  const pushHistory = useWorkflowEditorStore((state) => state.pushHistory);
  const nodes = useWorkflowEditorStore((state) => state.nodes);
  const record = useExecutionUiStore((state) => selectNodeRecord(state, node.id));

  const definition = NODE_DEFINITIONS[node.type as NodeType];
  const Form = definition ? NODE_CONFIG_FORMS[definition.type] : null;
  const Icon = getNodeIcon(definition?.icon ?? '');

  const trimmed = node.data.label.trim();
  const nameError =
    trimmed.length === 0
      ? 'Node name is required'
      : nodes.some((other) => other.id !== node.id && other.data.label.trim() === trimmed)
        ? 'Another node already uses this name'
        : undefined;

  return (
    <>
      <div className="flex items-start gap-3 border-b border-border p-4">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-secondary text-muted-foreground">
          <Icon className="h-4 w-4" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold">{definition?.label ?? node.type}</p>
          <p className="truncate text-[11px] text-muted-foreground">
            {definition?.description ?? 'Unknown node type'}
          </p>
        </div>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Close panel"
          onClick={() => selectNode(null)}
          className="text-muted-foreground"
        >
          <PanelRightClose />
        </Button>
      </div>

      <Tabs defaultValue="config" className="flex min-h-0 flex-1 flex-col">
        <div className="px-4 pt-3">
          <TabsList className="w-full">
            <TabsTrigger value="config" className="flex-1">
              Config
            </TabsTrigger>
            <TabsTrigger value="data" className="flex-1" title="Upstream data & preview">
              <Braces className="h-3 w-3" /> Data
            </TabsTrigger>
            <TabsTrigger value="runtime" className="flex-1">
              Runtime
            </TabsTrigger>
            <TabsTrigger value="result" className="flex-1">
              Result
              {record && (
                <Badge
                  variant={record.status === 'ERROR' ? 'destructive' : 'success'}
                  className="ml-1 px-1.5 py-0 text-[9px]"
                >
                  {record.status === 'ERROR' ? '!' : '✓'}
                </Badge>
              )}
            </TabsTrigger>
          </TabsList>
        </div>

        <ScrollArea className="min-h-0 flex-1">
          <TabsContent value="config" className="m-0 p-4">
            <div className="space-y-5">
              <Field
                label="Node name"
                htmlFor="node-name"
                error={nameError}
                hint="Expressions reference this node by name, so it must be unique."
              >
                <Input
                  id="node-name"
                  value={node.data.label}
                  onFocus={pushHistory}
                  onChange={(event) =>
                    updateNodeLabel(node.id, event.target.value, { recordHistory: false })
                  }
                  invalid={Boolean(nameError)}
                />
              </Field>

              <Separator />

              {Form ? (
                <Form node={node} />
              ) : (
                <p className="text-xs text-destructive">
                  No configuration form is registered for “{String(node.type)}”.
                </p>
              )}
            </div>
          </TabsContent>

          {/*
            The Data tab stays mounted so the expression target registered by a field in
            the Config tab survives the switch — otherwise clicking over here would clear
            the very field the user wants to insert into.
          */}
          <TabsContent
            value="data"
            className="m-0 p-4 data-[state=inactive]:hidden"
            forceMount
          >
            <DataMappingPanel node={node} />
          </TabsContent>

          <TabsContent value="runtime" className="m-0 p-4">
            <NodeRuntimeForm node={node} />
          </TabsContent>

          <TabsContent value="result" className="m-0 p-4">
            <NodeResultView record={record} nodeLabel={node.data.label} />
          </TabsContent>
        </ScrollArea>
      </Tabs>

      <div className="border-t border-border p-3">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => deleteNode(node.id)}
          className="w-full text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
        >
          <Trash2 /> Delete node
        </Button>
      </div>
    </>
  );
}
