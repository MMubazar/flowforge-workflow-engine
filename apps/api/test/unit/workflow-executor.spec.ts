import {
  EXECUTION_EVENT_TYPES,
  NODE_TYPES,
  createNodeData,
  type ExecutionEvent,
  type NodeExecutionResult,
  type WorkflowEdge,
  type WorkflowNode,
} from '@repo/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PinoLoggerService } from '../../src/common/logging/pino-logger.service';
import { NodeExecutionError } from '../../src/modules/execution-engine/errors/node-execution.error';
import type {
  INodeExecutor,
  NodeExecutionContext,
} from '../../src/modules/execution-engine/interfaces/node-executor.interface';
import { GraphValidatorService } from '../../src/modules/execution-engine/services/graph-validator.service';
import { ExpressionResolverService } from '../../src/modules/execution-engine/services/expression-resolver.service';
import { InputResolverService } from '../../src/modules/execution-engine/services/input-resolver.service';
import { NodeLoggerFactory } from '../../src/modules/execution-engine/services/node-logger.factory';
import { NodeRegistryService } from '../../src/modules/execution-engine/services/node-registry.service';
import { WorkflowExecutorService } from '../../src/modules/execution-engine/services/workflow-executor.service';
import { LogOutputExecutor } from '../../src/modules/execution-engine/nodes/log-output.executor';
import { SetDataExecutor } from '../../src/modules/execution-engine/nodes/set-data.executor';
import { WebhookTriggerExecutor } from '../../src/modules/execution-engine/nodes/webhook-trigger.executor';
import { ScheduleTriggerExecutor } from '../../src/modules/execution-engine/nodes/schedule-trigger.executor';

/**
 * Engine behaviour: activation, error policies, retries, timeouts and events.
 *
 * The real validator, input resolver and expression resolver are used — only persistence,
 * the event transport and the credential store are substituted. A "scripted" executor is
 * injected in place of Set Data so a test can make a node fail, hang, or fail-then-succeed
 * without needing a network or a sandbox.
 */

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

/** Stands in for Set Data so behaviour can be scripted per test. */
class ScriptedExecutor implements INodeExecutor {
  readonly type = NODE_TYPES.SET_DATA;
  calls = 0;

  constructor(
    private readonly behaviour: (
      call: number,
      context: NodeExecutionContext,
    ) => Promise<NodeExecutionResult>,
  ) {}

  execute(context: NodeExecutionContext): Promise<NodeExecutionResult> {
    this.calls += 1;
    return this.behaviour(this.calls, context);
  }
}

interface Harness {
  executor: WorkflowExecutorService;
  events: ExecutionEvent[];
  rows: Map<string, Record<string, unknown>>;
}

function harness(scripted?: INodeExecutor): Harness {
  const executors: INodeExecutor[] = [
    new WebhookTriggerExecutor(),
    new ScheduleTriggerExecutor(),
    new LogOutputExecutor(),
    scripted ?? new SetDataExecutor(),
  ];

  const registry = new NodeRegistryService(executors);
  const validator = new GraphValidatorService(registry);

  const events: ExecutionEvent[] = [];
  const rows = new Map<string, Record<string, unknown>>();

  const executions = {
    markRunning: (id: string, attempt: number) => {
      rows.set(id, { ...(rows.get(id) ?? {}), status: 'RUNNING', attempts: attempt });
      return Promise.resolve(rows.get(id));
    },
    saveNodeResults: (id: string, nodeResults: unknown) => {
      rows.set(id, { ...(rows.get(id) ?? {}), nodeResults });
      return Promise.resolve();
    },
    finish: (id: string, params: Record<string, unknown>) => {
      rows.set(id, { ...(rows.get(id) ?? {}), ...params, finishedAt: new Date() });
      return Promise.resolve(rows.get(id));
    },
    toDto: (row: Record<string, unknown>) => row,
  } as never;

  const credentialsFactory = {
    forOrganization: () => ({
      resolve: () => Promise.reject(new Error('no credentials in this test')),
    }),
  };

  const executor = new WorkflowExecutorService(
    validator,
    registry,
    new InputResolverService(),
    new ExpressionResolverService(),
    new NodeLoggerFactory(new PinoLoggerService()),
    credentialsFactory,
    executions,
    { publish: (event: ExecutionEvent) => events.push(event) },
  );

  return { executor, events, rows };
}

async function run(
  h: Harness,
  nodes: WorkflowNode[],
  edges: WorkflowEdge[],
  options: { input?: Record<string, unknown>; triggerNodeId?: string | null } = {},
): Promise<Record<string, unknown>> {
  h.rows.set('exec-1', { id: 'exec-1' });

  return (await h.executor.execute({
    executionId: 'exec-1',
    workflow: {
      id: 'wf-1',
      name: 'Test workflow',
      organizationId: 'org-1',
      nodes,
      edges,
    },
    input: options.input ?? {},
    attempt: 1,
    triggerNodeId: options.triggerNodeId ?? null,
  })) as unknown as Record<string, unknown>;
}

function statusOf(result: Record<string, unknown>): string {
  return result.status as string;
}

function nodeResults(result: Record<string, unknown>): Record<string, { status: string; output?: { json: Record<string, unknown> }; error?: { message: string; code?: string }; attempts: number }> {
  return result.nodeResults as never;
}

const trigger = node('t', NODE_TYPES.WEBHOOK_TRIGGER, 'Webhook Trigger');

beforeEach(() => {
  vi.useRealTimers();
});

describe('happy path', () => {
  it('runs nodes in topological order and finishes SUCCESS', async () => {
    const h = harness();
    const result = await run(
      h,
      [
        trigger,
        node('s', NODE_TYPES.SET_DATA, 'Set Data', {
          fields: [{ key: 'email', value: '{{ $node["Webhook Trigger"].json.email }}' }],
        }),
        node('l', NODE_TYPES.LOG_OUTPUT, 'Log Output'),
      ],
      [edge('e1', 't', 's'), edge('e2', 's', 'l')],
      { input: { email: 'a@b.com' } },
    );

    expect(statusOf(result)).toBe('SUCCESS');
    expect(Object.keys(nodeResults(result))).toEqual(['t', 's', 'l']);
    expect(nodeResults(result).s?.output?.json).toEqual({ email: 'a@b.com' });
  });

  it('emits the full event sequence', async () => {
    const h = harness();
    await run(h, [trigger], []);

    expect(h.events.map((event) => event.type)).toEqual([
      EXECUTION_EVENT_TYPES.EXECUTION_STARTED,
      EXECUTION_EVENT_TYPES.NODE_STARTED,
      EXECUTION_EVENT_TYPES.NODE_SUCCEEDED,
      EXECUTION_EVENT_TYPES.EXECUTION_FINISHED,
    ]);
  });

  it('redacts secrets before persisting a node result', async () => {
    const h = harness();
    const result = await run(h, [trigger], [], { input: { apiKey: 'super-secret' } });

    expect(nodeResults(result).t?.output?.json.apiKey).toBe('[REDACTED]');
    expect(JSON.stringify(result)).not.toContain('super-secret');
  });

  it('records an attempt count and a duration per node', async () => {
    const h = harness();
    const result = await run(h, [trigger], []);

    expect(nodeResults(result).t?.attempts).toBe(1);
    expect(typeof (nodeResults(result).t as unknown as { durationMs: number }).durationMs).toBe(
      'number',
    );
  });

  it('records an ERROR execution when the graph is invalid, without running anything', async () => {
    const h = harness();
    // A trigger-less graph: the API rejects this before creating a row, but the worker must
    // still cope, because the graph can change between enqueue and execution.
    const result = await run(h, [node('s', NODE_TYPES.SET_DATA, 'Set Data', { fields: [] })], []);

    expect(statusOf(result)).toBe('ERROR');
    expect((result.error as { code: string }).code).toBe('WORKFLOW_VALIDATION_FAILED');
    expect(h.events.map((event) => event.type)).toEqual([
      EXECUTION_EVENT_TYPES.EXECUTION_FINISHED,
    ]);
  });
});

describe('error policy: stop (default)', () => {
  it('fails the execution and skips everything downstream', async () => {
    const h = harness(
      new ScriptedExecutor(() =>
        Promise.reject(new NodeExecutionError('boom', { code: 'TEST_FAIL' })),
      ),
    );

    const result = await run(
      h,
      [
        trigger,
        node('s', NODE_TYPES.SET_DATA, 'Failing', { fields: [] }),
        node('l', NODE_TYPES.LOG_OUTPUT, 'Log Output'),
      ],
      [edge('e1', 't', 's'), edge('e2', 's', 'l')],
    );

    expect(statusOf(result)).toBe('ERROR');
    expect(nodeResults(result).s?.status).toBe('ERROR');
    expect(nodeResults(result).l).toBeUndefined();
    expect((result.error as { code: string }).code).toBe('TEST_FAIL');
  });
});

describe('error policy: continue', () => {
  it('finishes SUCCESS and passes the error downstream as data', async () => {
    const h = harness(
      new ScriptedExecutor(() =>
        Promise.reject(new NodeExecutionError('kaboom', { code: 'TEST_FAIL' })),
      ),
    );

    const result = await run(
      h,
      [
        trigger,
        node(
          's',
          NODE_TYPES.SET_DATA,
          'Failing',
          { fields: [] },
          { timeoutMs: 5_000, maxAttempts: 1, backoffMs: 100, onError: 'continue' },
        ),
        node('l', NODE_TYPES.LOG_OUTPUT, 'Log Output'),
      ],
      [edge('e1', 't', 's'), edge('e2', 's', 'l')],
    );

    // The run did what its author designed, so the execution is a success; the node record
    // is the record of what happened.
    expect(statusOf(result)).toBe('SUCCESS');
    expect(nodeResults(result).s?.status).toBe('ERROR');
    expect(nodeResults(result).l?.status).toBe('SUCCESS');
    expect(nodeResults(result).l?.output?.json.error).toMatchObject({
      message: 'kaboom',
      code: 'TEST_FAIL',
    });
  });
});

describe('error policy: errorBranch', () => {
  const failing = () =>
    new ScriptedExecutor(() =>
      Promise.reject(new NodeExecutionError('branch me', { code: 'TEST_FAIL' })),
    );

  const graph = (): { nodes: WorkflowNode[]; edges: WorkflowEdge[] } => ({
    nodes: [
      trigger,
      node(
        's',
        NODE_TYPES.SET_DATA,
        'Failing',
        { fields: [] },
        { timeoutMs: 5_000, maxAttempts: 1, backoffMs: 100, onError: 'errorBranch' },
      ),
      node('main', NODE_TYPES.LOG_OUTPUT, 'Main Path'),
      node('handler', NODE_TYPES.LOG_OUTPUT, 'Error Handler'),
    ],
    edges: [
      edge('e1', 't', 's'),
      edge('e2', 's', 'main', 'main'),
      edge('e3', 's', 'handler', 'error'),
    ],
  });

  it('routes to the error output and skips the main branch', async () => {
    const h = harness(failing());
    const { nodes, edges } = graph();
    const result = await run(h, nodes, edges);

    expect(statusOf(result)).toBe('SUCCESS');
    expect(nodeResults(result).s?.status).toBe('ERROR');
    expect(nodeResults(result).handler?.status).toBe('SUCCESS');
    expect(nodeResults(result).main?.status).toBe('SKIPPED');
  });

  it('gives the handler the error and the failing node input as data', async () => {
    const h = harness(failing());
    const { nodes, edges } = graph();
    const result = await run(h, nodes, edges, { input: { lead: 'john' } });

    expect(nodeResults(result).handler?.output?.json.error).toMatchObject({
      message: 'branch me',
      nodeName: 'Failing',
    });
    expect(nodeResults(result).handler?.output?.json.input).toEqual({ lead: 'john' });
  });

  it('explains why a node was skipped', async () => {
    const h = harness(failing());
    const { nodes, edges } = graph();
    const result = await run(h, nodes, edges);

    expect(nodeResults(result).main?.error?.message).toMatch(/branch was not taken/);
  });

  it('emits node.skipped for the untaken branch', async () => {
    const h = harness(failing());
    const { nodes, edges } = graph();
    await run(h, nodes, edges);

    const skipped = h.events.filter(
      (event) => event.type === EXECUTION_EVENT_TYPES.NODE_SKIPPED,
    );
    expect(skipped).toHaveLength(1);
  });

  it('ends the branch quietly when nothing is wired to the error port', async () => {
    const h = harness(failing());
    const result = await run(
      h,
      [
        trigger,
        node(
          's',
          NODE_TYPES.SET_DATA,
          'Failing',
          { fields: [] },
          { timeoutMs: 5_000, maxAttempts: 1, backoffMs: 100, onError: 'errorBranch' },
        ),
        node('main', NODE_TYPES.LOG_OUTPUT, 'Main Path'),
      ],
      [edge('e1', 't', 's'), edge('e2', 's', 'main', 'main')],
    );

    expect(statusOf(result)).toBe('SUCCESS');
    expect(nodeResults(result).main?.status).toBe('SKIPPED');
  });
});

describe('retries', () => {
  it('retries a retryable failure and reports the attempt count', async () => {
    const scripted = new ScriptedExecutor((call) => {
      if (call < 3) {
        return Promise.reject(
          new NodeExecutionError('transient', { code: 'TEST_TRANSIENT', retryable: true }),
        );
      }
      return Promise.resolve({ output: createNodeData({ ok: true }) });
    });

    const h = harness(scripted);
    const startedAt = Date.now();
    const result = await run(
      h,
      [
        trigger,
        node(
          's',
          NODE_TYPES.SET_DATA,
          'Flaky',
          { fields: [] },
          { timeoutMs: 5_000, maxAttempts: 3, backoffMs: 100, onError: 'stop' },
        ),
      ],
      [edge('e1', 't', 's')],
    );

    expect(statusOf(result)).toBe('SUCCESS');
    expect(scripted.calls).toBe(3);
    expect(nodeResults(result).s?.attempts).toBe(3);
    // Exponential backoff: 100ms then 200ms.
    expect(Date.now() - startedAt).toBeGreaterThanOrEqual(300);
  });

  it('emits node.started for every attempt', async () => {
    const scripted = new ScriptedExecutor((call) =>
      call < 2
        ? Promise.reject(new NodeExecutionError('t', { retryable: true }))
        : Promise.resolve({ output: createNodeData({}) }),
    );

    const h = harness(scripted);
    await run(
      h,
      [
        trigger,
        node(
          's',
          NODE_TYPES.SET_DATA,
          'Flaky',
          { fields: [] },
          { timeoutMs: 5_000, maxAttempts: 2, backoffMs: 100, onError: 'stop' },
        ),
      ],
      [edge('e1', 't', 's')],
    );

    const started = h.events.filter(
      (event) => event.type === EXECUTION_EVENT_TYPES.NODE_STARTED && event.nodeId === 's',
    );
    expect(started).toHaveLength(2);
  });

  it('does not retry a non-retryable failure', async () => {
    const scripted = new ScriptedExecutor(() =>
      Promise.reject(new NodeExecutionError('permanent', { code: 'TEST_PERMANENT' })),
    );

    const h = harness(scripted);
    const result = await run(
      h,
      [
        trigger,
        node(
          's',
          NODE_TYPES.SET_DATA,
          'Broken',
          { fields: [] },
          { timeoutMs: 5_000, maxAttempts: 3, backoffMs: 100, onError: 'stop' },
        ),
      ],
      [edge('e1', 't', 's')],
    );

    expect(scripted.calls).toBe(1);
    expect(nodeResults(result).s?.attempts).toBe(1);
    expect(statusOf(result)).toBe('ERROR');
  });

  it('gives up after maxAttempts and reports the last error', async () => {
    const scripted = new ScriptedExecutor(() =>
      Promise.reject(new NodeExecutionError('always', { retryable: true })),
    );

    const h = harness(scripted);
    const result = await run(
      h,
      [
        trigger,
        node(
          's',
          NODE_TYPES.SET_DATA,
          'Always',
          { fields: [] },
          { timeoutMs: 5_000, maxAttempts: 2, backoffMs: 100, onError: 'stop' },
        ),
      ],
      [edge('e1', 't', 's')],
    );

    expect(scripted.calls).toBe(2);
    expect(nodeResults(result).s?.attempts).toBe(2);
    expect(statusOf(result)).toBe('ERROR');
  });
});

describe('per-node timeout', () => {
  it('fails a node that exceeds its deadline, and aborts its signal', async () => {
    let aborted = false;
    const scripted = new ScriptedExecutor((_call, context) => {
      context.signal?.addEventListener('abort', () => {
        aborted = true;
      });
      return new Promise((resolve) => {
        setTimeout(() => resolve({ output: createNodeData({}) }), 5_000);
      });
    });

    const h = harness(scripted);
    const startedAt = Date.now();
    const result = await run(
      h,
      [
        trigger,
        node(
          's',
          NODE_TYPES.SET_DATA,
          'Slow',
          { fields: [] },
          { timeoutMs: 200, maxAttempts: 1, backoffMs: 100, onError: 'stop' },
        ),
      ],
      [edge('e1', 't', 's')],
    );

    expect(statusOf(result)).toBe('ERROR');
    expect(nodeResults(result).s?.error?.code).toBe('NODE_TIMEOUT');
    expect(nodeResults(result).s?.error?.message).toMatch(/exceeded its 200ms timeout/);
    expect(Date.now() - startedAt).toBeLessThan(2_000);
    expect(aborted).toBe(true);
  });

  it('treats a timeout as retryable', async () => {
    const scripted = new ScriptedExecutor((call) =>
      call === 1
        ? new Promise((resolve) => setTimeout(() => resolve({ output: createNodeData({}) }), 5_000))
        : Promise.resolve({ output: createNodeData({ recovered: true }) }),
    );

    const h = harness(scripted);
    const result = await run(
      h,
      [
        trigger,
        node(
          's',
          NODE_TYPES.SET_DATA,
          'Slow then fast',
          { fields: [] },
          { timeoutMs: 200, maxAttempts: 2, backoffMs: 100, onError: 'stop' },
        ),
      ],
      [edge('e1', 't', 's')],
    );

    expect(statusOf(result)).toBe('SUCCESS');
    expect(nodeResults(result).s?.output?.json).toEqual({ recovered: true });
  });
});

describe('output validation', () => {
  it('rejects an executor that returns the wrong shape', async () => {
    const scripted = new ScriptedExecutor(
      () => Promise.resolve({ output: 'not node data' } as unknown as NodeExecutionResult),
    );

    const h = harness(scripted);
    const result = await run(
      h,
      [trigger, node('s', NODE_TYPES.SET_DATA, 'Bad', { fields: [] })],
      [edge('e1', 't', 's')],
    );

    expect(nodeResults(result).s?.error?.code).toBe('INVALID_NODE_OUTPUT');
  });
});

describe('trigger activation', () => {
  const twoTriggers = (): { nodes: WorkflowNode[]; edges: WorkflowEdge[] } => ({
    nodes: [
      trigger,
      node('cron', NODE_TYPES.SCHEDULE_TRIGGER, 'Schedule Trigger', {
        cron: '0 9 * * *',
        timezone: 'UTC',
        active: false,
      }),
      node('fromHook', NODE_TYPES.LOG_OUTPUT, 'From Hook'),
      node('fromCron', NODE_TYPES.LOG_OUTPUT, 'From Cron'),
    ],
    edges: [edge('e1', 't', 'fromHook'), edge('e2', 'cron', 'fromCron')],
  });

  it('activates only the named trigger', async () => {
    const h = harness();
    const { nodes, edges } = twoTriggers();
    const result = await run(h, nodes, edges, { triggerNodeId: 't' });

    expect(nodeResults(result).t?.status).toBe('SUCCESS');
    expect(nodeResults(result).fromHook?.status).toBe('SUCCESS');
    expect(nodeResults(result).cron?.status).toBe('SKIPPED');
    expect(nodeResults(result).fromCron?.status).toBe('SKIPPED');
  });

  it('says why the other trigger was skipped', async () => {
    const h = harness();
    const { nodes, edges } = twoTriggers();
    const result = await run(h, nodes, edges, { triggerNodeId: 't' });

    expect(nodeResults(result).cron?.error?.message).toMatch(/Another trigger/);
  });

  it('activates every trigger on a manual run', async () => {
    const h = harness();
    const { nodes, edges } = twoTriggers();
    const result = await run(h, nodes, edges, { triggerNodeId: null });

    expect(nodeResults(result).fromHook?.status).toBe('SUCCESS');
    expect(nodeResults(result).fromCron?.status).toBe('SUCCESS');
  });
});
