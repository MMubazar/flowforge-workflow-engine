import { AsyncLocalStorage } from 'node:async_hooks';

/**
 * Ambient correlation data for logging.
 *
 * This is the one place an "ambient value" is the right design: a log line must be able to
 * name the request, user and execution it belongs to without every function threading a
 * logger through its signature. It is deliberately read-only from the perspective of
 * business logic — nothing branches on it, so it can never change behaviour, only
 * annotate output.
 *
 * AsyncLocalStorage survives `await`, which is what makes it work across a whole request
 * or a whole job.
 */
export interface RequestContext {
  /** Correlates every log line of one HTTP request. Echoed back as `x-request-id`. */
  requestId: string;
  userId?: string;
  organizationId?: string;
  /** Set while a job/execution is running. */
  executionId?: string;
  workflowId?: string;
  nodeId?: string;
}

const storage = new AsyncLocalStorage<RequestContext>();

export function runWithContext<T>(context: RequestContext, work: () => T): T {
  return storage.run(context, work);
}

export function getRequestContext(): RequestContext | undefined {
  return storage.getStore();
}

/**
 * Adds fields to the current context.
 *
 * Mutating the stored object (rather than re-running the callback) means a value learned
 * mid-request — the user id after the guard runs, the execution id after it is created —
 * appears on the log lines that follow it.
 */
export function enrichContext(fields: Partial<RequestContext>): void {
  const current = storage.getStore();
  if (!current) return;
  Object.assign(current, fields);
}
