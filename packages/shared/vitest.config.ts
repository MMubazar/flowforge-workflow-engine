import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    name: 'shared',
    environment: 'node',
    include: ['src/**/*.test.ts'],
    // The engine core is pure, so these are fast and can run fully in parallel.
    globals: false,
  },
});
