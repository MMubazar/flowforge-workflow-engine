import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { ORG_ROLES, type OrgRole } from '@repo/shared';
import { randomUUID } from 'node:crypto';

/**
 * Boots the **real** API against a real Postgres and Redis.
 *
 * Nothing is mocked here on purpose: these tests exist to catch the things unit tests
 * structurally cannot — a wrong Prisma relation, a guard that is registered but not
 * applied, a Zod pipe rejecting a body the UI actually sends, a tenant filter missing
 * from one query out of twelve.
 *
 * They are **opt-in**. Without `TEST_DATABASE_URL` the whole file skips with a message
 * telling you how to run it, because a test suite that silently needs a database is a
 * test suite that silently doesn't run in CI:
 *
 *   TEST_DATABASE_URL=postgresql://... TEST_REDIS_URL=redis://... pnpm test:integration
 *
 * The database must already have the migrations applied (`pnpm db:migrate:deploy` with
 * DATABASE_URL pointed at it). It is truncated between tests, so never point this at a
 * database you care about — the guard below refuses anything not obviously a test target.
 */

export const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;
export const TEST_REDIS_URL = process.env.TEST_REDIS_URL ?? 'redis://127.0.0.1:6379';

export const integrationEnabled = Boolean(TEST_DATABASE_URL);

export const skipReason =
  'set TEST_DATABASE_URL (a throwaway Postgres with migrations applied) to run integration tests';

/**
 * Suite title that explains itself when the suite is skipped. Vitest prints the name of a
 * skipped suite and nothing else, so without this a developer sees "0 tests" and no reason.
 */
export function suite(name: string): string {
  return integrationEnabled ? name : `${name} [skipped: ${skipReason}]`;
}

/** Refuses to truncate anything that does not look like a dedicated test database. */
function assertDisposableDatabase(url: string): void {
  const database = url.split('/').pop()?.split('?')[0] ?? '';
  if (!/test|ci|tmp|throwaway/i.test(database)) {
    throw new Error(
      `Refusing to run integration tests against "${database}": these tests TRUNCATE every ` +
        'table. Name the database so it is obviously disposable (e.g. flowforge_test).',
    );
  }
}

export interface TestUser {
  userId: string;
  email: string;
  organizationId: string;
  organizationName: string;
  role: OrgRole;
  /** Ready-made `Authorization` header value. */
  authorization: string;
}

export interface TestContext {
  app: INestApplication;
  /** The Express instance supertest attaches to. */
  server: unknown;
  prisma: {
    user: { deleteMany: (args?: unknown) => Promise<unknown> };
    organization: { deleteMany: (args?: unknown) => Promise<unknown> };
    workflow: { deleteMany: (args?: unknown) => Promise<unknown> };
    execution: { deleteMany: (args?: unknown) => Promise<unknown> };
    credential: { deleteMany: (args?: unknown) => Promise<unknown> };
    membership: { deleteMany: (args?: unknown) => Promise<unknown> };
    // Anything else the tests reach for; typed loosely so the helper does not have to
    // re-declare the whole Prisma client.
    [key: string]: unknown;
  };
  /**
   * Creates a member and returns a usable bearer token. Without `organizationId` it also
   * creates a fresh organization — pass one to add a second role to an existing tenant.
   */
  createUser(options?: {
    role?: OrgRole;
    organizationName?: string;
    organizationId?: string;
  }): Promise<TestUser>;
  reset(): Promise<void>;
  close(): Promise<void>;
}

/**
 * Builds the app the same way `main.ts` does. Anything configured there and not here is a
 * behaviour the integration tests would not be exercising — hence the explicit list.
 */
export async function createTestApp(): Promise<TestContext> {
  if (!TEST_DATABASE_URL) {
    throw new Error(skipReason);
  }
  assertDisposableDatabase(TEST_DATABASE_URL);

  // Set before AppModule is imported: env is parsed once, at module construction.
  process.env.DATABASE_URL = TEST_DATABASE_URL;
  process.env.REDIS_URL = TEST_REDIS_URL;
  process.env.NODE_ENV = 'test';
  process.env.AUTH_SECRET ??= 'integration-test-auth-secret-at-least-32-chars';
  process.env.CREDENTIALS_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');
  process.env.LOG_LEVEL ??= 'silent';
  // Queue names are shared with any worker on the same Redis; a dedicated db keeps a
  // developer's running worker from eating this suite's jobs.
  process.env.SERVICE_NAME = 'api-test';

  const { AppModule } = await import('../../src/app.module');
  const { AllExceptionsFilter } = await import('../../src/common/filters/all-exceptions.filter');
  const { HttpLoggingInterceptor } = await import(
    '../../src/common/logging/http-logging.interceptor'
  );
  const { PrismaService } = await import('../../src/prisma/prisma.service');
  const { TokenService } = await import('../../src/modules/auth/token.service');

  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();

  const app = moduleRef.createNestApplication<NestExpressApplication>({ logger: false });
  app.useGlobalFilters(new AllExceptionsFilter());
  app.useGlobalInterceptors(app.get(HttpLoggingInterceptor));
  app.useBodyParser('json', { limit: '2mb' });
  await app.init();

  const prisma = app.get(PrismaService);
  const tokens = app.get(TokenService);

  const reset = async (): Promise<void> => {
    // Order matters only without cascades; explicit is cheaper than debugging later.
    await prisma.execution.deleteMany({});
    await prisma.credential.deleteMany({});
    await prisma.workflow.deleteMany({});
    await prisma.membership.deleteMany({});
    await prisma.user.deleteMany({});
    await prisma.organization.deleteMany({});
  };

  const createUser: TestContext['createUser'] = async (options = {}) => {
    const role = options.role ?? ORG_ROLES.OWNER;
    const suffix = randomUUID().slice(0, 8);
    const organizationName = options.organizationName ?? `Org ${suffix}`;

    const organization = options.organizationId
      ? await prisma.organization.findUniqueOrThrow({ where: { id: options.organizationId } })
      : await prisma.organization.create({
          data: { name: organizationName, slug: `org-${suffix}` },
        });
    const user = await prisma.user.create({
      data: {
        email: `user-${suffix}@example.test`,
        name: `User ${suffix}`,
        // A real scrypt hash is unnecessary here: these tests authenticate with a token.
        passwordHash: 'scrypt$32768$8$1$AAAA$AAAA',
      },
    });
    await prisma.membership.create({
      data: { userId: user.id, organizationId: organization.id, role },
    });

    const { token } = await tokens.issue({
      userId: user.id,
      email: user.email,
      name: user.name,
      orgId: organization.id,
      orgName: organization.name,
      role,
    });

    return {
      userId: user.id,
      email: user.email,
      organizationId: organization.id,
      organizationName: organization.name,
      role,
      authorization: `Bearer ${token}`,
    };
  };

  return {
    app,
    server: app.getHttpServer(),
    prisma: prisma as unknown as TestContext['prisma'],
    createUser,
    reset,
    close: async () => {
      await reset();
      await app.close();
    },
  };
}
