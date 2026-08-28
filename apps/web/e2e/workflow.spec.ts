import { expect, test, type Locator, type Page } from '@playwright/test';
import { E2E_USER } from './global-setup';

/**
 * The flow from the specification, done the way a person does it:
 *
 *   sign in -> new workflow -> add Webhook Trigger, Set Data, Log Output ->
 *   connect them on the canvas -> save -> run -> inspect the execution.
 *
 * Everything is driven through the UI. Nothing here calls the API directly, because the
 * point of an E2E test is to catch the seams the unit and integration tests cannot see:
 * the editor store not persisting, an edge that renders but is never sent, a run whose
 * result never arrives over Socket.IO.
 */

const NODE_TYPES = {
  webhook: 'webhookTrigger',
  setData: 'setData',
  log: 'logOutput',
} as const;

async function signIn(page: Page): Promise<void> {
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill(E2E_USER.email);
  await page.getByLabel('Password').fill(E2E_USER.password);
  await page.getByRole('button', { name: 'Sign in' }).click();

  await expect(page.getByRole('heading', { name: /workflows/i })).toBeVisible();
}

/**
 * A new workflow is created with a Webhook Trigger already on the canvas — every
 * executable workflow needs one, so the product puts it there rather than making the
 * user's first action the same every time.
 */
async function createWorkflow(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'New workflow' }).first().click();

  // Creating navigates straight into the editor.
  await expect(page).toHaveURL(/\/workflows\/[^/]+$/);
  await expect(page.getByLabel('Workflow name')).toBeVisible();
  await expect(page.locator('.react-flow__node')).toHaveCount(1);
}

async function addNode(page: Page, type: string): Promise<void> {
  await page.getByTestId(`palette-${type}`).click();
}

function nodeCard(page: Page, label: string): Locator {
  return page.locator('.react-flow__node', { hasText: label }).first();
}

/**
 * Drags from one node's output handle to another's input handle.
 *
 * React Flow tracks pointer movement, so a single jump from A to B is not enough — it needs
 * intermediate moves to enter its connecting state. Hence the stepped drag.
 */
async function connect(page: Page, fromLabel: string, toLabel: string): Promise<void> {
  const source = nodeCard(page, fromLabel).locator('.react-flow__handle-right').first();
  const target = nodeCard(page, toLabel).locator('.react-flow__handle-left').first();

  const from = await source.boundingBox();
  const to = await target.boundingBox();
  if (!from || !to) throw new Error(`Could not locate handles for ${fromLabel} -> ${toLabel}`);

  const start = { x: from.x + from.width / 2, y: from.y + from.height / 2 };
  const end = { x: to.x + to.width / 2, y: to.y + to.height / 2 };

  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + 12, start.y, { steps: 4 });
  await page.mouse.move(end.x, end.y, { steps: 20 });
  // Let React Flow settle on the target handle before releasing.
  await page.waitForTimeout(100);
  await page.mouse.up();
}

test.describe('building and running a workflow', () => {
  test('creates, connects, saves and runs a three-node workflow', async ({ page }) => {
    await signIn(page);
    await createWorkflow(page);

    await test.step('add the two remaining nodes', async () => {
      // The trigger is already there; the workflow needs a transform and a sink.
      await addNode(page, NODE_TYPES.setData);
      await addNode(page, NODE_TYPES.log);

      await expect(page.locator('.react-flow__node')).toHaveCount(3);
    });

    await test.step('lay them out so the handles are reachable', async () => {
      /*
       * Palette clicks stack nodes a few pixels apart, which leaves the cards overlapping.
       * Tidying up gives each one its own row. Deliberately *not* followed by "Fit view":
       * fitting zooms in until the bottom node's output handle sits underneath the minimap
       * panel, and a drag that starts on the minimap pans the canvas instead of drawing an
       * edge — the failure looks like "the connection silently did not happen".
       */
      await page.getByRole('button', { name: 'Tidy up (auto-layout)' }).click();
      await page.waitForTimeout(400);
    });

    await test.step('connect trigger -> set data -> log', async () => {
      await connect(page, 'Webhook Trigger', 'Set Data');
      await expect(page.locator('.react-flow__edge')).toHaveCount(1);

      await connect(page, 'Set Data', 'Log Output');
      await expect(page.locator('.react-flow__edge')).toHaveCount(2);
    });

    await test.step('configure the Set Data node', async () => {
      await nodeCard(page, 'Set Data').click();
      await page.getByRole('tab', { name: /config/i }).click();

      // Set Data starts with no fields, so the first click is "Add field".
      await page.getByRole('button', { name: 'Add field' }).click();
      await page.getByLabel('Row 1 key').fill('greeting');
      await page
        .getByLabel('Row 1 value')
        .fill('Hello {{ $node["Webhook Trigger"].json.name }}');
    });

    await test.step('save', async () => {
      await page.getByRole('button', { name: 'Save' }).click();
      await expect(page.getByRole('button', { name: 'Save' })).toBeEnabled();
      // The "Unsaved" badge disappears once the server accepted the graph.
      await expect(page.getByText('Unsaved', { exact: true })).toBeHidden();
    });

    await test.step('run it with input', async () => {
      await page.getByRole('button', { name: 'Run', exact: true }).click();
      await expect(page.getByRole('heading', { name: 'Run workflow' })).toBeVisible();

      await page.getByLabel('Runtime input (JSON object)').fill('{ "name": "Ada" }');
      await page.getByRole('button', { name: 'Run workflow' }).click();
    });

    await test.step('watch it finish', async () => {
      // The side panel shows the selected node while one is selected; the run summary
      // takes its place once nothing is.
      await page.locator('.react-flow__pane').click({ position: { x: 60, y: 60 } });

      const status = page.getByTestId('execution-status');
      await expect(status).toBeVisible();
      // The worker picks the job up and the result streams back over Socket.IO.
      await expect(status).toHaveAttribute('data-status', 'SUCCESS', { timeout: 60_000 });
    });

    await test.step('inspect what each node produced', async () => {
      await nodeCard(page, 'Set Data').click();
      await page.getByRole('tab', { name: /result/i }).click();

      // The expression resolved against the trigger payload.
      await expect(page.getByText('Hello Ada')).toBeVisible();
    });
  });

  test('refuses to run a workflow with a disconnected node, and says why', async ({ page }) => {
    await signIn(page);
    await createWorkflow(page);

    // Added but never wired to anything: the server must reject this rather than run a
    // node that can never receive data.
    await addNode(page, NODE_TYPES.log);
    await page.getByRole('button', { name: 'Save' }).click();

    await page.getByRole('button', { name: 'Run', exact: true }).click();
    await page.getByRole('button', { name: 'Run workflow' }).click();

    await expect(page.getByText('This workflow cannot run yet')).toBeVisible();
    await expect(page.getByText(/would never run/i).first()).toBeVisible();
  });

  test('signs out and protects the editor behind auth', async ({ page }) => {
    await signIn(page);

    await page.context().clearCookies();
    await page.goto('/');

    await expect(page).toHaveURL(/\/sign-in/);
  });
});
