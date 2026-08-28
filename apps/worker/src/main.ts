/**
 * Worker process entry point.
 *
 * Phase 2: this process now does the real work. It consumes the BullMQ
 * `workflow-execution` queue, runs the same WorkflowExecutorService the API used in
 * Phase 1, and publishes execution events to Redis for the API to fan out over
 * Socket.IO.
 *
 * The runtime itself lives in `@repo/api/worker` so there is exactly one engine
 * implementation. What this app owns is the piece that must NOT exist in the
 * web-facing process: the isolated-vm sandbox for the Code node.
 */
import { CODE_RUNNER } from '@repo/api/contracts';
import { bootstrapWorker } from '@repo/api/worker';
import { IsolatedVmCodeRunner } from './isolated-vm-code-runner';

void bootstrapWorker({
  codeRunner: { provide: CODE_RUNNER, useValue: new IsolatedVmCodeRunner() },
});
