import { ORG_ROLES } from '@repo/shared';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { sampleGraph } from '../helpers/graph';
import {
  createTestApp,
  integrationEnabled,
  suite,
  type TestContext,
} from '../helpers/test-app';

/**
 * Sign-up, sign-in and the tenant boundary.
 *
 * The assertions that matter most are the negative ones: a wrong password and an unknown
 * account must be indistinguishable, no response may ever contain a password hash, and a
 * token minted for one organization must be useless against another.
 */
describe.skipIf(!integrationEnabled)(suite('auth and multi-tenancy'), () => {
  let context: TestContext;

  beforeAll(async () => {
    context = await createTestApp();
  }, 60_000);

  afterAll(async () => {
    await context?.close();
  });

  beforeEach(async () => {
    await context.reset();
  });

  const api = () => request(context.app.getHttpServer());

  const credentials = {
    email: 'ada@example.test',
    password: 'a-long-enough-password',
    name: 'Ada Lovelace',
  };

  describe('registration', () => {
    it('creates the user, an organization and an owner membership', async () => {
      const response = await api()
        .post('/auth/register')
        .send({ ...credentials, organizationName: 'Acme Automations' })
        .expect(201);

      expect(response.body.user.email).toBe(credentials.email);
      expect(response.body.organization.name).toBe('Acme Automations');
      expect(response.body.organization.slug).toBe('acme-automations');
      expect(response.body.role).toBe(ORG_ROLES.OWNER);
    });

    it('names the workspace after the user when none is given', async () => {
      const response = await api().post('/auth/register').send(credentials).expect(201);

      expect(response.body.organization.name).toBe("Ada Lovelace's workspace");
    });

    it('never returns a password or a hash', async () => {
      const response = await api().post('/auth/register').send(credentials).expect(201);

      const serialized = JSON.stringify(response.body);
      expect(serialized).not.toContain(credentials.password);
      expect(serialized).not.toContain('passwordHash');
      expect(serialized).not.toContain('scrypt$');
    });

    it('rejects a duplicate email with 409', async () => {
      await api().post('/auth/register').send(credentials).expect(201);

      await api().post('/auth/register').send(credentials).expect(409);
    });

    it('rejects a weak password and a malformed email', async () => {
      await api()
        .post('/auth/register')
        .send({ ...credentials, password: 'short' })
        .expect(400);
      await api()
        .post('/auth/register')
        .send({ ...credentials, email: 'not-an-email' })
        .expect(400);
    });

    it('gives two registrations distinct slugs when the names collide', async () => {
      const first = await api()
        .post('/auth/register')
        .send({ ...credentials, organizationName: 'Acme' })
        .expect(201);
      const second = await api()
        .post('/auth/register')
        .send({
          email: 'grace@example.test',
          password: 'a-long-enough-password',
          name: 'Grace Hopper',
          organizationName: 'Acme',
        })
        .expect(201);

      expect(second.body.organization.slug).not.toBe(first.body.organization.slug);
    });
  });

  describe('sign-in', () => {
    beforeEach(async () => {
      await api().post('/auth/register').send(credentials).expect(201);
    });

    it('accepts the right password', async () => {
      const response = await api()
        .post('/auth/login')
        .send({ email: credentials.email, password: credentials.password })
        .expect(200);

      expect(response.body.user.email).toBe(credentials.email);
      expect(response.body.role).toBe(ORG_ROLES.OWNER);
    });

    it('gives the same 401 for a wrong password and an unknown account', async () => {
      const wrongPassword = await api()
        .post('/auth/login')
        .send({ email: credentials.email, password: 'wrong-password-entirely' })
        .expect(401);
      const unknownAccount = await api()
        .post('/auth/login')
        .send({ email: 'nobody@example.test', password: credentials.password })
        .expect(401);

      // Distinguishable responses would turn the login form into an account enumerator.
      expect(unknownAccount.body.message).toBe(wrongPassword.body.message);
    });

    it('issues a working bearer token', async () => {
      const issued = await api()
        .post('/auth/token')
        .send({ email: credentials.email, password: credentials.password })
        .expect(201);

      expect(issued.body.token.split('.')).toHaveLength(3);

      const me = await api()
        .get('/auth/me')
        .set('authorization', `Bearer ${issued.body.token}`)
        .expect(200);

      expect(me.body.user.email).toBe(credentials.email);
    });

    it('will not issue a token for a wrong password', async () => {
      await api()
        .post('/auth/token')
        .send({ email: credentials.email, password: 'nope-nope-nope' })
        .expect(401);
    });
  });

  describe('/auth/me', () => {
    it('requires a session', async () => {
      await api().get('/auth/me').expect(401);
    });

    it('reflects a role change without re-signing in', async () => {
      const owner = await context.createUser({ role: ORG_ROLES.OWNER });

      await (
        context.prisma as unknown as {
          membership: { updateMany: (args: unknown) => Promise<unknown> };
        }
      ).membership.updateMany({
        where: { userId: owner.userId },
        data: { role: ORG_ROLES.VIEWER },
      });

      const me = await api()
        .get('/auth/me')
        .set('authorization', owner.authorization)
        .expect(200);

      // The token still says owner; the session is re-read from the database.
      expect(me.body.role).toBe(ORG_ROLES.VIEWER);
    });

    it('rejects a token whose membership was removed', async () => {
      const user = await context.createUser();
      await (
        context.prisma as unknown as {
          membership: { deleteMany: (args: unknown) => Promise<unknown> };
        }
      ).membership.deleteMany({ where: { userId: user.userId } });

      await api().get('/auth/me').set('authorization', user.authorization).expect(401);
    });
  });

  describe('tenant boundary', () => {
    it('scopes every list to the caller organization', async () => {
      const first = await context.createUser();
      const second = await context.createUser();

      await api()
        .post('/workflows')
        .set('authorization', first.authorization)
        .send({ name: 'First org workflow', ...sampleGraph() })
        .expect(201);

      const listedBySecond = await api()
        .get('/workflows')
        .set('authorization', second.authorization)
        .expect(200);

      expect(listedBySecond.body).toEqual([]);
    });

    it('does not let a token from one organization act on another', async () => {
      const first = await context.createUser();
      const second = await context.createUser();

      const created = await api()
        .post('/workflows')
        .set('authorization', first.authorization)
        .send({ name: 'Private', ...sampleGraph() })
        .expect(201);

      await api()
        .get(`/workflows/${created.body.id}`)
        .set('authorization', second.authorization)
        .expect(404);
    });
  });
});
