'use client';

import {
  DEFAULT_PORT_ID,
  NODE_DEFINITIONS,
  computeLayers,
  getDefaultNodeConfig,
  type NodeRuntimeOptions,
  type NodeType,
  type WorkflowDto,
} from '@repo/shared';
import {
  addEdge,
  applyEdgeChanges,
  applyNodeChanges,
  type Connection,
  type EdgeChange,
  type NodeChange,
} from '@xyflow/react';
import { create } from 'zustand';
import { createId } from '@/lib/utils';
import {
  toEditorEdges,
  toEditorNodes,
  type EditorEdge,
  type EditorNode,
} from '@/types/editor';

/**
 * CLIENT (editor) STATE ONLY (§23).
 *
 * What lives here: the graph being edited, selection, dirty flag, undo/redo.
 * What does NOT live here: anything the server owns — the persisted workflow, the
 * workflow list, executions. Those belong to React Query (§24). The only bridge is
 * `hydrate()`, called once when a fetched workflow is loaded into the editor.
 */

interface Snapshot {
  nodes: EditorNode[];
  edges: EditorEdge[];
}

const HISTORY_LIMIT = 50;

/**
 * Config forms call `pushHistory()` on focus and then patch with
 * `recordHistory: false`, so a whole typing session collapses into one undo step
 * instead of one step per keystroke.
 */
export interface EditOptions {
  recordHistory?: boolean;
}

interface WorkflowEditorState {
  workflowId: string | null;
  workflowName: string;
  nodes: EditorNode[];
  edges: EditorEdge[];
  selectedNodeId: string | null;
  dirty: boolean;
  past: Snapshot[];
  future: Snapshot[];
  /** Copy/paste buffer. In-memory only: the OS clipboard cannot hold typed nodes. */
  clipboard: Snapshot | null;
  /** Grid snapping, remembered for the session. */
  snapToGrid: boolean;

  hydrate: (workflow: WorkflowDto) => void;
  reset: () => void;
  setWorkflowName: (name: string) => void;

  onNodesChange: (changes: NodeChange<EditorNode>[]) => void;
  onEdgesChange: (changes: EdgeChange<EditorEdge>[]) => void;
  onConnect: (connection: Connection) => void;

  addNode: (type: NodeType, position: { x: number; y: number }) => string;
  updateNodeLabel: (nodeId: string, label: string, options?: EditOptions) => void;
  updateNodeConfig: (nodeId: string, config: unknown, options?: EditOptions) => void;
  updateNodeRuntime: (
    nodeId: string,
    runtime: NodeRuntimeOptions,
    options?: EditOptions,
  ) => void;
  deleteNode: (nodeId: string) => void;
  selectNode: (nodeId: string | null) => void;

  /* --- Phase 4 canvas operations --- */
  copySelection: () => number;
  paste: () => number;
  duplicateSelection: () => number;
  deleteSelection: () => number;
  selectAll: () => void;
  toggleSnapToGrid: () => void;
  autoLayout: () => void;

  pushHistory: () => void;
  undo: () => void;
  redo: () => void;
  markSaved: () => void;
  canUndo: () => boolean;
  canRedo: () => boolean;
}

/** Offset applied to pasted/duplicated nodes so they do not land exactly on the original. */
const PASTE_OFFSET = 48;
/** Auto-layout spacing. */
const LAYOUT_COLUMN_WIDTH = 340;
const LAYOUT_ROW_HEIGHT = 170;
export const GRID_SIZE = 16;

export const useWorkflowEditorStore = create<WorkflowEditorState>((set, get) => ({
  workflowId: null,
  workflowName: 'Untitled workflow',
  nodes: [],
  edges: [],
  selectedNodeId: null,
  dirty: false,
  past: [],
  future: [],
  clipboard: null,
  snapToGrid: false,

  hydrate: (workflow) =>
    set({
      workflowId: workflow.id,
      workflowName: workflow.name,
      nodes: toEditorNodes(workflow.nodes),
      edges: toEditorEdges(workflow.edges),
      selectedNodeId: null,
      dirty: false,
      past: [],
      future: [],
    }),

  reset: () =>
    set({
      workflowId: null,
      workflowName: 'Untitled workflow',
      nodes: [],
      edges: [],
      selectedNodeId: null,
      dirty: false,
      past: [],
      future: [],
    }),

  setWorkflowName: (name) => set({ workflowName: name, dirty: true }),

  onNodesChange: (changes) => {
    const state = get();
    const nodes = applyNodeChanges(changes, state.nodes);

    // Selection is a React Flow concern; mirror it so the config panel can react.
    let selectedNodeId = state.selectedNodeId;
    for (const change of changes) {
      if (change.type === 'select') {
        selectedNodeId = change.selected ? change.id : null;
      }
      if (change.type === 'remove' && change.id === selectedNodeId) {
        selectedNodeId = null;
      }
    }

    // 'select' and 'dimensions' are view-only and must not mark the workflow dirty.
    const structural = changes.some(
      (change) => change.type !== 'select' && change.type !== 'dimensions',
    );

    set({ nodes, selectedNodeId, dirty: state.dirty || structural });
  },

  onEdgesChange: (changes) => {
    const state = get();
    const structural = changes.some((change) => change.type !== 'select');
    set({
      edges: applyEdgeChanges(changes, state.edges),
      dirty: state.dirty || structural,
    });
  },

  onConnect: (connection) => {
    if (!connection.source || !connection.target) return;
    get().pushHistory();

    set((state) => ({
      edges: addEdge(
        {
          ...connection,
          id: createId('edge'),
          sourceHandle: connection.sourceHandle ?? DEFAULT_PORT_ID,
          targetHandle: connection.targetHandle ?? DEFAULT_PORT_ID,
        },
        state.edges,
      ),
      dirty: true,
    }));
  },

  addNode: (type, position) => {
    get().pushHistory();

    const id = createId(type);
    const label = nextAvailableLabel(NODE_DEFINITIONS[type].label, get().nodes);

    const node: EditorNode = {
      id,
      type,
      position,
      data: { label, config: getDefaultNodeConfig(type) },
      selected: true,
    };

    set((state) => ({
      nodes: [...state.nodes.map((existing) => ({ ...existing, selected: false })), node],
      selectedNodeId: id,
      dirty: true,
    }));

    return id;
  },

  updateNodeLabel: (nodeId, label, options) => {
    if (options?.recordHistory !== false) get().pushHistory();
    set((state) => ({
      nodes: state.nodes.map((node) =>
        node.id === nodeId ? { ...node, data: { ...node.data, label } } : node,
      ),
      dirty: true,
    }));
  },

  updateNodeConfig: (nodeId, config, options) => {
    if (options?.recordHistory !== false) get().pushHistory();
    set((state) => ({
      nodes: state.nodes.map((node) =>
        node.id === nodeId ? { ...node, data: { ...node.data, config } } : node,
      ),
      dirty: true,
    }));
  },

  updateNodeRuntime: (nodeId, runtime, options) => {
    if (options?.recordHistory !== false) get().pushHistory();
    set((state) => ({
      nodes: state.nodes.map((node) =>
        node.id === nodeId ? { ...node, data: { ...node.data, runtime } } : node,
      ),
      dirty: true,
    }));
  },

  deleteNode: (nodeId) => {
    get().pushHistory();
    set((state) => ({
      nodes: state.nodes.filter((node) => node.id !== nodeId),
      edges: state.edges.filter((edge) => edge.source !== nodeId && edge.target !== nodeId),
      selectedNodeId: state.selectedNodeId === nodeId ? null : state.selectedNodeId,
      dirty: true,
    }));
  },

  selectNode: (nodeId) =>
    set((state) => ({
      selectedNodeId: nodeId,
      nodes: state.nodes.map((node) => ({ ...node, selected: node.id === nodeId })),
    })),

  /**
   * Copies the current selection (or the single selected node) into the buffer.
   * Only edges *between* copied nodes come along — a dangling edge would be invalid.
   */
  copySelection: () => {
    const state = get();
    const selected = state.nodes.filter((node) => node.selected);
    if (selected.length === 0) return 0;

    const ids = new Set(selected.map((node) => node.id));
    set({
      clipboard: {
        nodes: selected.map((node) => ({ ...node, selected: false })),
        edges: state.edges.filter((edge) => ids.has(edge.source) && ids.has(edge.target)),
      },
    });

    return selected.length;
  },

  paste: () => {
    const state = get();
    const clipboard = state.clipboard;
    if (!clipboard || clipboard.nodes.length === 0) return 0;

    get().pushHistory();
    const { nodes, edges } = cloneGraph(clipboard, state.nodes, PASTE_OFFSET);

    set((current) => ({
      nodes: [...current.nodes.map((node) => ({ ...node, selected: false })), ...nodes],
      edges: [...current.edges, ...edges],
      selectedNodeId: nodes.length === 1 ? (nodes[0]?.id ?? null) : null,
      dirty: true,
    }));

    return nodes.length;
  },

  duplicateSelection: () => {
    const state = get();
    const selected = state.nodes.filter((node) => node.selected);
    if (selected.length === 0) return 0;

    get().pushHistory();
    const ids = new Set(selected.map((node) => node.id));
    const source: Snapshot = {
      nodes: selected,
      edges: state.edges.filter((edge) => ids.has(edge.source) && ids.has(edge.target)),
    };

    const { nodes, edges } = cloneGraph(source, state.nodes, PASTE_OFFSET);

    set((current) => ({
      nodes: [...current.nodes.map((node) => ({ ...node, selected: false })), ...nodes],
      edges: [...current.edges, ...edges],
      selectedNodeId: nodes.length === 1 ? (nodes[0]?.id ?? null) : null,
      dirty: true,
    }));

    return nodes.length;
  },

  deleteSelection: () => {
    const state = get();
    const selectedIds = new Set(
      state.nodes.filter((node) => node.selected).map((node) => node.id),
    );
    const selectedEdges = state.edges.filter((edge) => edge.selected).map((edge) => edge.id);

    if (selectedIds.size === 0 && selectedEdges.length === 0) return 0;

    get().pushHistory();
    set({
      nodes: state.nodes.filter((node) => !selectedIds.has(node.id)),
      edges: state.edges.filter(
        (edge) =>
          !selectedEdges.includes(edge.id) &&
          !selectedIds.has(edge.source) &&
          !selectedIds.has(edge.target),
      ),
      selectedNodeId:
        state.selectedNodeId && selectedIds.has(state.selectedNodeId)
          ? null
          : state.selectedNodeId,
      dirty: true,
    });

    return selectedIds.size + selectedEdges.length;
  },

  selectAll: () =>
    set((state) => ({
      nodes: state.nodes.map((node) => ({ ...node, selected: true })),
      selectedNodeId: null,
    })),

  toggleSnapToGrid: () => set((state) => ({ snapToGrid: !state.snapToGrid })),

  /**
   * Layered auto-layout.
   *
   * Columns come from the shared `computeLayers` (longest path from a trigger), which is
   * the same traversal the engine uses to order execution — so the tidied graph reads
   * left-to-right in the order it will actually run. Rows are assigned per column in the
   * nodes' existing vertical order, which keeps a hand-arranged branch recognisable
   * instead of shuffling it.
   */
  autoLayout: () => {
    const state = get();
    if (state.nodes.length === 0) return;

    get().pushHistory();

    const layers = computeLayers(
      state.nodes.map((node) => node.id),
      state.edges.map((edge) => ({ source: edge.source, target: edge.target })),
    );

    // A cyclic graph has no layering; leave positions alone rather than scrambling them.
    if (layers.size === 0) return;

    const byColumn = new Map<number, EditorNode[]>();
    for (const node of [...state.nodes].sort((a, b) => a.position.y - b.position.y)) {
      const column = layers.get(node.id) ?? 0;
      const existing = byColumn.get(column);
      if (existing) existing.push(node);
      else byColumn.set(column, [node]);
    }

    const positions = new Map<string, { x: number; y: number }>();
    for (const [column, columnNodes] of byColumn) {
      const height = (columnNodes.length - 1) * LAYOUT_ROW_HEIGHT;
      columnNodes.forEach((node, index) => {
        positions.set(node.id, {
          x: 80 + column * LAYOUT_COLUMN_WIDTH,
          y: 240 - height / 2 + index * LAYOUT_ROW_HEIGHT,
        });
      });
    }

    set({
      nodes: state.nodes.map((node) => ({
        ...node,
        position: positions.get(node.id) ?? node.position,
      })),
      dirty: true,
    });
  },

  /**
   * Snapshot history. Callers push BEFORE mutating, so one user action (a drag, a typing
   * session, a paste) collapses into a single undo step.
   */
  pushHistory: () =>
    set((state) => ({
      past: [...state.past, { nodes: state.nodes, edges: state.edges }].slice(-HISTORY_LIMIT),
      future: [],
    })),

  undo: () =>
    set((state) => {
      const previous = state.past.at(-1);
      if (!previous) return state;
      return {
        past: state.past.slice(0, -1),
        future: [{ nodes: state.nodes, edges: state.edges }, ...state.future].slice(
          0,
          HISTORY_LIMIT,
        ),
        nodes: previous.nodes,
        edges: previous.edges,
        dirty: true,
      };
    }),

  redo: () =>
    set((state) => {
      const next = state.future[0];
      if (!next) return state;
      return {
        past: [...state.past, { nodes: state.nodes, edges: state.edges }].slice(-HISTORY_LIMIT),
        future: state.future.slice(1),
        nodes: next.nodes,
        edges: next.edges,
        dirty: true,
      };
    }),

  markSaved: () => set({ dirty: false }),
  canUndo: () => get().past.length > 0,
  canRedo: () => get().future.length > 0,
}));

/**
 * Re-ids a copied subgraph and offsets it.
 *
 * New ids are essential: node ids must be unique, and edges have to be rewired to the
 * copies rather than left pointing at the originals. Labels are made unique too, because
 * expressions reference nodes *by name* — a duplicate name would make a pasted node's
 * expressions ambiguous and the graph invalid.
 */
function cloneGraph(
  source: Snapshot,
  existingNodes: EditorNode[],
  offset: number,
): Snapshot {
  const idMap = new Map<string, string>();
  const takenLabels = new Set(existingNodes.map((node) => node.data.label));

  const nodes = source.nodes.map((node) => {
    const id = createId(node.type ?? 'node');
    idMap.set(node.id, id);

    const label = uniqueLabel(node.data.label, takenLabels);
    takenLabels.add(label);

    return {
      ...node,
      id,
      selected: true,
      position: { x: node.position.x + offset, y: node.position.y + offset },
      data: { ...node.data, label },
    };
  });

  const edges = source.edges.flatMap((edge) => {
    const source_ = idMap.get(edge.source);
    const target = idMap.get(edge.target);
    if (!source_ || !target) return [];
    return [{ ...edge, id: createId('edge'), source: source_, target, selected: false }];
  });

  return { nodes, edges };
}

function uniqueLabel(base: string, taken: Set<string>): string {
  if (!taken.has(base)) return base;

  // "Set Data (copy)", then "(copy 2)" — readable, and stable across repeated pastes.
  const candidate = `${base} (copy)`;
  if (!taken.has(candidate)) return candidate;

  let counter = 2;
  while (taken.has(`${base} (copy ${counter})`)) counter += 1;
  return `${base} (copy ${counter})`;
}

/**
 * Node names must be unique: expressions address nodes by name and the API rejects
 * duplicates. Dropping a second "HTTP Request" therefore yields "HTTP Request 2".
 */
function nextAvailableLabel(base: string, nodes: EditorNode[]): string {
  const taken = new Set(nodes.map((node) => node.data.label));
  if (!taken.has(base)) return base;

  let counter = 2;
  while (taken.has(`${base} ${counter}`)) counter += 1;
  return `${base} ${counter}`;
}

/** Selector helper: the currently selected node, or null. */
export function selectSelectedNode(state: WorkflowEditorState): EditorNode | null {
  if (!state.selectedNodeId) return null;
  return state.nodes.find((node) => node.id === state.selectedNodeId) ?? null;
}
