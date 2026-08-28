import type {
  NodeRuntimeOptions,
  NodeType,
  WorkflowEdge,
  WorkflowNode,
} from '@repo/shared';
import type { Edge, Node } from '@xyflow/react';

/**
 * React Flow requires node data to be an index-signature object. This is the only
 * place the editor's node shape is adapted to it — the persisted contract stays
 * WorkflowNode from @repo/shared.
 */
export interface EditorNodeData extends Record<string, unknown> {
  label: string;
  config: unknown;
  /** Per-node execution policy (timeout / retries). Undefined = engine defaults. */
  runtime?: NodeRuntimeOptions;
}

export type EditorNode = Node<EditorNodeData, NodeType>;
export type EditorEdge = Edge;

export function toEditorNodes(nodes: WorkflowNode[]): EditorNode[] {
  return nodes.map((node) => ({
    id: node.id,
    type: node.type,
    position: node.position,
    data: {
      label: node.data.label,
      config: node.data.config,
      ...(node.data.runtime ? { runtime: node.data.runtime } : {}),
    },
  }));
}

export function toEditorEdges(edges: WorkflowEdge[]): EditorEdge[] {
  return edges.map((edge) => ({
    id: edge.id,
    source: edge.source,
    target: edge.target,
    sourceHandle: edge.sourceHandle ?? null,
    targetHandle: edge.targetHandle ?? null,
  }));
}

export function toWorkflowNodes(nodes: EditorNode[]): WorkflowNode[] {
  return nodes.map((node) => ({
    id: node.id,
    // A node without a type never reaches the store: addNode always sets it.
    type: (node.type ?? 'setData') as NodeType,
    position: { x: Math.round(node.position.x), y: Math.round(node.position.y) },
    data: {
      label: node.data.label,
      config: node.data.config,
      ...(node.data.runtime ? { runtime: node.data.runtime } : {}),
    },
  }));
}

export function toWorkflowEdges(edges: EditorEdge[]): WorkflowEdge[] {
  return edges.map((edge) => ({
    id: edge.id,
    source: edge.source,
    target: edge.target,
    sourceHandle: edge.sourceHandle ?? null,
    targetHandle: edge.targetHandle ?? null,
  }));
}
