import { Logger } from '@nestjs/common';

/**
 * Applies to every API test file.
 *
 * Silencing the logger is the point: several suites exercise failure paths on purpose, and
 * a wall of red pino output would bury the one line that actually matters when a test fails.
 * Set `LOG_LEVEL` explicitly (`LOG_LEVEL=debug pnpm test`) to get it back while debugging.
 */
process.env.LOG_LEVEL ??= 'silent';
process.env.LOG_FORMAT ??= 'json';
process.env.NODE_ENV ??= 'test';

// Nest's own `Logger` writes straight to stdout and ignores LOG_LEVEL.
Logger.overrideLogger(false);
