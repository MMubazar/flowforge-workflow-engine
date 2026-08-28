import { NODE_DEFINITIONS, isTriggerNodeType } from '../constants/node-definitions';
import { DEFAULT_PORT_ID, isNodeType, type NodeType } from '../constants/node-types';
import { VALIDATION_CODES } from '../constants/validation-codes';
import { NODE_CONFIG_SCHEMAS } from '../schemas/node-configs';
import { nodeRuntimeOptionsSchema } from '../schemas/primitives';
import type { WorkflowEdge } from '../types/edge';
import type { NormalizedWorkflowNode, WorkflowNode } from '../types/node';
import type { WorkflowValidationIssue } from '../types/validation';
import type { WorkflowGraph } from '../types/workflow';
import { topologicalSort } from './topological-sort';

export interface ValidateGraphOptions {
  /**
   * Whether an executor is registered for a type. Only the server knows this, so the
   * browser omits it and the check falls back to "is a known node type".
   */
  isExecutableType?: (type: NodeType) => boolean;
}

export type ValidateGraphResult =
  | {
      valid: true;
      issues: [];
      nodes: NormalizedWorkflowNode[];
      edges: WorkflowEdge[];
      order: string[];
    }
  | { valid: false; issues: WorkflowValidationIssue[] };

/**
 * Every graph rule in one pure function.
 *
 * It moved out of the API in Phase 4 so the editor can show the *same* problems inline on
 * the canvas that the server would reject on Run — one implementation, no drift. The Nest
 * GraphValidatorService is now a thin wrapper that supplies `isExecutableType` from the
 * node registry.
 *
 * Two jobs at once, on purpose:
 *  1. collect *all* issues (the UI shows a list, not the first failure);
 *  2. produce normalized nodes — configs and runtime options parsed with their Zod
 *     schemas — so executors receive typed, defaulted values instead of `unknown`.
 */
export function validateWorkflowGraph(
  graph: WorkflowGraph,
  options: ValidateGraphOptions = {},
): ValidateGraphResult {
  const issues: WorkflowValidationIssue[] = [];
  const { nodes, edges } = graph;
  const isExecutable = options.isExecutableType ?? ((type: NodeType) => isNodeType(type));

  if (nodes.length === 0) {
    return {
      valid: false,
      issues: [{ code: VALIDATION_CODES.EMPTY_WORKFLOW, message: 'Workflow has no nodes' }],
    };
  }

  // 1. Unique node ids.
  const nodesById = new Map<string, WorkflowNode>();
  for (const node of nodes) {
    if (nodesById.has(node.id)) {
      issues.push({
        code: VALIDATION_CODES.DUPLICATE_NODE_ID,
        message: `Duplicate node id "${node.id}"`,
        nodeId: node.id,
      });
      continue;
    }
    nodesById.set(node.id, node);
  }

  // 2. Unique node names — expressions address nodes by name, so ambiguity here would
  //    make `{{ $node["X"] }}` non-deterministic.
  const nameOwners = new Map<string, string>();
  for (const node of nodes) {
    const name = node.data.label.trim();
    const existing = nameOwners.get(name);
    if (existing !== undefined && existing !== node.id) {
      issues.push({
        code: VALIDATION_CODES.DUPLICATE_NODE_NAME,
        message: `Two nodes are named "${name}". Node names must be unique because expressions reference them.`,
        nodeId: node.id,
      });
      continue;
    }
    nameOwners.set(name, node.id);
  }

  // 3. Known node types + 4. valid configuration + runtime options.
  const normalizedNodes: NormalizedWorkflowNode[] = [];
  for (const node of nodes) {
    if (!isNodeType(node.type) || !isExecutable(node.type)) {
      issues.push({
        code: VALIDATION_CODES.UNKNOWN_NODE_TYPE,
        message: `Unknown node type "${String(node.type)}" on node "${node.data.label}"`,
        nodeId: node.id,
      });
      continue;
    }

    const parsed = NODE_CONFIG_SCHEMAS[node.type].safeParse(node.data.config ?? {});
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        issues.push({
          code: VALIDATION_CODES.INVALID_NODE_CONFIG,
          message: `"${node.data.label}": ${issue.path.join('.') || 'config'} — ${issue.message}`,
          nodeId: node.id,
          path: issue.path,
        });
      }
      continue;
    }

    const runtime = nodeRuntimeOptionsSchema.safeParse(node.data.runtime ?? {});
    if (!runtime.success) {
      for (const issue of runtime.error.issues) {
        issues.push({
          code: VALIDATION_CODES.INVALID_NODE_CONFIG,
          message: `"${node.data.label}": runtime.${issue.path.join('.')} — ${issue.message}`,
          nodeId: node.id,
          path: ['runtime', ...issue.path],
        });
      }
      continue;
    }

    normalizedNodes.push({
      id: node.id,
      type: node.type,
      position: node.position,
      data: { label: node.data.label.trim(), config: parsed.data, runtime: runtime.data },
      normalized: true,
    });
  }

  // 5. Edge integrity + handle validity.
  const edgeIds = new Set<string>();
  const incoming = new Map<string, WorkflowEdge[]>();
  const outgoing = new Map<string, WorkflowEdge[]>();
  const usableEdges: WorkflowEdge[] = [];

  for (const node of nodes) {
    incoming.set(node.id, []);
    outgoing.set(node.id, []);
  }

  for (const edge of edges) {
    if (edgeIds.has(edge.id)) {
      issues.push({
        code: VALIDATION_CODES.DUPLICATE_EDGE_ID,
        message: `Duplicate edge id "${edge.id}"`,
        edgeId: edge.id,
      });
      continue;
    }
    edgeIds.add(edge.id);

    const sourceNode = nodesById.get(edge.source);
    const targetNode = nodesById.get(edge.target);

    if (!sourceNode) {
      issues.push({
        code: VALIDATION_CODES.EDGE_UNKNOWN_SOURCE,
        message: `Edge "${edge.id}" references unknown source node "${edge.source}"`,
        edgeId: edge.id,
      });
      continue;
    }
    if (!targetNode) {
      issues.push({
        code: VALIDATION_CODES.EDGE_UNKNOWN_TARGET,
        message: `Edge "${edge.id}" references unknown target node "${edge.target}"`,
        edgeId: edge.id,
      });
      continue;
    }
    if (edge.source === edge.target) {
      issues.push({
        code: VALIDATION_CODES.EDGE_SELF_REFERENCE,
        message: `Node "${sourceNode.data.label}" cannot connect to itself`,
        edgeId: edge.id,
        nodeId: edge.source,
      });
      continue;
    }

    const sourceDefinition = isNodeType(sourceNode.type)
      ? NODE_DEFINITIONS[sourceNode.type]
      : undefined;
    const targetDefinition = isNodeType(targetNode.type)
      ? NODE_DEFINITIONS[targetNode.type]
      : undefined;

    if (sourceDefinition && targetDefinition) {
      if (sourceDefinition.outputs.length === 0) {
        issues.push({
          code: VALIDATION_CODES.NODE_HAS_NO_OUTPUT_PORT,
          message: `"${sourceNode.data.label}" is a terminal node and cannot have outgoing connections`,
          edgeId: edge.id,
          nodeId: sourceNode.id,
        });
        continue;
      }
      if (targetDefinition.inputs.length === 0) {
        issues.push({
          code: VALIDATION_CODES.NODE_HAS_NO_INPUT_PORT,
          message: `"${targetNode.data.label}" is a trigger and cannot receive connections`,
          edgeId: edge.id,
          nodeId: targetNode.id,
        });
        continue;
      }

      const sourceHandle = edge.sourceHandle ?? DEFAULT_PORT_ID;
      const targetHandle = edge.targetHandle ?? DEFAULT_PORT_ID;

      if (!sourceDefinition.outputs.some((port) => port.id === sourceHandle)) {
        issues.push({
          code: VALIDATION_CODES.EDGE_INVALID_SOURCE_HANDLE,
          message: `"${sourceNode.data.label}" has no output port "${sourceHandle}"`,
          edgeId: edge.id,
          nodeId: sourceNode.id,
        });
        continue;
      }
      if (!targetDefinition.inputs.some((port) => port.id === targetHandle)) {
        issues.push({
          code: VALIDATION_CODES.EDGE_INVALID_TARGET_HANDLE,
          message: `"${targetNode.data.label}" has no input port "${targetHandle}"`,
          edgeId: edge.id,
          nodeId: targetNode.id,
        });
        continue;
      }
    }

    usableEdges.push(edge);
    incoming.get(edge.target)?.push(edge);
    outgoing.get(edge.source)?.push(edge);
  }

  // 6. At least one trigger, and triggers have no inbound edges.
  const triggerNodes = nodes.filter((node) => isNodeType(node.type) && isTriggerNodeType(node.type));
  if (triggerNodes.length === 0) {
    issues.push({
      code: VALIDATION_CODES.MISSING_TRIGGER,
      message: 'Workflow needs at least one trigger node to be executable',
    });
  }
  for (const trigger of triggerNodes) {
    if ((incoming.get(trigger.id) ?? []).length > 0) {
      issues.push({
        code: VALIDATION_CODES.TRIGGER_HAS_INPUT,
        message: `Trigger "${trigger.data.label}" cannot have incoming connections`,
        nodeId: trigger.id,
      });
    }
  }

  // 7. Reachability: every node must be reachable from some trigger.
  if (triggerNodes.length > 0) {
    const reachable = new Set<string>();
    const queue = triggerNodes.map((node) => node.id);
    while (queue.length > 0) {
      const current = queue.shift() as string;
      if (reachable.has(current)) continue;
      reachable.add(current);
      for (const edge of outgoing.get(current) ?? []) {
        if (!reachable.has(edge.target)) queue.push(edge.target);
      }
    }

    for (const node of nodes) {
      if (!reachable.has(node.id)) {
        issues.push({
          code: VALIDATION_CODES.UNREACHABLE_NODE,
          message: `"${node.data.label}" is not connected to a trigger and would never run`,
          nodeId: node.id,
        });
      }
    }
  }

  // 8. Cycle detection / execution order.
  const sortResult = topologicalSort(
    nodes.map((node) => node.id),
    usableEdges,
  );
  if (!sortResult.ok) {
    const names = sortResult.cycleNodeIds
      .map((id) => `"${nodesById.get(id)?.data.label ?? id}"`)
      .join(' -> ');
    issues.push({
      code: VALIDATION_CODES.CYCLE_DETECTED,
      message: `Workflow contains a cycle involving ${names}. Workflows must be acyclic.`,
    });
    for (const nodeId of sortResult.cycleNodeIds) {
      issues.push({
        code: VALIDATION_CODES.CYCLE_DETECTED,
        message: 'Node is part of a cycle',
        nodeId,
      });
    }
  }

  if (issues.length > 0 || !sortResult.ok) {
    return { valid: false, issues };
  }

  return {
    valid: true,
    issues: [],
    nodes: normalizedNodes,
    edges: usableEdges,
    order: sortResult.order,
  };
}

/** Groups issues by node id, for inline badges on the canvas. */
export function issuesByNode(
  issues: WorkflowValidationIssue[],
): Map<string, WorkflowValidationIssue[]> {
  const byNode = new Map<string, WorkflowValidationIssue[]>();

  for (const issue of issues) {
    if (!issue.nodeId) continue;
    const existing = byNode.get(issue.nodeId);
    if (existing) existing.push(issue);
    else byNode.set(issue.nodeId, [issue]);
  }

  return byNode;
}

/** Issues that are not attached to any node (missing trigger, cycles, empty graph). */
export function graphLevelIssues(
  issues: WorkflowValidationIssue[],
): WorkflowValidationIssue[] {
  return issues.filter((issue) => !issue.nodeId && !issue.edgeId);
}
