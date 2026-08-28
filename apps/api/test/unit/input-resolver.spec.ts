import {
  DEFAULT_PORT_ID,
  ERROR_PORT_ID,
  NODE_TYPES,
  createNodeData,
  type NormalizedWorkflowNode,
  type WorkflowEdge,
} from '@repo/shared';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  writeOutput,
  type OutputStore,
} from '../../src/modules/execution-engine/interfaces/graph.interface';
import { InputResolverService } from '../../src/modules/execution-engine/services/input-resolver.service';

/**
 * Activation is the rule that decides whether a node runs at all, so it is where
 * error branches and trigger isolation actually live. These tests drive the service
 * directly with a hand-built OutputStore — no engine, no executors.
 */

const resolver = new InputResolverService();

const node = (
  id: string,
  type: NormalizedWorkflowNode['type'],
  label: string,
): NormalizedWorkflowNode =>
  ({
    id,
    type,
    position: { x: 0, y: 0 },
    data: {
      label,
      config: {},
      runtime: { timeoutMs: 30_000, maxAttempts: 1, backoffMs: 1_000, onError: 'stop' },
    },
  }) as NormalizedWorkflowNode;

const edge = (source: string, target: string, sourceHandle?: string): WorkflowEdge => ({
  id: `${source}-${target}-${sourceHandle ?? 'main'}`,
  source,
  target,
  ...(sourceHandle ? { sourceHandle } : {}),
});

let outputs: OutputStore;

beforeEach(() => {
  outputs = new Map();
});

describe('resolveActivation: triggers', () => {
  const trigger = node('t', NODE_TYPES.WEBHOOK_TRIGGER, 'Webhook Trigger');

  it('activates the named trigger and hands it the runtime input', () => {
    const activation = resolver.resolveActivation({
      node: trigger,
      incomingEdges: [],
      outputs,
      runtimeInput: { email: 'a@b.com' },
      triggerNodeId: 't',
    });

    expect(activation.active).toBe(true);
    if (!activation.active) return;
    expect(activation.input.json).toEqual({ email: 'a@b.com' });
    expect(activation.upstreamOutputs).toEqual({});
  });

  it('skips a trigger that did not start the run', () => {
    const activation = resolver.resolveActivation({
      node: trigger,
      incomingEdges: [],
      outputs,
      runtimeInput: {},
      triggerNodeId: 'other',
    });

    expect(activation).toEqual({
      active: false,
      reason: 'Another trigger started this execution',
    });
  });

  it('activates every trigger on a manual run', () => {
    const activation = resolver.resolveActivation({
      node: trigger,
      incomingEdges: [],
      outputs,
      runtimeInput: { manual: true },
      triggerNodeId: null,
    });

    expect(activation.active).toBe(true);
  });

  it('copies the runtime input rather than sharing it', () => {
    const runtimeInput = { email: 'a@b.com' };
    const activation = resolver.resolveActivation({
      node: trigger,
      incomingEdges: [],
      outputs,
      runtimeInput,
      triggerNodeId: null,
    });

    if (!activation.active) throw new Error('expected active');
    activation.input.json.email = 'mutated';
    // Two triggers receive the same object on a manual run; one must not be able to
    // rewrite what the other sees.
    expect(runtimeInput.email).toBe('a@b.com');
  });
});

describe('resolveActivation: regular nodes', () => {
  const target = node('n', NODE_TYPES.LOG_OUTPUT, 'Log Output');

  it('activates when an upstream node produced data on the connected port', () => {
    writeOutput(outputs, 'up', DEFAULT_PORT_ID, createNodeData({ value: 1 }));

    const activation = resolver.resolveActivation({
      node: target,
      incomingEdges: [edge('up', 'n')],
      outputs,
      runtimeInput: {},
      triggerNodeId: null,
    });

    expect(activation.active).toBe(true);
    if (!activation.active) return;
    expect(activation.input.json).toEqual({ value: 1 });
    expect(activation.upstreamOutputs).toEqual({ up: createNodeData({ value: 1 }) });
  });

  it('treats a missing sourceHandle as the main port', () => {
    writeOutput(outputs, 'up', DEFAULT_PORT_ID, createNodeData({ ok: true }));

    const activation = resolver.resolveActivation({
      node: target,
      incomingEdges: [edge('up', 'n')],
      outputs,
      runtimeInput: {},
      triggerNodeId: null,
    });

    expect(activation.active).toBe(true);
  });

  it('does not activate from a port the edge is not connected to', () => {
    // The upstream node failed under errorBranch: it emitted on `error`, and this edge
    // is wired to `main`. That is the whole mechanism behind an untaken branch.
    writeOutput(outputs, 'up', ERROR_PORT_ID, createNodeData({ error: {} }));

    const activation = resolver.resolveActivation({
      node: target,
      incomingEdges: [edge('up', 'n', DEFAULT_PORT_ID)],
      outputs,
      runtimeInput: {},
      triggerNodeId: null,
    });

    expect(activation).toEqual({
      active: false,
      reason: 'The connected branch was not taken',
    });
  });

  it('activates from the error port when the edge asks for it', () => {
    writeOutput(outputs, 'up', ERROR_PORT_ID, createNodeData({ error: { message: 'x' } }));

    const activation = resolver.resolveActivation({
      node: target,
      incomingEdges: [edge('up', 'n', ERROR_PORT_ID)],
      outputs,
      runtimeInput: {},
      triggerNodeId: null,
    });

    expect(activation.active).toBe(true);
    if (!activation.active) return;
    expect(activation.input.json).toEqual({ error: { message: 'x' } });
  });

  it('uses the plural reason when several branches all failed to fire', () => {
    const activation = resolver.resolveActivation({
      node: target,
      incomingEdges: [edge('a', 'n'), edge('b', 'n')],
      outputs,
      runtimeInput: {},
      triggerNodeId: null,
    });

    expect(activation).toEqual({
      active: false,
      reason: 'None of the connected branches were taken',
    });
  });

  it('activates on fan-in when only one branch produced data', () => {
    writeOutput(outputs, 'b', DEFAULT_PORT_ID, createNodeData({ from: 'b' }));

    const activation = resolver.resolveActivation({
      node: target,
      incomingEdges: [edge('a', 'n'), edge('b', 'n')],
      outputs,
      runtimeInput: {},
      triggerNodeId: null,
    });

    expect(activation.active).toBe(true);
    if (!activation.active) return;
    expect(activation.input.json).toEqual({ from: 'b' });
    expect(Object.keys(activation.upstreamOutputs)).toEqual(['b']);
  });

  it('takes the primary input from the first connected edge in order', () => {
    writeOutput(outputs, 'a', DEFAULT_PORT_ID, createNodeData({ from: 'a' }));
    writeOutput(outputs, 'b', DEFAULT_PORT_ID, createNodeData({ from: 'b' }));

    const activation = resolver.resolveActivation({
      node: target,
      incomingEdges: [edge('a', 'n'), edge('b', 'n')],
      outputs,
      runtimeInput: {},
      triggerNodeId: null,
    });

    if (!activation.active) throw new Error('expected active');
    expect(activation.input.json).toEqual({ from: 'a' });
    // Both are still reachable — only the *primary* is first-wins.
    expect(Object.keys(activation.upstreamOutputs).sort()).toEqual(['a', 'b']);
  });

  it('never activates a node with no incoming connection', () => {
    const activation = resolver.resolveActivation({
      node: target,
      incomingEdges: [],
      outputs,
      runtimeInput: { would: 'be wrong to use' },
      triggerNodeId: null,
    });

    expect(activation).toEqual({
      active: false,
      reason: 'The node has no incoming connection',
    });
  });

  it('copies the upstream payload so a node cannot mutate its predecessor result', () => {
    const upstream = createNodeData({ value: 1 });
    writeOutput(outputs, 'up', DEFAULT_PORT_ID, upstream);

    const activation = resolver.resolveActivation({
      node: target,
      incomingEdges: [edge('up', 'n')],
      outputs,
      runtimeInput: {},
      triggerNodeId: null,
    });

    if (!activation.active) throw new Error('expected active');
    activation.input.json.value = 99;
    expect(upstream.json.value).toBe(1);
  });
});

describe('buildScope', () => {
  const nodes = [
    node('a', NODE_TYPES.WEBHOOK_TRIGGER, 'Webhook Trigger'),
    node('b', NODE_TYPES.SET_DATA, 'Set Data'),
    node('c', NODE_TYPES.LOG_OUTPUT, 'Log Output'),
  ];

  it('exposes only nodes that produced output', () => {
    writeOutput(outputs, 'a', DEFAULT_PORT_ID, createNodeData({ n: 1 }));

    const scope = resolver.buildScope(nodes, outputs);

    expect(scope.availableNames).toEqual(['Webhook Trigger']);
    expect(scope.byName.get('Webhook Trigger')?.json).toEqual({ n: 1 });
    expect(scope.byName.has('Set Data')).toBe(false);
  });

  it('indexes by id as well as by name', () => {
    writeOutput(outputs, 'b', DEFAULT_PORT_ID, createNodeData({ n: 2 }));

    const scope = resolver.buildScope(nodes, outputs);

    expect(scope.byId.get('b')?.json).toEqual({ n: 2 });
  });

  it('prefers the main port when a node emitted on several', () => {
    writeOutput(outputs, 'b', ERROR_PORT_ID, createNodeData({ port: 'error' }));
    writeOutput(outputs, 'b', DEFAULT_PORT_ID, createNodeData({ port: 'main' }));

    const scope = resolver.buildScope(nodes, outputs);

    expect(scope.byName.get('Set Data')?.json).toEqual({ port: 'main' });
  });

  it('still exposes a node that only emitted on its error port', () => {
    // An error-handling branch reads the failure it is handling by name.
    writeOutput(outputs, 'b', ERROR_PORT_ID, createNodeData({ error: { message: 'x' } }));

    const scope = resolver.buildScope(nodes, outputs);

    expect(scope.availableNames).toEqual(['Set Data']);
    expect(scope.byName.get('Set Data')?.json).toEqual({ error: { message: 'x' } });
  });

  it('returns an empty scope before anything has run', () => {
    const scope = resolver.buildScope(nodes, outputs);

    expect(scope.availableNames).toEqual([]);
    expect(scope.byName.size).toBe(0);
    expect(scope.byId.size).toBe(0);
  });

  it('lists names in node order, not execution order', () => {
    writeOutput(outputs, 'c', DEFAULT_PORT_ID, createNodeData({}));
    writeOutput(outputs, 'a', DEFAULT_PORT_ID, createNodeData({}));

    const scope = resolver.buildScope(nodes, outputs);

    expect(scope.availableNames).toEqual(['Webhook Trigger', 'Log Output']);
  });
});
