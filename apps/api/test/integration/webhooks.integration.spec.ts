import {
  DEFAULT_PORT_ID,
  EXECUTION_STATUS,
  NODE_TYPES,
  WEBHOOK_MODES,
  webhookPath,
  type WorkflowEdge,
  type WorkflowNode,
} from '@repo/shared';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  createTestApp,
  integrationEnabled,
  suite,
  type TestContext,
  type TestUser,
} from '../helpers/test-app';

/**
 * The public webhook endpoints.
 *
 * These are the only unauthenticated routes in the API, which makes them the ones worth
 * testing hardest: the tenant comes from the workflow row (never the request), the checks
 * happen before an execution is created, and every rejection has to be a specific 4xx
 * rather than a queued run that fails later.
 */
describe.skipIf(!integrationEnabled)(suite('public webhooks'), () => {
  let context: TestContext;
  let owner: TestUser;

  beforeAll(async () => {
    context = await createTestApp();
  }, 60_000);

  afterAll(async () => {
    await context?.close();
  });

  beforeEach(async () => {
    await context.reset();
    owner = await context.createUser();
  });

  const api = () => request(context.app.getHttpServer());

  const graph = (
    config: Record<string, unknown> = {},
  ): { nodes: WorkflowNode[]; edges: WorkflowEdge[] } => ({
    nodes: [
      {
        id: 'hook',
        type: NODE_TYPES.WEBHOOK_TRIGGER,
        position: { x: 0, y: 0 },
        data: { label: 'Webhook Trigger', config },
      },
      {
        id: 'log',
        type: NODE_TYPES.LOG_OUTPUT,
        position: { x: 280, y: 0 },
        data: { label: 'Log Output', config: {} },
      },
    ] as WorkflowNode[],
    edges: [
      {
        id: 'e1',
        source: 'hook',
        target: 'log',
        sourceHandle: DEFAULT_PORT_ID,
        targetHandle: DEFAULT_PORT_ID,
      },
    ],
  });

  const createWorkflow = async (config: Record<string, unknown> = {}): Promise<string> => {
    const response = await api()
      .post('/workflows')
      .set('authorization', owner.authorization)
      .send({ name: 'Hooked', ...graph(config) })
      .expect(201);
    return response.body.id as string;
  };

  const productionUrl = (workflowId: string): string =>
    webhookPath(workflowId, 'hook', WEBHOOK_MODES.PRODUCTION);
  const testUrl = (workflowId: string): string =>
    webhookPath(workflowId, 'hook', WEBHOOK_MODES.TEST);

  describe('production endpoint', () => {
    it('accepts a call with 202 and an execution id', async () => {
      const workflowId = await createWorkflow();

      const response = await api()
        .post(productionUrl(workflowId))
        .send({ email: 'lead@example.com' })
        .expect(202);

      expect(response.body.accepted).toBe(true);
      expect(response.body.executionId).toBeTruthy();
      expect(response.body.mode).toBe('production');
    });

    it('needs no authentication at all', async () => {
      const workflowId = await createWorkflow();

      // No Authorization header: that is the point of a webhook.
      await api().post(productionUrl(workflowId)).send({ ok: true }).expect(202);
    });

    it('queues the run against the workflow owner organization', async () => {
      const workflowId = await createWorkflow();
      const response = await api()
        .post(productionUrl(workflowId))
        .send({ email: 'lead@example.com' })
        .expect(202);

      // The tenant comes from the workflow row, so the owner can see the run.
      const execution = await api()
        .get(`/executions/${response.body.executionId}`)
        .set('authorization', owner.authorization)
        .expect(200);

      expect(execution.body.status).toBe(EXECUTION_STATUS.PENDING);
      expect(execution.body.workflowId).toBe(workflowId);
    });

    it('rejects the wrong HTTP method with 405', async () => {
      const workflowId = await createWorkflow({ httpMethod: 'POST' });

      await api().get(productionUrl(workflowId)).expect(405);
    });

    it('honours a GET-only webhook', async () => {
      const workflowId = await createWorkflow({ httpMethod: 'GET' });

      await api().get(`${productionUrl(workflowId)}?email=lead@example.com`).expect(202);
      await api().post(productionUrl(workflowId)).send({}).expect(405);
    });

    it('returns 404 for an unknown workflow', async () => {
      await api().post('/webhook/wf_does_not_exist/hook').send({}).expect(404);
    });

    it('gives the same 400 for a missing node and for a non-webhook node', async () => {
      /*
       * Deliberately not a 404 that distinguishes them: identical responses mean a probe
       * cannot enumerate which node ids exist inside someone else's workflow.
       */
      const workflowId = await createWorkflow();

      const missing = await api()
        .post(webhookPath(workflowId, 'nope', WEBHOOK_MODES.PRODUCTION))
        .send({})
        .expect(400);
      const wrongType = await api()
        .post(webhookPath(workflowId, 'log', WEBHOOK_MODES.PRODUCTION))
        .send({})
        .expect(400);

      expect(wrongType.body.message).toBe(missing.body.message);
    });
  });

  describe('payload validation', () => {
    const validated = {
      validationMode: 'fields',
      fields: [
        { name: 'email', type: 'string', required: true },
        { name: 'score', type: 'number', required: false },
      ],
    };

    it('rejects a payload missing a required field before creating a run', async () => {
      const workflowId = await createWorkflow(validated);

      const response = await api().post(productionUrl(workflowId)).send({ score: 5 }).expect(400);

      expect(JSON.stringify(response.body)).toMatch(/email/);

      // Nothing was queued: a rejected call must not leave a failed run to debug.
      const history = await api()
        .get(`/workflows/${workflowId}/executions`)
        .set('authorization', owner.authorization)
        .expect(200);
      expect(history.body.total).toBe(0);
    });

    it('rejects a field of the wrong type', async () => {
      const workflowId = await createWorkflow(validated);

      await api()
        .post(productionUrl(workflowId))
        .send({ email: 'a@b.com', score: 'high' })
        .expect(400);
    });

    it('accepts extra fields a caller adds', async () => {
      const workflowId = await createWorkflow(validated);

      await api()
        .post(productionUrl(workflowId))
        .send({ email: 'a@b.com', utm_source: 'ads' })
        .expect(202);
    });
  });

  describe('test endpoint', () => {
    it('refuses a call when the test URL is not armed', async () => {
      const workflowId = await createWorkflow();

      const response = await api().post(testUrl(workflowId)).send({ ok: true }).expect(409);

      expect(JSON.stringify(response.body)).toMatch(/Listen for test event/);
    });

    it('accepts one call after the editor arms it, then disarms itself', async () => {
      const workflowId = await createWorkflow();

      await api()
        .post(`/workflows/${workflowId}/nodes/hook/webhook-test`)
        .set('authorization', owner.authorization)
        .expect(201);

      await api().post(testUrl(workflowId)).send({ ok: true }).expect(202);
      // Single-use: a second call is not silently accepted.
      await api().post(testUrl(workflowId)).send({ ok: true }).expect(409);
    });

    it('lets the editor cancel an armed test', async () => {
      const workflowId = await createWorkflow();

      await api()
        .post(`/workflows/${workflowId}/nodes/hook/webhook-test`)
        .set('authorization', owner.authorization)
        .expect(201);
      await api()
        .post(`/workflows/${workflowId}/nodes/hook/webhook-test/cancel`)
        .set('authorization', owner.authorization)
        .expect(204);

      await api().post(testUrl(workflowId)).send({ ok: true }).expect(409);
    });

    it('will not let another organization arm a test on this workflow', async () => {
      const workflowId = await createWorkflow();
      const stranger = await context.createUser();

      await api()
        .post(`/workflows/${workflowId}/nodes/hook/webhook-test`)
        .set('authorization', stranger.authorization)
        .expect(404);
    });
  });

  describe('discovery', () => {
    it('reports the production and test paths the API actually serves', async () => {
      const workflowId = await createWorkflow();

      const response = await api()
        .get(`/workflows/${workflowId}/webhooks`)
        .set('authorization', owner.authorization)
        .expect(200);

      expect(response.body).toHaveLength(1);
      expect(response.body[0].productionPath).toBe(productionUrl(workflowId));
      expect(response.body[0].testPath).toBe(testUrl(workflowId));

      // And the advertised path works.
      await api().post(response.body[0].productionPath).send({}).expect(202);
    });
  });
});
