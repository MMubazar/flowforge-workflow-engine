import { defineConfig } from 'vitest/config';

/**
 * Root options shared by every project in `vitest.workspace.ts`.
 *
 * `fileParallelism` can only be set here — a project config cannot override it — and it
 * has to be off: the integration suites each boot the real app and truncate the database
 * between tests, so two files running at once would delete each other's fixtures. The unit
 * suites are pure and fast enough that serialising them costs nothing measurable.
 */
export default defineConfig({
  test: {
    fileParallelism: false,
  },
});
