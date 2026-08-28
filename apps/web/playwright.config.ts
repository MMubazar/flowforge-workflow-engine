import { defineConfig, devices } from '@playwright/test';

/**
 * End-to-end tests against the whole stack (web + API + worker + Postgres + Redis).
 *
 * `reuseExistingServer` is the important setting: if you already have `pnpm dev` running,
 * Playwright uses it; otherwise it starts one. Either way the API and worker must be up —
 * a run that is never picked up by a worker would make the "execution succeeded" assertion
 * a slow failure with a misleading message, so the global setup checks for both first.
 */
const baseURL = process.env.E2E_BASE_URL ?? 'http://localhost:3000';

export default defineConfig({
  testDir: './e2e',
  globalSetup: './e2e/global-setup.ts',
  // The editor is stateful and these specs share one account; running them in parallel
  // would have two tests renaming the same workflow.
  workers: 1,
  fullyParallel: false,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['list']] : [['list']],
  use: {
    baseURL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        /*
         * The editor is a desktop tool: sidebar, canvas, config panel and minimap all on
         * screen at once. At the 1280x720 default, auto-layout can push a node's output
         * handle underneath the minimap panel, and a drag that starts there pans the canvas
         * instead of drawing an edge. This is the real working size, not a workaround.
         */
        viewport: { width: 1600, height: 1000 },
      },
    },
  ],
  webServer: process.env.E2E_NO_WEB_SERVER
    ? undefined
    : {
        command: 'pnpm --filter @repo/web dev',
        url: baseURL,
        reuseExistingServer: true,
        timeout: 180_000,
        stdout: 'pipe',
        stderr: 'pipe',
      },
});
