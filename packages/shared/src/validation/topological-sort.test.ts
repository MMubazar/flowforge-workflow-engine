import { describe, expect, it } from 'vitest';
import { computeLayers, topologicalSort } from './topological-sort';

describe('topologicalSort', () => {
  it('orders a linear chain', () => {
    const result = topologicalSort(['c', 'a', 'b'], [
      { source: 'a', target: 'b' },
      { source: 'b', target: 'c' },
    ]);

    expect(result).toEqual({ ok: true, order: ['a', 'b', 'c'] });
  });

  it('is deterministic: ties break by input order, not insertion order of edges', () => {
    const nodes = ['trigger', 'left', 'right'];
    const edges = [
      { source: 'trigger', target: 'right' },
      { source: 'trigger', target: 'left' },
    ];

    const first = topologicalSort(nodes, edges);
    const second = topologicalSort(nodes, [...edges].reverse());

    expect(first).toEqual(second);
    expect(first.ok && first.order).toEqual(['trigger', 'left', 'right']);
  });

  it('reports the nodes involved in a cycle', () => {
    const result = topologicalSort(['a', 'b', 'c'], [
      { source: 'a', target: 'b' },
      { source: 'b', target: 'c' },
      { source: 'c', target: 'b' },
    ]);

    expect(result.ok).toBe(false);
    // 'a' has in-degree 0 and is emitted, so only the cycle members remain.
    expect(result.ok === false && result.cycleNodeIds.sort()).toEqual(['b', 'c']);
  });

  it('detects a two-node cycle', () => {
    const result = topologicalSort(['a', 'b'], [
      { source: 'a', target: 'b' },
      { source: 'b', target: 'a' },
    ]);

    expect(result.ok).toBe(false);
  });

  it('ignores edges referencing unknown nodes rather than crashing', () => {
    const result = topologicalSort(['a'], [{ source: 'a', target: 'ghost' }]);
    expect(result).toEqual({ ok: true, order: ['a'] });
  });

  it('handles disconnected nodes', () => {
    const result = topologicalSort(['a', 'b'], []);
    expect(result).toEqual({ ok: true, order: ['a', 'b'] });
  });

  it('handles an empty graph', () => {
    expect(topologicalSort([], [])).toEqual({ ok: true, order: [] });
  });
});

describe('computeLayers', () => {
  it('assigns longest-path layers so a node sits right of every upstream node', () => {
    // a -> b -> d and a -> d: d must land in layer 2, not layer 1.
    const layers = computeLayers(['a', 'b', 'd'], [
      { source: 'a', target: 'b' },
      { source: 'b', target: 'd' },
      { source: 'a', target: 'd' },
    ]);

    expect(layers.get('a')).toBe(0);
    expect(layers.get('b')).toBe(1);
    expect(layers.get('d')).toBe(2);
  });

  it('returns nothing for a cyclic graph, where layering is meaningless', () => {
    const layers = computeLayers(['a', 'b'], [
      { source: 'a', target: 'b' },
      { source: 'b', target: 'a' },
    ]);

    expect(layers.size).toBe(0);
  });

  it('puts every independent node in layer 0', () => {
    const layers = computeLayers(['a', 'b'], []);
    expect([...layers.values()]).toEqual([0, 0]);
  });
});
