import {
  DEFAULT_NODE_RUNTIME_OPTIONS,
  NODE_CONFIG_SCHEMAS,
  createExpressionScope,
  createNodeData,
  resolveExpression,
  resolveExpressionRows,
  resolveExpressionToString,
  type CredentialData,
  type CredentialResolver,
  type NodeConfigMap,
  type NodeData,
  type NodeRuntimeOptions,
  type NodeType,
  type NormalizedWorkflowNode,
} from '@repo/shared';
import type {
  NodeExecutionContext,
  NodeLogger,
} from '../../src/modules/execution-engine/interfaces/node-executor.interface';

export interface RecordedLog {
  level: 'debug' | 'info' | 'warn' | 'error';
  message: string;
  meta?: Record<string, unknown>;
}

export interface TestContextOptions<TType extends NodeType> {
  type: TType;
  label?: string;
  /**
   * Raw config, exactly as it would arrive from the database — it is parsed by the node's
   * real schema below, so defaults apply and invalid config is rejected here rather than
   * silently reaching the executor.
   */
  config: unknown;
  /** The node's primary input. Also used to build the expression scope. */
  input?: Record<string, unknown>;
  /** Extra nodes visible to expressions, keyed by node name. */
  upstream?: Record<string, Record<string, unknown>>;
  runtime?: Partial<NodeRuntimeOptions>;
  credentials?: Record<string, CredentialData>;
  signal?: AbortSignal;
}

/**
 * Builds a real NodeExecutionContext for a unit test.
 *
 * It uses the *actual* config schema and the *actual* expression resolver, so a test
 * exercises the same normalisation and resolution the engine performs. Only the two things
 * that reach outside the process are substituted: the logger (captured) and the credential
 * resolver (a fixed map).
 */
export function buildNodeContext<TType extends NodeType>(
  options: TestContextOptions<TType>,
): {
  context: NodeExecutionContext<NodeConfigMap[TType]>;
  logs: RecordedLog[];
  credentialCalls: Array<{ id: string; expectedTypes?: readonly string[] }>;
} {
  const label = options.label ?? 'Test Node';
  const inputJson = options.input ?? {};

  // Parse through the real schema: a test must not be able to pass config the engine
  // would have rejected.
  const parsed = NODE_CONFIG_SCHEMAS[options.type].parse(options.config);

  const node: NormalizedWorkflowNode<NodeConfigMap[TType]> = {
    id: 'node-under-test',
    type: options.type,
    position: { x: 0, y: 0 },
    data: {
      label,
      config: parsed as NodeConfigMap[TType],
      runtime: { ...DEFAULT_NODE_RUNTIME_OPTIONS, ...options.runtime },
    },
    normalized: true,
  };

  const scope = createExpressionScope([
    { id: node.id, name: label, data: createNodeData({ ...inputJson }) },
    ...Object.entries(options.upstream ?? {}).map(([name, json], index) => ({
      id: `upstream-${index}`,
      name,
      data: createNodeData(json),
    })),
  ]);

  const logs: RecordedLog[] = [];
  const logger: NodeLogger = {
    debug: (message, meta) => logs.push({ level: 'debug', message, meta }),
    info: (message, meta) => logs.push({ level: 'info', message, meta }),
    warn: (message, meta) => logs.push({ level: 'warn', message, meta }),
    error: (message, meta) => logs.push({ level: 'error', message, meta }),
  };

  const credentialCalls: Array<{ id: string; expectedTypes?: readonly string[] }> = [];
  const credentials: CredentialResolver = {
    resolve: (id, expectedTypes) => {
      credentialCalls.push({ id, expectedTypes });
      const data = options.credentials?.[id];
      if (!data) return Promise.reject(new Error(`Credential "${id}" was not found`));
      return Promise.resolve(data);
    },
  };

  const context: NodeExecutionContext<NodeConfigMap[TType]> = {
    executionId: 'exec-test',
    workflowId: 'wf-test',
    node,
    input: createNodeData({ ...inputJson }),
    upstreamOutputs: {},
    logger,
    expressions: {
      resolve: (value) => resolveExpression(value, scope),
      resolveString: (value) => resolveExpressionToString(value, scope),
      resolveRows: (rows) => resolveExpressionRows(rows, scope),
    },
    credentials,
    ...(options.signal ? { signal: options.signal } : {}),
  };

  return { context, logs, credentialCalls };
}

/** Asserts a node produced the expected `json` payload. */
export function outputJson(result: { output: NodeData }): Record<string, unknown> {
  return result.output.json;
}
