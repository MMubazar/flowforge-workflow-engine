import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  DEFAULT_PORT_ID,
  ERROR_PORT_ID,
  EXECUTION_EVENT_TYPES,
  EXECUTION_STATUS,
  NODE_ERROR_POLICIES,
  NODE_EXECUTION_STATUS,
  createNodeData,
  nodeDataSchema,
  type CredentialResolver,
  type ExecutionDto,
  type ExecutionErrorInfo,
  type ExecutionEvent,
  type KeyValueRow,
  type NodeData,
  type NodeExecutionRecord,
  type NodeExecutionRecordMap,
  type NormalizedWorkflowNode,
  type WorkflowGraph,
} from '@repo/shared';
import { redactSecrets } from '../../../common/utils/redact';
import { ExecutionsService } from '../../executions/executions.service';
import { NodeExecutionError, NodeTimeoutError } from '../errors/node-execution.error';
import {
  CREDENTIAL_RESOLVER_FACTORY,
  type CredentialResolverFactory,
} from '../interfaces/credential-resolver.interface';
import {
  writeOutput,
  type ExpressionScope,
  type OutputStore,
  type ValidatedGraph,
} from '../interfaces/graph.interface';
import {
  EXECUTION_EVENT_PUBLISHER,
  type ExecutionEventPublisher,
} from '../interfaces/execution-event-publisher.interface';
import type {
  NodeExecutionContext,
  NodeExpressionResolver,
} from '../interfaces/node-executor.interface';
import { ExpressionResolverService } from './expression-resolver.service';
import { GraphValidatorService } from './graph-validator.service';
import { InputResolverService } from './input-resolver.service';
import { NodeLoggerFactory } from './node-logger.factory';
import { NodeRegistryService } from './node-registry.service';

export interface ExecuteWorkflowParams {
  /** Created by the API before enqueueing; the engine never creates it. */
  executionId: string;
  workflow: { id: string; name: string; organizationId: string } & WorkflowGraph;
  /** Runtime input handed to the triggering node. */
  input: Record<string, unknown>;
  /** Queue delivery attempt (1-based). Only used for reporting. */
  attempt: number;
  /**
   * Which trigger started this run (webhook / schedule). Null for a manual run, where
   * every trigger receives the input.
   */
  triggerNodeId?: string | null;
}

/**
 * The orchestrator. It owns the pipeline and nothing else:
 *
 *   validate -> RUNNING -> topological order ->
 *   [activate? -> resolve input -> resolve expressions -> execute (timeout + retries)
 *    -> validate output -> route output -> persist -> emit events]
 *   -> SUCCESS / ERROR
 *
 * Phase 3 additions:
 *  - **activation**: a node runs only if data reached one of its input edges, so an
 *    untaken branch produces SKIPPED nodes instead of phantom executions;
 *  - **error policies** per node: `stop` (default), `continue`, `errorBranch`;
 *  - **handle-aware routing**: success emits on `main`, a handled failure emits on
 *    `error`, and downstream activation follows the edges' `sourceHandle`.
 *
 * Status semantics worth stating: an execution that completed with failures that were
 * *handled* (continue / errorBranch) finishes SUCCESS. The run did what the author
 * designed; the per-node ERROR records are the record of what happened. Only an
 * unhandled failure (`stop`) makes the execution ERROR.
 */
@Injectable()
export class WorkflowExecutorService {
  private readonly logger = new Logger(WorkflowExecutorService.name);

  constructor(
    private readonly validator: GraphValidatorService,
    private readonly registry: NodeRegistryService,
    private readonly inputResolver: InputResolverService,
    private readonly expressionResolver: ExpressionResolverService,
    private readonly loggerFactory: NodeLoggerFactory,
    @Inject(CREDENTIAL_RESOLVER_FACTORY)
    private readonly credentialsFactory: CredentialResolverFactory,
    private readonly executions: ExecutionsService,
    @Inject(EXECUTION_EVENT_PUBLISHER) private readonly events: ExecutionEventPublisher,
  ) {}

  async execute(params: ExecuteWorkflowParams): Promise<ExecutionDto> {
    const { executionId, workflow, input, attempt } = params;
    const triggerNodeId = params.triggerNodeId ?? null;

    /*
     * The API already validated before accepting the run. Validating again here is
     * deliberate: the graph can be edited between enqueue and execution, and the
     * worker must never execute an unvalidated graph. Because the Execution row now
     * exists, a failure at this point is recorded as an ERROR execution (§8).
     */
    const validation = this.validator.validate({ nodes: workflow.nodes, edges: workflow.edges });
    if (!validation.valid) {
      const error: ExecutionErrorInfo = {
        message: `Workflow is not executable: ${validation.issues
          .slice(0, 3)
          .map((issue) => issue.message)
          .join('; ')}`,
        code: 'WORKFLOW_VALIDATION_FAILED',
      };


      const failed = await this.executions.finish(executionId, {
        status: EXECUTION_STATUS.ERROR,
        nodeResults: {},
        error,
      });
      this.emitFinished(executionId, workflow.id, EXECUTION_STATUS.ERROR, error);
      return this.executions.toDto(failed);
    }

    await this.executions.markRunning(executionId, attempt);
    this.emit({
      type: EXECUTION_EVENT_TYPES.EXECUTION_STARTED,
      executionId,
      workflowId: workflow.id,
      at: new Date().toISOString(),
      attempt,
    });

    this.logger.log(
      `Execution ${executionId} started for workflow "${workflow.name}" (${workflow.id})` +
        (triggerNodeId ? ` via trigger ${triggerNodeId}` : ''),
    );

    const nodeResults: NodeExecutionRecordMap = {};
    const outputs: OutputStore = new Map();

    /*
     * One resolver bound to this workflow's organization, reused by every node in the run.
     * Binding it here — rather than passing an org id down to each executor — is what makes
     * cross-tenant credential access impossible instead of merely unlikely.
     */
    const credentials = this.credentialsFactory.forOrganization(workflow.organizationId);

    for (const nodeId of validation.graph.order) {
      const node = validation.graph.nodesById.get(nodeId);
      if (!node) continue;

      const activation = this.inputResolver.resolveActivation({
        node,
        incomingEdges: validation.graph.incomingEdges.get(nodeId) ?? [],
        outputs,
        runtimeInput: input,
        triggerNodeId,
      });

      if (!activation.active) {
        const record = buildSkippedRecord(activation.reason);
        nodeResults[nodeId] = record;

        this.emit({
          type: EXECUTION_EVENT_TYPES.NODE_SKIPPED,
          executionId,
          workflowId: workflow.id,
          at: new Date().toISOString(),
          nodeId,
          nodeName: node.data.label,
          reason: activation.reason,
        });
        continue;
      }

      

      const startedAt = new Date();
      this.emit({
        type: EXECUTION_EVENT_TYPES.NODE_STARTED,
        executionId,
        workflowId: workflow.id,
        at: startedAt.toISOString(),
        nodeId,
        nodeName: node.data.label,
        attempt: 1,
      });

      try {
        const { output, attempts } = await this.runNodeWithRetries({
          executionId,
          workflowId: workflow.id,
          graph: validation.graph,
          node,
          nodeInput: activation.input,
          upstreamOutputs: activation.upstreamOutputs,
          outputs,
          credentials,
        });

        writeOutput(outputs, nodeId, DEFAULT_PORT_ID, output);
        const record = buildRecord({
          status: NODE_EXECUTION_STATUS.SUCCESS,
          input: activation.input,
          output,
          startedAt,
          attempts,
        });
        nodeResults[nodeId] = record;

        this.emit({
          type: EXECUTION_EVENT_TYPES.NODE_SUCCEEDED,
          executionId,
          workflowId: workflow.id,
          at: new Date().toISOString(),
          nodeId,
          nodeName: node.data.label,
          record,
        });
      } catch (error) {
        const info = toExecutionErrorInfo(error, node);
        const policy = node.data.runtime.onError;

        const record = buildRecord({
          status: NODE_EXECUTION_STATUS.ERROR,
          input: activation.input,
          output: null,
          startedAt,
          error: info,
          attempts: attemptsFromError(error),
        });
        nodeResults[nodeId] = record;

        this.logger.warn(
          `Execution ${executionId} node "${node.data.label}" failed (${policy}): ${info.message}`,
        );

        this.emit({
          type: EXECUTION_EVENT_TYPES.NODE_FAILED,
          executionId,
          workflowId: workflow.id,
          at: new Date().toISOString(),
          nodeId,
          nodeName: node.data.label,
          record,
        });

        if (policy === NODE_ERROR_POLICIES.STOP) {
          const finished = await this.executions.finish(executionId, {
            status: EXECUTION_STATUS.ERROR,
            nodeResults,
            error: info,
          });
          this.emitFinished(executionId, workflow.id, EXECUTION_STATUS.ERROR, info);
          return this.executions.toDto(finished);
        }

        /*
         * Handled failure. The error becomes data so downstream nodes can act on it —
         * `{{ $node["X"].json.error.message }}` — routed to `main` for `continue` and to
         * `error` for `errorBranch`. With `errorBranch` and nothing wired to the error
         * port, the branch simply ends and downstream nodes are skipped.
         */
        const handle =
          policy === NODE_ERROR_POLICIES.ERROR_BRANCH ? ERROR_PORT_ID : DEFAULT_PORT_ID;

        writeOutput(
          outputs,
          nodeId,
          handle,
          createNodeData({
            error: {
              message: info.message,
              code: info.code ?? 'NODE_EXECUTION_FAILED',
              nodeId: node.id,
              nodeName: node.data.label,
            },
            // The failing node's input is carried through so a handler can retry or
            // report on the original data without reaching back up the graph.
            input: activation.input.json,
          }),
        );
      }

      await this.executions.saveNodeResults(executionId, nodeResults);
    }

    const finished = await this.executions.finish(executionId, {
      status: EXECUTION_STATUS.SUCCESS,
      nodeResults,
    });

    this.emitFinished(executionId, workflow.id, EXECUTION_STATUS.SUCCESS, null);
    this.logger.log(`Execution ${executionId} finished successfully`);
    return this.executions.toDto(finished);
  }

  /**
   * Node-level retry policy: exponential backoff, and only for errors an executor
   * explicitly marked retryable (timeouts, connection failures, 429/5xx). A bad
   * expression, an invalid config or a revoked credential fails immediately — retrying
   * would only waste time and, for outbound calls, hammer someone else's service.
   */
  private async runNodeWithRetries(params: RunNodeParams): Promise<{
    output: NodeData;
    attempts: number;
  }> {
    const { node } = params;
    const { maxAttempts, backoffMs } = node.data.runtime;

    let attempt = 0;
    for (;;) {
      attempt += 1;
      try {
        const output = await this.runNodeOnce(params);
        return { output, attempts: attempt };
      } catch (error) {
        const retryable = error instanceof NodeExecutionError && error.retryable;

        if (!retryable || attempt >= maxAttempts) {
          if (error instanceof NodeExecutionError) {
            (error as MutableAttempts).attemptsMade = attempt;
          }
          throw error;
        }

        const delayMs = backoffMs * 2 ** (attempt - 1);
        this.logger.warn(
          `"${node.data.label}" attempt ${attempt}/${maxAttempts} failed (${error.code}); ` +
            `retrying in ${delayMs}ms`,
        );

        this.emit({
          type: EXECUTION_EVENT_TYPES.NODE_STARTED,
          executionId: params.executionId,
          workflowId: params.workflowId,
          at: new Date().toISOString(),
          nodeId: node.id,
          nodeName: node.data.label,
          attempt: attempt + 1,
        });

        await delay(delayMs);
      }
    }
  }

  /** Builds the context, runs one executor under a deadline, validates its output. */
  private async runNodeOnce(params: RunNodeParams): Promise<NodeData> {
    const { executionId, workflowId, graph, node, nodeInput, upstreamOutputs, outputs } = params;

    const scope = this.inputResolver.buildScope(graph.nodes, outputs);
    const controller = new AbortController();

    const context: NodeExecutionContext = {
      executionId,
      workflowId,
      node,
      input: nodeInput,
      upstreamOutputs,
      logger: this.loggerFactory.create(executionId, node),
      expressions: this.bindExpressions(scope),
      credentials: params.credentials,
      signal: controller.signal,
    };

    const executor = this.registry.get(node.type);
    const result = await this.withTimeout(
      executor.execute(context),
      node.data.runtime.timeoutMs,
      node.data.label,
      controller,
    );

    // Output validation (§30.5): a broken executor must not corrupt the data
    // contract for everything downstream.
    const parsed = nodeDataSchema.safeParse(result?.output);
    if (!parsed.success) {
      throw new NodeExecutionError(
        `Node "${node.data.label}" returned an invalid output shape (expected { json: object })`,
        { code: 'INVALID_NODE_OUTPUT', nodeId: node.id, nodeName: node.data.label },
      );
    }

    return parsed.data;
  }

  /**
   * Per-node deadline. The AbortController is what makes cancellation *cooperative*:
   * executors that accept `context.signal` (HTTP, Google, AI) stop immediately, and
   * the isolate-based Code node enforces its own, slightly earlier deadline. An
   * executor that ignores the signal may keep running in the background — its result
   * is discarded, and that is the documented reason every I/O executor takes the signal.
   */
  private async withTimeout<T>(
    work: Promise<T>,
    timeoutMs: number,
    nodeName: string,
    controller: AbortController,
  ): Promise<T> {
    let timer: NodeJS.Timeout | undefined;

    const deadline = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        controller.abort();
        reject(new NodeTimeoutError(nodeName, timeoutMs));
      }, timeoutMs);
    });

    try {
      return await Promise.race([work, deadline]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  /** Closes the stateless resolver over the current scope for executor use. */
  private bindExpressions(scope: ExpressionScope): NodeExpressionResolver {
    return {
      resolve: (value: unknown) => this.expressionResolver.resolve(value, scope),
      resolveString: (value: string) => this.expressionResolver.resolveString(value, scope),
      resolveRows: (rows: KeyValueRow[]) => this.expressionResolver.resolveRows(rows, scope),
    };
  }

  private emitFinished(
    executionId: string,
    workflowId: string,
    status: typeof EXECUTION_STATUS.SUCCESS | typeof EXECUTION_STATUS.ERROR,
    error: ExecutionErrorInfo | null,
  ): void {
    const at = new Date().toISOString();
    this.emit({
      type: EXECUTION_EVENT_TYPES.EXECUTION_FINISHED,
      executionId,
      workflowId,
      at,
      status,
      error,
      finishedAt: at,
    });
  }

  /** Event delivery must never break a run — see ExecutionEventPublisher. */
  private emit(event: ExecutionEvent): void {
    try {
      this.events.publish(event);
    } catch (error) {
      this.logger.warn(
        `Could not emit ${event.type}: ${error instanceof Error ? error.message : 'unknown'}`,
      );
    }
  }
}

interface RunNodeParams {
  executionId: string;
  workflowId: string;
  graph: ValidatedGraph;
  node: NormalizedWorkflowNode;
  nodeInput: NodeData;
  upstreamOutputs: Record<string, NodeData>;
  outputs: OutputStore;
  /** Pre-scoped to the workflow's organization. */
  credentials: CredentialResolver;
}

/** Carries the attempt count from the retry loop onto the thrown error. */
interface MutableAttempts {
  attemptsMade?: number;
}

function attemptsFromError(error: unknown): number {
  const made = (error as MutableAttempts | null)?.attemptsMade;
  return typeof made === 'number' && made > 0 ? made : 1;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function buildRecord(params: {
  status: NodeExecutionRecord['status'];
  input: NodeData | null;
  output: NodeData | null;
  startedAt: Date;
  attempts: number;
  error?: ExecutionErrorInfo;
}): NodeExecutionRecord {
  const finishedAt = new Date();
  return {
    status: params.status,
    input: params.input ? redactSecrets(params.input) : null,
    output: params.output ? redactSecrets(params.output) : null,
    error: params.error ?? null,
    startedAt: params.startedAt.toISOString(),
    finishedAt: finishedAt.toISOString(),
    durationMs: finishedAt.getTime() - params.startedAt.getTime(),
    attempts: params.attempts,
  };
}

/** A skipped node has no timing of its own; the reason is the useful part. */
function buildSkippedRecord(reason: string): NodeExecutionRecord {
  const now = new Date().toISOString();
  return {
    status: NODE_EXECUTION_STATUS.SKIPPED,
    input: null,
    output: null,
    error: { message: reason, code: 'NODE_SKIPPED' },
    startedAt: now,
    finishedAt: now,
    durationMs: 0,
    attempts: 0,
  };
}

/** Converts any thrown value into a UI-safe, structured error. */
function toExecutionErrorInfo(error: unknown, node: NormalizedWorkflowNode): ExecutionErrorInfo {
  if (error instanceof NodeExecutionError) {
    return {
      message: error.message,
      code: error.code,
      nodeId: error.nodeId ?? node.id,
      nodeName: error.nodeName ?? node.data.label,
    };
  }

  if (error instanceof Error) {
    return {
      message: error.message,
      code: 'NODE_EXECUTION_FAILED',
      nodeId: node.id,
      nodeName: node.data.label,
    };
  }

  return {
    message: 'Node failed with an unknown error',
    code: 'NODE_EXECUTION_FAILED',
    nodeId: node.id,
    nodeName: node.data.label,
  };
}
