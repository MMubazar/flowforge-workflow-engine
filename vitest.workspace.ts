/**
 * Vitest workspace.
 *
 * One command (`pnpm test`) runs every package's suite, while each package keeps its own
 * environment: the shared package's tests are pure Node, the API's need decorator metadata
 * emitted by SWC-style transforms, and the E2E suite is Playwright's (deliberately not
 * part of this workspace — it needs a running stack, so it stays a separate command).
 */
export default ['packages/shared', 'apps/api'];
