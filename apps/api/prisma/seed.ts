/**
 * Seeds a working starting point:
 *
 *   demo organization  ->  owner account  ->  example workflow
 *   Webhook Trigger -> Set Data -> Log Output
 *
 * Phase 4 made authentication mandatory, so a seed that only created a workflow would
 * leave a database nobody can sign in to. The demo account exists purely for local
 * development; the printed password is deliberately obvious and the script refuses to
 * create it when NODE_ENV is production.
 */
import { PrismaClient } from '@prisma/client';
import {
  DEFAULT_PORT_ID,
  NODE_TYPES,
  ORG_ROLES,
  type WorkflowEdge,
  type WorkflowNode,
} from '@repo/shared';
import { randomBytes, scryptSync } from 'node:crypto';

const prisma = new PrismaClient();

const DEMO_ORG_ID = 'seed-demo-org';
const DEMO_EMAIL = 'demo@flowforge.local';
const DEMO_PASSWORD = 'flowforge-demo';
const SEED_WORKFLOW_ID = 'seed-lead-capture';

/** Mirrors PasswordService's format so the seeded hash verifies on sign-in. */
function hashPassword(password: string): string {
  const N = 32_768;
  const r = 8;
  const p = 1;
  const salt = randomBytes(16);
  const derived = scryptSync(password, salt, 64, { N, r, p, maxmem: 96 * 1024 * 1024 });
  return ['scrypt', N, r, p, salt.toString('base64'), derived.toString('base64')].join('$');
}

const nodes: WorkflowNode[] = [
  {
    id: 'webhook-1',
    type: NODE_TYPES.WEBHOOK_TRIGGER,
    position: { x: 80, y: 200 },
    data: {
      label: 'Webhook Trigger',
      config: {
        description: 'Receives a captured lead',
        httpMethod: 'POST',
        validationMode: 'none',
        fields: [],
        secretCredentialId: null,
      },
    },
  },
  {
    id: 'set-1',
    type: NODE_TYPES.SET_DATA,
    position: { x: 420, y: 200 },
    data: {
      label: 'Set Data',
      config: {
        keepInputData: false,
        fields: [
          { key: 'name', value: '{{ $node["Webhook Trigger"].json.name }}' },
          { key: 'email', value: '{{ $node["Webhook Trigger"].json.email }}' },
          { key: 'source', value: 'website' },
          { key: 'greeting', value: 'Hello {{ $node["Webhook Trigger"].json.name }}' },
        ],
      },
    },
  },
  {
    id: 'log-1',
    type: NODE_TYPES.LOG_OUTPUT,
    position: { x: 760, y: 200 },
    data: { label: 'Log Output', config: { level: 'info', message: 'Lead captured' } },
  },
];

const edges: WorkflowEdge[] = [
  {
    id: 'edge-webhook-set',
    source: 'webhook-1',
    target: 'set-1',
    sourceHandle: DEFAULT_PORT_ID,
    targetHandle: DEFAULT_PORT_ID,
  },
  {
    id: 'edge-set-log',
    source: 'set-1',
    target: 'log-1',
    sourceHandle: DEFAULT_PORT_ID,
    targetHandle: DEFAULT_PORT_ID,
  },
];

async function main(): Promise<void> {
  const organization = await prisma.organization.upsert({
    where: { id: DEMO_ORG_ID },
    create: { id: DEMO_ORG_ID, name: 'Demo workspace', slug: 'demo' },
    update: { name: 'Demo workspace' },
  });

  if (process.env.NODE_ENV === 'production') {
    // eslint-disable-next-line no-console
    console.log('NODE_ENV=production: skipping the demo account. Register a user instead.');
  } else {
    const user = await prisma.user.upsert({
      where: { email: DEMO_EMAIL },
      create: {
        email: DEMO_EMAIL,
        name: 'Demo User',
        passwordHash: hashPassword(DEMO_PASSWORD),
      },
      update: {},
    });

    await prisma.membership.upsert({
      where: { userId_organizationId: { userId: user.id, organizationId: organization.id } },
      create: { userId: user.id, organizationId: organization.id, role: ORG_ROLES.OWNER },
      update: { role: ORG_ROLES.OWNER },
    });

    // eslint-disable-next-line no-console
    console.log(`Demo account: ${DEMO_EMAIL} / ${DEMO_PASSWORD}  (local development only)`);
  }

  const workflow = await prisma.workflow.upsert({
    where: { id: SEED_WORKFLOW_ID },
    create: {
      id: SEED_WORKFLOW_ID,
      organizationId: organization.id,
      name: 'Lead Capture (example)',
      nodes: nodes as unknown as object,
      edges: edges as unknown as object,
    },
    update: {
      organizationId: organization.id,
      name: 'Lead Capture (example)',
      nodes: nodes as unknown as object,
      edges: edges as unknown as object,
    },
  });

  // eslint-disable-next-line no-console
  console.log(`Seeded workflow "${workflow.name}" (${workflow.id}) in "${organization.name}"`);
}

main()
  .catch((error: unknown) => {
    console.error('Seed failed:', error);
    process.exitCode = 1;
  })
  .finally(() => {
    void prisma.$disconnect();
  });
