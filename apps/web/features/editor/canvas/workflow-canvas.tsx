'use client';

import '@xyflow/react/dist/style.css';

import { isNodeType } from '@repo/shared';
import {
  Background,
  BackgroundVariant,
  Controls,
  MiniMap,
  ReactFlow,
  useReactFlow,
  type Node,
} from '@xyflow/react';
import { MousePointerClick } from 'lucide-react';
import { useCallback, type DragEvent } from 'react';
import { GRID_SIZE, useWorkflowEditorStore } from '@/stores/workflow-editor-store';
import type { EditorEdge, EditorNode } from '@/types/editor';
import { NODE_DRAG_MIME, nodeTypes } from '../nodes/node-types';

/**
 * The canvas is a thin adapter: React Flow raises events, the Zustand store owns the
 * graph. No graph state is duplicated in component state.
 */
export function WorkflowCanvas() {
  const nodes = useWorkflowEditorStore((state) => state.nodes);
  const edges = useWorkflowEditorStore((state) => state.edges);
  const onNodesChange = useWorkflowEditorStore((state) => state.onNodesChange);
  const onEdgesChange = useWorkflowEditorStore((state) => state.onEdgesChange);
  const onConnect = useWorkflowEditorStore((state) => state.onConnect);
  const addNode = useWorkflowEditorStore((state) => state.addNode);
  const selectNode = useWorkflowEditorStore((state) => state.selectNode);
  const pushHistory = useWorkflowEditorStore((state) => state.pushHistory);
  const snapToGrid = useWorkflowEditorStore((state) => state.snapToGrid);

  const { screenToFlowPosition } = useReactFlow();

  const handleDragOver = useCallback((event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
  }, []);

  const handleDrop = useCallback(
    (event: DragEvent<HTMLDivElement>) => {
      event.preventDefault();
      const type = event.dataTransfer.getData(NODE_DRAG_MIME);
      if (!isNodeType(type)) return;

      // Drop where the pointer is, centred on the node card.
      const position = screenToFlowPosition({ x: event.clientX, y: event.clientY });
      addNode(type, { x: position.x - 132, y: position.y - 40 });
    },
    [addNode, screenToFlowPosition],
  );

  const handleNodeClick = useCallback(
    (_event: unknown, node: Node) => selectNode(node.id),
    [selectNode],
  );

  return (
    <div
      className="relative h-full w-full"
      onDragOver={handleDragOver}
      onDrop={handleDrop}
      data-testid="workflow-canvas"
    >
      <ReactFlow<EditorNode, EditorEdge>
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onConnect={onConnect}
        onNodeClick={handleNodeClick}
        onPaneClick={() => selectNode(null)}
        // A drag is one undoable action, so the snapshot is taken when it starts.
        onNodeDragStart={() => pushHistory()}
        deleteKeyCode={['Backspace', 'Delete']}
        multiSelectionKeyCode={['Meta', 'Control']}
        // Shift+drag draws a selection box; without this, shift-drag pans instead.
        selectionKeyCode="Shift"
        snapToGrid={snapToGrid}
        snapGrid={[GRID_SIZE, GRID_SIZE]}
        defaultEdgeOptions={{ animated: true, style: { strokeWidth: 2 } }}
        connectionRadius={28}
        minZoom={0.2}
        maxZoom={2}
        fitView
        fitViewOptions={{ padding: 0.3, maxZoom: 1 }}
        proOptions={{ hideAttribution: true }}
        className="bg-surface-sunken"
      >
        <Background
          variant={snapToGrid ? BackgroundVariant.Lines : BackgroundVariant.Dots}
          gap={snapToGrid ? GRID_SIZE : 18}
          size={snapToGrid ? 1 : 1.5}
          className={snapToGrid ? 'opacity-25' : 'opacity-60'}
        />
        <Controls
          showInteractive={false}
          className="!bottom-4 !left-4 overflow-hidden rounded-lg border border-border shadow-panel"
        />
        <MiniMap
          pannable
          zoomable
          className="!bottom-4 !right-4"
          maskColor="hsl(var(--surface-sunken) / 0.75)"
          nodeColor={() => 'hsl(var(--primary))'}
        />
      </ReactFlow>

      {nodes.length === 0 && <EmptyCanvasState />}
    </div>
  );
}

function EmptyCanvasState() {
  return (
    <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
      <div className="max-w-sm rounded-xl border border-dashed border-border bg-surface/80 px-8 py-7 text-center backdrop-blur-sm">
        <MousePointerClick className="mx-auto mb-3 h-6 w-6 text-muted-foreground" />
        <p className="text-sm font-medium">Start with a trigger</p>
        <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
          Drag <span className="font-medium text-foreground">Webhook Trigger</span> from the left
          panel onto the canvas, then connect actions to it.
        </p>
      </div>
    </div>
  );
}
