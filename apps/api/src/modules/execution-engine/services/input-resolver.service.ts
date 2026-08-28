import { Injectable } from '@nestjs/common';
import {
  DEFAULT_PORT_ID,
  createNodeData,
  isTriggerNodeType,
  type NodeData,
  type NormalizedWorkflowNode,
  type WorkflowEdge,
} from '@repo/shared';
import {
  readOutput,
  type ExpressionScope,
  type OutputStore,
} from '../interfaces/graph.interface';

export interface ActiveNodeInput {
  active: true;
  /** Primary input: the first upstream output on a connected port. */
  input: NodeData;
  /** All direct upstream outputs that reached this node, keyed by upstream node id. */
  upstreamOutputs: Record<string, NodeData>;
}

export interface InactiveNode {
  active: false;
  /** Shown in the execution result so a skipped node is explained, not mysterious. */
  reason: string;
}

export type NodeActivation = ActiveNodeInput | InactiveNode;

/**
 * Decides what data reaches a node — and therefore whether it runs at all.
 *
 * Phase 1/2 executed every node in topological order unconditionally. Phase 3 makes
 * activation explicit, which is what error branches need:
 *
 *  - a trigger activates if it is *the* trigger for this run (or the run is manual);
 *  - any other node activates only if at least one incoming edge's source produced
 *    data on that edge's `sourceHandle`;
 *  - otherwise the node is inactive and recorded as SKIPPED, along with the reason.
 *
 * Fan-in merge strategies (merge/append/wait-for-all) still belong to a later phase and
 * would only change this service.
 */
@Injectable()
export class InputResolverService {
  resolveActivation(params: {
    node: NormalizedWorkflowNode;
    incomingEdges: WorkflowEdge[];
    outputs: OutputStore;
    runtimeInput: Record<string, unknown>;
    /** Null for a manual run: then every trigger activates. */
    triggerNodeId: string | null;
  }): NodeActivation {
    const { node, incomingEdges, outputs, runtimeInput, triggerNodeId } = params;

    if (isTriggerNodeType(node.type)) {
      if (triggerNodeId !== null && triggerNodeId !== node.id) {
        return {
          active: false,
          reason: 'Another trigger started this execution',
        };
      }
      return { active: true, input: createNodeData({ ...runtimeInput }), upstreamOutputs: {} };
    }

    if (incomingEdges.length === 0) {
      // The validator rejects this before execution; kept as a defensive branch.
      return { active: false, reason: 'The node has no incoming connection' };
    }

    const upstreamOutputs: Record<string, NodeData> = {};
    let primary: NodeData | undefined;

    for (const edge of incomingEdges) {
      const handle = edge.sourceHandle ?? DEFAULT_PORT_ID;
      const data = readOutput(outputs, edge.source, handle);
      if (!data) continue;

      upstreamOutputs[edge.source] = data;
      primary ??= data;
    }

    if (!primary) {
      return {
        active: false,
        reason:
          incomingEdges.length === 1
            ? 'The connected branch was not taken'
            : 'None of the connected branches were taken',
      };
    }

    return {
      active: true,
      input: createNodeData({ ...primary.json }),
      upstreamOutputs,
    };
  }

  /**
   * Scope for `{{ $node["..."] }}`: every node that produced output so far.
   *
   * A node that emitted only on its `error` port is still referenceable — that is how
   * an error-handling branch reads the failure it is handling.
   */
  buildScope(nodes: NormalizedWorkflowNode[], outputs: OutputStore): ExpressionScope {
    const byName = new Map<string, NodeData>();
    const byId = new Map<string, NodeData>();
    const availableNames: string[] = [];

    for (const node of nodes) {
      const ports = outputs.get(node.id);
      if (!ports || ports.size === 0) continue;

      // Prefer the main output; fall back to whatever port did produce data.
      const data = ports.get(DEFAULT_PORT_ID) ?? [...ports.values()][0];
      if (!data) continue;

      byName.set(node.data.label, data);
      byId.set(node.id, data);
      availableNames.push(node.data.label);
    }

    return { byName, byId, availableNames };
  }
}
