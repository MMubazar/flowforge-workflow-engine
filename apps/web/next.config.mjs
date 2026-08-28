import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // The shared domain package is a workspace dependency compiled to dist/.
  // Transpiling it keeps source maps and tree-shaking sane in dev.
  transpilePackages: ['@repo/shared'],
  eslint: {
    // Linting is run from the repo root (`pnpm lint`) with the flat config.
    ignoreDuringBuilds: true,
  },
  /*
   * Phase 5, for the Docker image: `standalone` emits a server bundle with only the
   * traced dependencies, so the runtime image does not carry node_modules. In a pnpm
   * workspace the trace root must be the repository, otherwise the symlinked
   * @repo/shared is missed and the container fails at import time.
   */
  output: 'standalone',
  experimental: {
    // Next 14 keeps this under `experimental`; it moves to the top level in 15.
    outputFileTracingRoot: join(here, '../../'),
  },
};

export default nextConfig;
