import { EXECUTION_STATUS, ORG_ROLES } from '@repo/shared';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { graphWithoutTrigger, sampleGraph } from '../helpers/graph';
import {
  createTestApp,
  integrationEnabled,
  suite,
  type TestContext,
  type TestUser,
} from '../helpers/test-app';

/**
 * Workflow CRUD, validation and launching, through the real HTTP stack.
 *
 * The tenancy assertions are the important ones: they are the only place that proves the
 * `organizationId` argument is actually threaded through every query rather than most of
 * them.
 */
describe.skipIf(!integrationEnabled)(suite('workflows API'), () => {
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
    owner = await context.createUser({ role: ORG_ROLES.OWNER });
  });

  const api = () => request(context.app.getHttpServer());

  const createWorkflow = async (
    user: TestUser = owner,
    body: Record<string, unknown> = {},
  ): Promise<Record<string, unknown>> => {
    const response = await api()
      .post('/workflows')
      .set('authorization', user.authorization)
      .send({ name: 'Integration workflow', ...sampleGraph(), ...body })
      .expect(201);
    return response.body as Record<string, unknown>;
  };

  describe('authentication', () => {
    it('rejects an unauthenticated request', async () => {
      await api().get('/workflows').expect(401);
    });

    it('rejects a bogus token', async () => {
      await api()
        .get('/workflows')
        .set('authorization', 'Bearer not.a.jwt')
        .expect(401);
    });

    it('rejects a token signed with a different secret', async () => {
      // A three-part token with a valid shape but the wrong signature.
      const forged =
        'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1MSIsImVtYWlsIjoiYUBiLmNvbSIsIm5hbWUiOiJBIiwib3JnSWQ' +
        'iOiJvMSIsIm9yZ05hbWUiOiJPIiwicm9sZSI6Im93bmVyIiwiZXhwIjo5OTk5OTk5OTk5fQ.wrongsignature';
      await api().get('/workflows').set('authorization', `Bearer ${forged}`).expect(401);
    });
  });

  describe('create', () => {
    it('persists a workflow and returns it', async () => {
      const body = await createWorkflow();

      expect(body.id).toBeTruthy();
      expect(body.name).toBe('Integration workflow');
      expect((body.nodes as unknown[]).length).toBe(3);
      expect((body.edges as unknown[]).length).toBe(2);
    });

    it('rejects an empty name', async () => {
      await api()
        .post('/workflows')
        .set('authorization', owner.authorization)
        .send({ name: '', ...sampleGraph() })
        .expect(400);
    });

    it('accepts a structurally invalid graph — a draft is allowed to be unfinished', async () => {
      // Validation happens on Run, not on Save: forcing a valid graph on every save would
      // make the editor unusable half-way through building one.
      const response = await api()
        .post('/workflows')
        .set('authorization', owner.authorization)
        .send({ name: 'Draft', ...graphWithoutTrigger() })
        .expect(201);

      expect(response.body.id).toBeTruthy();
    });

    it('refuses an unknown node type', async () => {
      const graph = sampleGraph();
      (graph.nodes[1] as unknown as { type: string }).type = 'evil.node';

      await api()
        .post('/workflows')
        .set('authorization', owner.authorization)
        .send({ name: 'Bad types', ...graph })
        .expect(400);
    });
  });

  describe('read and update', () => {
    it('lists only the caller organization workflows', async () => {
      await createWorkflow();
      const other = await context.createUser();
      await createWorkflow(other, { name: 'Someone else workflow' });

      const response = await api()
        .get('/workflows')
        .set('authorization', owner.authorization)
        .expect(200);

      expect(response.body).toHaveLength(1);
      expect(response.body[0].name).toBe('Integration workflow');
    });

    it('updates name and graph', async () => {
      const created = await createWorkflow();

      const response = await api()
        .put(`/workflows/${created.id}`)
        .set('authorization', owner.authorization)
        .send({ name: 'Renamed', ...sampleGraph() })
        .expect(200);

      expect(response.body.name).toBe('Renamed');
      expect(new Date(response.body.updatedAt).getTime()).toBeGreaterThanOrEqual(
        new Date(created.createdAt as string).getTime(),
      );
    });

    it('returns 404 for an unknown id', async () => {
      await api()
        .get('/workflows/wf_does_not_exist')
        .set('authorization', owner.authorization)
        .expect(404);
    });
  });

  describe('tenant isolation', () => {
    it('hides another organization workflow behind a 404, never a 403', async () => {
      const created = await createWorkflow();
      const stranger = await context.createUser();

      // 403 would confirm the id exists. 404 leaks nothing.
      await api()
        .get(`/workflows/${created.id}`)
        .set('authorization', stranger.authorization)
        .expect(404);
    });

    it('refuses a cross-tenant update, delete and run', async () => {
      const created = await createWorkflow();
      const stranger = await context.createUser();

      await api()
        .put(`/workflows/${created.id}`)
        .set('authorization', stranger.authorization)
        .send({ name: 'Hijacked', ...sampleGraph() })
        .expect(404);
      await api()
        .delete(`/workflows/${created.id}`)
        .set('authorization', stranger.authorization)
        .expect(404);
      await api()
        .post(`/workflows/${created.id}/run`)
        .set('authorization', stranger.authorization)
        .send({ input: {} })
        .expect(404);

      // And the row is untouched.
      const reread = await api()
        .get(`/workflows/${created.id}`)
        .set('authorization', owner.authorization)
        .expect(200);
      expect(reread.body.name).toBe('Integration workflow');
    });
  });

  describe('roles', () => {
    it('lets a viewer in the same organization read but not write', async () => {
      const created = await createWorkflow();
      const viewer = await context.createUser({
        role: ORG_ROLES.VIEWER,
        organizationId: owner.organizationId,
      });

      // Reading is fine — it is the same tenant, so this is a 403 story, not a 404 one.
      await api()
        .get(`/workflows/${created.id}`)
        .set('authorization', viewer.authorization)
        .expect(200);

      await api()
        .put(`/workflows/${created.id}`)
        .set('authorization', viewer.authorization)
        .send({ name: 'Nope', ...sampleGraph() })
        .expect(403);
      await api()
        .post(`/workflows/${created.id}/run`)
        .set('authorization', viewer.authorization)
        .send({ input: {} })
        .expect(403);
      await api()
        .delete(`/workflows/${created.id}`)
        .set('authorization', viewer.authorization)
        .expect(403);
      await api()
        .post('/workflows')
        .set('authorization', viewer.authorization)
        .send({ name: 'Nope', ...sampleGraph() })
        .expect(403);
    });

    it('lets an editor build and run but not delete', async () => {
      const editor = await context.createUser({
        role: ORG_ROLES.EDITOR,
        organizationId: owner.organizationId,
      });
      const created = await createWorkflow(editor, { name: 'Editor workflow' });

      await api()
        .post(`/workflows/${created.id}/run`)
        .set('authorization', editor.authorization)
        .send({ input: {} })
        .expect(201);

      // Deleting is an owner capability, even for the editor who created it.
      await api()
        .delete(`/workflows/${created.id}`)
        .set('authorization', editor.authorization)
        .expect(403);
    });
  });

  describe('run', () => {
    it('validates before accepting, and says what is wrong', async () => {
      const draft = await api()
        .post('/workflows')
        .set('authorization', owner.authorization)
        .send({ name: 'Draft', ...graphWithoutTrigger() })
        .expect(201);

      // 422, not 400: the request is well-formed, the *workflow* is not executable.
      const response = await api()
        .post(`/workflows/${draft.body.id}/run`)
        .set('authorization', owner.authorization)
        .send({ input: {} })
        .expect(422);

      expect(JSON.stringify(response.body)).toMatch(/trigger/i);
    });

    it('queues a PENDING execution and returns its id', async () => {
      const created = await createWorkflow();

      const response = await api()
        .post(`/workflows/${created.id}/run`)
        .set('authorization', owner.authorization)
        .send({ input: { name: 'Ada' } })
        .expect(201);

      const execution = response.body.execution;
      expect(execution.id).toBeTruthy();
      expect(execution.status).toBe(EXECUTION_STATUS.PENDING);
      expect(execution.workflowId).toBe(created.id);
    });

    it('records the run in the workflow history', async () => {
      const created = await createWorkflow();
      await api()
        .post(`/workflows/${created.id}/run`)
        .set('authorization', owner.authorization)
        .send({ input: {} })
        .expect(201);

      const history = await api()
        .get(`/workflows/${created.id}/executions`)
        .set('authorization', owner.authorization)
        .expect(200);

      expect(history.body.items).toHaveLength(1);
      expect(history.body.total).toBe(1);
    });
  });

  describe('export, import and duplicate', () => {
    it('round-trips a workflow through export and import', async () => {
      const created = await createWorkflow();

      const exported = await api()
        .get(`/workflows/${created.id}/export`)
        .set('authorization', owner.authorization)
        .expect(200);

      const imported = await api()
        .post('/workflows/import')
        .set('authorization', owner.authorization)
        .send(exported.body)
        .expect(201);

      expect(imported.body.id).not.toBe(created.id);
      expect((imported.body.nodes as unknown[]).length).toBe(3);
    });

    it('strips credential references on export', async () => {
      const created = await createWorkflow();
      const exported = await api()
        .get(`/workflows/${created.id}/export`)
        .set('authorization', owner.authorization)
        .expect(200);

      // An exported document is meant to be shared; it must not point at an account.
      const serialized = JSON.stringify(exported.body);
      expect(serialized).not.toMatch(/"credentialId"\s*:\s*"/);
    });

    it('duplicates into the same organization with a new id', async () => {
      const created = await createWorkflow();

      const copy = await api()
        .post(`/workflows/${created.id}/duplicate`)
        .set('authorization', owner.authorization)
        .expect(201);

      expect(copy.body.id).not.toBe(created.id);
      expect(copy.body.name).toContain('Integration workflow');
    });
  });

  describe('delete', () => {
    it('removes the workflow', async () => {
      const created = await createWorkflow();

      await api()
        .delete(`/workflows/${created.id}`)
        .set('authorization', owner.authorization)
        .expect(204);
      await api()
        .get(`/workflows/${created.id}`)
        .set('authorization', owner.authorization)
        .expect(404);
    });
  });
});
