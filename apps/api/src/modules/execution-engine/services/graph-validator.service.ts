import { Injectable } from '@nestjs/common';
import {
  validateWorkflowGraph,
  type NormalizedWorkflowNode,
  type WorkflowEdge,
  type WorkflowGraph,
} from '@repo/shared';
import type { GraphValidationOutcome, ValidatedGraph } from '../interfaces/graph.interface';
import { NodeRegistryService } from './node-registry.service';

/**
 * Nest wrapper around the shared graph validatorl.
 *
 * The rules moved into @repo/shared in Phase 4 so the editor can show the same problems
 * inline that the server would reject on Run. What only the server knows is whether an
 * *executor* is registered for a node type — that is supplied here from the registry.
 *
 * This class also builds the execution-time lookups (nodesById, incomingEdges) that the
 * executor needs but the browser does not.
 */
@Injectable()
export class GraphValidatorService {
  constructor(private readonly registry: NodeRegistryService) {}

  validate(graph: WorkflowGraph): GraphValidationOutcome {
    const result = validateWorkflowGraph(graph, {
      isExecutableType: (type) => this.registry.has(type),
    });

    if (!result.valid) {
      return { valid: false, issues: result.issues };
    }

    return { valid: true, graph: this.toValidatedGraph(result.nodes, result.edges, result.order) };
  }

  private toValidatedGraph(
    nodes: NormalizedWorkflowNode[],
    edges: WorkflowEdge[],
    order: string[],
  ): ValidatedGraph {
    const nodesById = new Map(nodes.map((node) => [node.id, node]));

    const incomingEdges = new Map<string, WorkflowEdge[]>();
    for (const node of nodes) incomingEdges.set(node.id, []);
    for (const edge of edges) incomingEdges.get(edge.target)?.push(edge);

    return { nodes, edges, order, nodesById, incomingEdges };
  }
}
