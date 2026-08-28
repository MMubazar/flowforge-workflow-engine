/**
 * Makes sure the stack is actually up, and that the account the specs sign in with exists.
 *
 * Registering here rather than in a test keeps the specs about the product: they sign in
 * and build a workflow. Registration is idempotent — a 409 means the account survived from
 * a previous run, which is fine.
 */
const API_URL = process.env.E2E_API_URL ?? process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000';

export const E2E_USER = {
  email: process.env.E2E_EMAIL ?? 'e2e@flowforge.test',
  password: process.env.E2E_PASSWORD ?? 'e2e-playwright-password',
  name: 'Playwright Runner',
  organizationName: 'Playwright Workspace',
};

export default async function globalSetup(): Promise<void> {
  const health = await fetch(`${API_URL}/health`).catch(() => null);
  if (!health?.ok) {
    throw new Error(
      `The API is not answering on ${API_URL}. Start the stack first:\n` +
        '  docker compose up -d && pnpm dev\n' +
        '(the worker must be running too, or queued executions never finish)',
    );
  }

  const body = (await health.json()) as { queue?: 'up' | 'down' };
  if (body.queue === 'down') {
    throw new Error('Redis is unreachable, so executions cannot be queued. Start Redis first.');
  }

  const registration = await fetch(`${API_URL}/auth/register`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(E2E_USER),
  });

  if (!registration.ok && registration.status !== 409) {
    throw new Error(
      `Could not create the E2E account (${registration.status}): ${await registration.text()}`,
    );
  }
}
