import {
  EXECUTION_STATUS,
  NODE_EXECUTION_STATUS,
  TRIGGER_SOURCES,
  type ExecutionDto,
} from '@repo/shared';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { sampleGraph } from '../helpers/graph';
import {
  createTestApp,
  integrationEnabled,
  suite,
  type TestContext,
  type TestUser,
} from '../helpers/test-app';

/**
 * A run, end to end, against a real database.
 *
 * The worker is not running here — that would make the test a race — so the executor is
 * invoked in-process on the queued execution, exactly as the worker's processor does. What
 * this proves that the unit tests cannot: the execution row, its node results and its
 * status all survive the round trip through Prisma and come back out of the HTTP API in the
 * shape the editor reads.
 */
describe.skipIf(!integrationEnabled)(suite('execution persistence'), () => {
  let context: TestContext;
  let owner: TestUser;
  let executor: {
    execute: (params: Record<string, unknown>) => Promise<ExecutionDto>;
  };
  let launcher: { launch: (params: Record<string, unknown>) => Promise<ExecutionDto> };

  beforeAll(async () => {
    context = await createTestApp();

    const { WorkflowExecutorService } = await import(
      '../../src/modules/execution-engine/services/workflow-executor.service'
    );
    const { ExecutionLauncherService } = await import(
      '../../src/modules/launcher/execution-launcher.service'
    );
    executor = context.app.get(WorkflowExecutorService) as never;
    launcher = context.app.get(ExecutionLauncherService) as never;
  }, 60_000);

  afterAll(async () => {
    await context?.close();
  });

  beforeEach(async () => {
    await context.reset();
    owner = await context.createUser();
  });

  const api = () => request(context.app.getHttpServer());

  const createWorkflow = async (): Promise<string> => {
    const response = await api()
      .post('/workflows')
      .set('authorization', owner.authorization)
      .send({ name: 'Runnable', ...sampleGraph() })
      .expect(201);
    return response.body.id as string;
  };

  /** Queues a run and then executes it in-process, the way the worker would. */
  const runToCompletion = async (
    workflowId: string,
    input: Record<string, unknown> = {},
  ): Promise<ExecutionDto> => {
    const queued = await launcher.launch({
      workflowId,
      organizationId: owner.organizationId,
      input,
      source: TRIGGER_SOURCES.MANUAL,
      triggerNodeId: null,
    });

    const graph = sampleGraph();
    return executor.execute({
      executionId: queued.id,
      workflow: {
        id: workflowId,
        name: 'Runnable',
        organizationId: owner.organizationId,
        nodes: graph.nodes,
        edges: graph.edges,
      },
      input,
      attempt: 1,
      triggerNodeId: null,
    });
  };

  it('creates a PENDING execution when the run is queued', async () => {
    const workflowId = await createWorkflow();

    const queued = await launcher.launch({
      workflowId,
      organizationId: owner.organizationId,
      input: {},
      source: TRIGGER_SOURCES.MANUAL,
      triggerNodeId: null,
    });

    expect(queued.status).toBe(EXECUTION_STATUS.PENDING);
    expect(queued.startedAt).toBeNull();
  });

  it('persists a completed run with one result per node', async () => {
    const workflowId = await createWorkflow();

    const finished = await runToCompletion(workflowId, { name: 'Ada' });

    expect(finished.status).toBe(EXECUTION_STATUS.SUCCESS);
    // Set, not sequence: jsonb does not preserve key order. Execution *order* is asserted
    // in the engine unit tests, where it is observable.
    expect(Object.keys(finished.nodeResults ?? {}).sort()).toEqual(['log-1', 'set-1', 'trigger-1']);
    expect(finished.finishedAt).toBeTruthy();
  });

  it('resolves expressions against upstream output', async () => {
    const workflowId = await createWorkflow();

    const finished = await runToCompletion(workflowId, { name: 'Ada' });

    expect(finished.nodeResults?.['set-1']?.output?.json).toEqual({ greeting: 'Hello Ada' });
  });

  it('serves the persisted run over the API, with node results intact', async () => {
    const workflowId = await createWorkflow();
    const finished = await runToCompletion(workflowId, { name: 'Grace' });

    const response = await api()
      .get(`/executions/${finished.id}`)
      .set('authorization', owner.authorization)
      .expect(200);

    expect(response.body.status).toBe(EXECUTION_STATUS.SUCCESS);
    expect(response.body.nodeResults['set-1'].status).toBe(NODE_EXECUTION_STATUS.SUCCESS);
    expect(response.body.nodeResults['set-1'].output.json.greeting).toBe('Hello Grace');
    expect(response.body.nodeResults['log-1'].durationMs).toBeGreaterThanOrEqual(0);
  });

  it('lists runs newest first, with a total', async () => {
    const workflowId = await createWorkflow();
    await runToCompletion(workflowId, { name: 'first' });
    await runToCompletion(workflowId, { name: 'second' });

    const response = await api()
      .get(`/workflows/${workflowId}/executions`)
      .set('authorization', owner.authorization)
      .expect(200);

    expect(response.body.total).toBe(2);
    const [newest, oldest] = response.body.items;
    expect(new Date(newest.queuedAt).getTime()).toBeGreaterThanOrEqual(
      new Date(oldest.queuedAt).getTime(),
    );
    expect(newest.nodeCount).toBe(3);
  });

  it('hides another organization execution behind a 404', async () => {
    const workflowId = await createWorkflow();
    const finished = await runToCompletion(workflowId);
    const stranger = await context.createUser();

    await api()
      .get(`/executions/${finished.id}`)
      .set('authorization', stranger.authorization)
      .expect(404);
  });

  it('records an ERROR execution when the graph became unexecutable after queueing', async () => {
    const workflowId = await createWorkflow();
    const queued = await launcher.launch({
      workflowId,
      organizationId: owner.organizationId,
      input: {},
      source: TRIGGER_SOURCES.MANUAL,
      triggerNodeId: null,
    });

    // The user deleted the trigger between Run and execution. The worker must not execute
    // an unvalidated graph, and must not leave the row PENDING forever either.
    const graph = sampleGraph();
    const finished = await executor.execute({
      executionId: queued.id,
      workflow: {
        id: workflowId,
        name: 'Runnable',
        organizationId: owner.organizationId,
        nodes: graph.nodes.filter((node) => node.id !== 'trigger-1'),
        edges: graph.edges.filter((edge) => edge.source !== 'trigger-1'),
      },
      input: {},
      attempt: 1,
      triggerNodeId: null,
    });

    expect(finished.status).toBe(EXECUTION_STATUS.ERROR);
    expect(finished.error?.code).toBe('WORKFLOW_VALIDATION_FAILED');
  });

  it('does not persist a secret that passed through a node', async () => {
    const workflowId = await createWorkflow();

    const finished = await runToCompletion(workflowId, {
      name: 'Ada',
      apiKey: 'sk-live-should-never-be-stored',
    });

    const stored = await api()
      .get(`/executions/${finished.id}`)
      .set('authorization', owner.authorization)
      .expect(200);

    expect(JSON.stringify(stored.body)).not.toContain('sk-live-should-never-be-stored');
    expect(stored.body.nodeResults['trigger-1'].output.json.apiKey).toBe('[REDACTED]');
  });
});
