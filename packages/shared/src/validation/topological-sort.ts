export interface SortableEdge {
  source: string;
  target: string;
}

export type TopologicalSortResult =
  | { ok: true; order: string[] }
  | { ok: false; cycleNodeIds: string[] };

/**
 * Kahn's algorithm.
 *
 * Ties are broken by the node's position in the input array, so the same graph always
 * executes in the same order — important for reproducible executions and for tests. Nodes
 * left with a non-zero in-degree are exactly the nodes on (or downstream of) a cycle,
 * which is what we report.
 */
export function topologicalSort(
  nodeIds: string[],
  edges: SortableEdge[],
): TopologicalSortResult {
  const indexOf = new Map<string, number>();
  nodeIds.forEach((id, index) => indexOf.set(id, index));

  const inDegree = new Map<string, number>();
  const adjacency = new Map<string, string[]>();
  for (const id of nodeIds) {
    inDegree.set(id, 0);
    adjacency.set(id, []);
  }

  for (const edge of edges) {
    if (!indexOf.has(edge.source) || !indexOf.has(edge.target)) continue;
    adjacency.get(edge.source)?.push(edge.target);
    inDegree.set(edge.target, (inDegree.get(edge.target) ?? 0) + 1);
  }

  const ready = nodeIds.filter((id) => (inDegree.get(id) ?? 0) === 0);
  const order: string[] = [];

  while (ready.length > 0) {
    // Deterministic pick: lowest original index among currently ready nodes.
    ready.sort((a, b) => (indexOf.get(a) ?? 0) - (indexOf.get(b) ?? 0));
    const current = ready.shift() as string;
    order.push(current);

    for (const next of adjacency.get(current) ?? []) {
      const remaining = (inDegree.get(next) ?? 0) - 1;
      inDegree.set(next, remaining);
      if (remaining === 0) ready.push(next);
    }
  }

  if (order.length !== nodeIds.length) {
    const cycleNodeIds = nodeIds.filter((id) => (inDegree.get(id) ?? 0) > 0);
    return { ok: false, cycleNodeIds };
  }

  return { ok: true, order };
}

/**
 * Layer index per node (longest path from a source), used by the editor's auto-layout.
 * Returns an empty map for a cyclic graph, since "layer" is meaningless there.
 */
export function computeLayers(nodeIds: string[], edges: SortableEdge[]): Map<string, number> {
  const sorted = topologicalSort(nodeIds, edges);
  const layers = new Map<string, number>();
  if (!sorted.ok) return layers;

  for (const id of sorted.order) layers.set(id, 0);

  for (const id of sorted.order) {
    const current = layers.get(id) ?? 0;
    for (const edge of edges) {
      if (edge.source !== id) continue;
      // Longest path, so a node sits to the right of *every* upstream node.
      layers.set(edge.target, Math.max(layers.get(edge.target) ?? 0, current + 1));
    }
  }

  return layers;
}
