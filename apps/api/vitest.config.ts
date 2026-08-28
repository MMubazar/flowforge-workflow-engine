import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

/**
 * NestJS needs real `emitDecoratorMetadata`, and esbuild — Vitest's default transformer —
 * does not emit it at all. Without SWC here, `Test.createTestingModule` cannot resolve a
 * single constructor parameter and every integration test dies in dependency injection.
 * This is the same transform `nest build` uses, so tests and production agree.
 */
export default defineConfig({
  plugins: [
    swc.vite({
      module: { type: 'es6' },
      jsc: {
        target: 'es2022',
        parser: { syntax: 'typescript', decorators: true },
        transform: { legacyDecorator: true, decoratorMetadata: true },
      },
    }),
  ],
  test: {
    name: 'api',
    environment: 'node',
    include: ['test/**/*.spec.ts'],
    setupFiles: ['test/setup.ts'],
    /*
     * `@repo/shared` ships a CommonJS build, so Vitest would externalise it and load a
     * *second* copy of zod through `require` while the API's own imports load the ESM one.
     * Two copies means `error instanceof ZodError` is false, and the validation pipe turns
     * a 400 into a 500 — only under test. Inlining shared puts both on one zod instance.
     */

    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
});
