import { describe, expect, it } from 'vitest';
import { NODE_TYPES } from '../constants/node-types';
import type { WorkflowEdge } from '../types/edge';
import type { WorkflowNode } from '../types/node';
import { graphLevelIssues, issuesByNode, validateWorkflowGraph } from './validate-graph';

const node = (
  id: string,
  type: WorkflowNode['type'],
  label: string,
  config: unknown = {},
  runtime?: unknown,
): WorkflowNode =>
  ({
    id,
    type,
    position: { x: 0, y: 0 },
    data: { label, config, ...(runtime ? { runtime } : {}) },
  }) as WorkflowNode;

const edge = (id: string, source: string, target: string, sourceHandle?: string): WorkflowEdge => ({
  id,
  source,
  target,
  ...(sourceHandle ? { sourceHandle } : {}),
});

const trigger = node('t', NODE_TYPES.WEBHOOK_TRIGGER, 'Webhook Trigger');
const setData = (id = 's', label = 'Set Data'): WorkflowNode =>
  node(id, NODE_TYPES.SET_DATA, label, { fields: [{ key: 'a', value: 'b' }] });

function codesOf(graph: { nodes: WorkflowNode[]; edges: WorkflowEdge[] }): string[] {
  const result = validateWorkflowGraph(graph);
  return result.valid ? [] : result.issues.map((issue) => issue.code);
}

describe('validateWorkflowGraph', () => {
  it('accepts a minimal valid workflow', () => {
    const result = validateWorkflowGraph({
      nodes: [trigger, setData()],
      edges: [edge('e1', 't', 's')],
    });

    expect(result.valid).toBe(true);
    expect(result.valid && result.order).toEqual(['t', 's']);
  });

  it('normalises config and runtime, so executors never see undefined', () => {
    const result = validateWorkflowGraph({
      nodes: [trigger, setData()],
      edges: [edge('e1', 't', 's')],
    });

    expect(result.valid).toBe(true);
    if (!result.valid) return;

    const normalised = result.nodes.find((candidate) => candidate.id === 's');
    expect(normalised?.data.runtime).toEqual({
      timeoutMs: 30_000,
      maxAttempts: 1,
      backoffMs: 1_000,
      onError: 'stop',
    });
    expect(normalised?.data.config).toMatchObject({ keepInputData: false });
  });

  it('trims node labels', () => {
    const result = validateWorkflowGraph({
      nodes: [trigger, setData('s', '  Padded  ')],
      edges: [edge('e1', 't', 's')],
    });

    expect(result.valid && result.nodes.find((n) => n.id === 's')?.data.label).toBe('Padded');
  });

  it('rejects an empty workflow', () => {
    expect(codesOf({ nodes: [], edges: [] })).toEqual(['EMPTY_WORKFLOW']);
  });

  it('requires a trigger', () => {
    expect(codesOf({ nodes: [setData()], edges: [] })).toContain('MISSING_TRIGGER');
  });

  it('rejects duplicate node ids', () => {
    expect(
      codesOf({ nodes: [trigger, setData('t', 'Clash')], edges: [] }),
    ).toContain('DUPLICATE_NODE_ID');
  });

  it('rejects duplicate node names, because expressions address nodes by name', () => {
    expect(
      codesOf({
        nodes: [trigger, setData('a', 'Same'), setData('b', 'Same')],
        edges: [edge('e1', 't', 'a'), edge('e2', 'a', 'b')],
      }),
    ).toContain('DUPLICATE_NODE_NAME');
  });

  it('rejects an unknown node type', () => {
    expect(
      codesOf({
        nodes: [trigger, node('x', 'notARealNode' as WorkflowNode['type'], 'X')],
        edges: [edge('e1', 't', 'x')],
      }),
    ).toContain('UNKNOWN_NODE_TYPE');
  });

  it('honours the isExecutableType hook (only the server knows the registry)', () => {
    const result = validateWorkflowGraph(
      { nodes: [trigger, setData()], edges: [edge('e1', 't', 's')] },
      { isExecutableType: (type) => type !== NODE_TYPES.SET_DATA },
    );

    expect(result.valid).toBe(false);
    expect(result.valid === false && result.issues.map((i) => i.code)).toContain(
      'UNKNOWN_NODE_TYPE',
    );
  });

  it('rejects invalid node config and points at the field', () => {
    const result = validateWorkflowGraph({
      nodes: [trigger, node('h', NODE_TYPES.HTTP_REQUEST, 'HTTP Request', { url: '' })],
      edges: [edge('e1', 't', 'h')],
    });

    expect(result.valid).toBe(false);
    if (result.valid) return;

    const issue = result.issues.find((candidate) => candidate.code === 'INVALID_NODE_CONFIG');
    expect(issue?.nodeId).toBe('h');
    expect(issue?.path).toEqual(['url']);
  });

  it('rejects out-of-range runtime options', () => {
    const codes = codesOf({
      nodes: [
        trigger,
        node('s', NODE_TYPES.SET_DATA, 'Set Data', { fields: [] }, { maxAttempts: 99 }),
      ],
      edges: [edge('e1', 't', 's')],
    });

    expect(codes).toContain('INVALID_NODE_CONFIG');
  });

  it('rejects an edge to an unknown node', () => {
    expect(
      codesOf({ nodes: [trigger, setData()], edges: [edge('e1', 's', 'ghost')] }),
    ).toContain('EDGE_UNKNOWN_TARGET');
  });

  it('rejects a self-loop', () => {
    expect(
      codesOf({ nodes: [trigger, setData()], edges: [edge('e1', 't', 's'), edge('e2', 's', 's')] }),
    ).toContain('EDGE_SELF_REFERENCE');
  });

  it('rejects duplicate edge ids', () => {
    expect(
      codesOf({
        nodes: [trigger, setData()],
        edges: [edge('e1', 't', 's'), edge('e1', 't', 's')],
      }),
    ).toContain('DUPLICATE_EDGE_ID');
  });

  it('rejects an outgoing edge from a terminal node', () => {
    expect(
      codesOf({
        nodes: [trigger, node('l', NODE_TYPES.LOG_OUTPUT, 'Log Output'), setData()],
        edges: [edge('e1', 't', 'l'), edge('e2', 'l', 's')],
      }),
    ).toContain('NODE_HAS_NO_OUTPUT_PORT');
  });

  it('rejects an incoming edge to a trigger', () => {
    expect(
      codesOf({
        nodes: [trigger, setData()],
        edges: [edge('e1', 't', 's'), edge('e2', 's', 't')],
      }),
    ).toContain('NODE_HAS_NO_INPUT_PORT');
  });

  it('rejects an unknown source handle', () => {
    expect(
      codesOf({ nodes: [trigger, setData()], edges: [edge('e1', 't', 's', 'nope')] }),
    ).toContain('EDGE_INVALID_SOURCE_HANDLE');
  });

  it('accepts the error handle on a node that has one', () => {
    const result = validateWorkflowGraph({
      nodes: [
        trigger,
        node('c', NODE_TYPES.CODE, 'Code', { code: 'return {};' }),
        setData('h', 'Handler'),
      ],
      edges: [edge('e1', 't', 'c'), edge('e2', 'c', 'h', 'error')],
    });

    expect(result.valid).toBe(true);
  });

  it('rejects an unreachable node', () => {
    expect(
      codesOf({
        nodes: [trigger, setData(), setData('orphan', 'Orphan')],
        edges: [edge('e1', 't', 's')],
      }),
    ).toContain('UNREACHABLE_NODE');
  });

  it('detects a cycle between two nodes that both have ports', () => {
    expect(
      codesOf({
        nodes: [trigger, setData('a', 'A'), setData('b', 'B')],
        edges: [edge('e1', 't', 'a'), edge('e2', 'a', 'b'), edge('e3', 'b', 'a')],
      }),
    ).toContain('CYCLE_DETECTED');
  });

  it('collects every issue rather than stopping at the first', () => {
    const result = validateWorkflowGraph({
      nodes: [
        node('a', 'notARealNode' as WorkflowNode['type'], 'A'),
        node('b', NODE_TYPES.HTTP_REQUEST, 'B', { url: '' }),
      ],
      edges: [],
    });

    expect(result.valid).toBe(false);
    if (result.valid) return;

    const codes = new Set(result.issues.map((issue) => issue.code));
    expect(codes.has('UNKNOWN_NODE_TYPE')).toBe(true);
    expect(codes.has('INVALID_NODE_CONFIG')).toBe(true);
    expect(codes.has('MISSING_TRIGGER')).toBe(true);
  });
});

describe('issue grouping', () => {
  it('groups issues by node for inline badges', () => {
    const result = validateWorkflowGraph({
      nodes: [trigger, node('h', NODE_TYPES.HTTP_REQUEST, 'HTTP Request', { url: '' })],
      edges: [edge('e1', 't', 'h')],
    });

    const byNode = issuesByNode(result.valid ? [] : result.issues);
    expect(byNode.get('h')?.length).toBeGreaterThan(0);
    expect(byNode.has('t')).toBe(false);
  });

  it('separates graph-level issues that belong to no node', () => {
    const result = validateWorkflowGraph({ nodes: [setData()], edges: [] });
    const graphIssues = graphLevelIssues(result.valid ? [] : result.issues);

    expect(graphIssues.map((issue) => issue.code)).toContain('MISSING_TRIGGER');
  });
});
