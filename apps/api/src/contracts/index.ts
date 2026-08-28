/**
 * Dependency-free contracts for code that plugs into the engine from another
 * process or package.
 *
 * This entry point deliberately imports nothing from NestJS, Prisma or the config
 * module. Importing the `@repo/api/worker` barrel boots the runtime (and validates
 * the environment) as a side effect, which is correct for a process that is about to
 * run — but wrong for something that only needs a type or an error class, such as the
 * isolated-vm sandbox or a unit test of it.
 */
export {
  CODE_RUNNER,
  type CodeRunner,
  type CodeRunnerParams,
} from '../modules/execution-engine/interfaces/code-runner.interface';

export {
  NodeExecutionError,
  ExpressionError,
  HttpRequestError,
  SsrfBlockedError,
  NodeTimeoutError,
} from '../modules/execution-engine/errors/node-execution.error';
