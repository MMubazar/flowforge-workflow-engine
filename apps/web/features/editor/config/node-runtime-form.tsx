'use client';

import {
  DEFAULT_NODE_RUNTIME_OPTIONS,
  ERROR_PORT_ID,
  NODE_DEFINITIONS,
  NODE_ERROR_POLICIES,
  type NodeErrorPolicy,
  type NodeRuntimeOptions,
  type NodeType,
} from '@repo/shared';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useWorkflowEditorStore } from '@/stores/workflow-editor-store';
import type { EditorNode } from '@/types/editor';
import { Field } from './field';

/**
 * Per-node execution policy. Separate from the node's configuration on purpose:
 * config is *what the node does*, runtime is *how the engine runs it*.
 */
const ERROR_POLICY_HINTS: Record<NodeErrorPolicy, string> = {
  stop: 'The execution fails here. Downstream nodes are skipped.',
  continue:
    'The error is passed downstream as json.error and the workflow keeps going on the main output.',
  errorBranch:
    'The error goes to the node\'s red error output; the main branch is skipped. Connect the error output to a handler.',
};

export function NodeRuntimeForm({ node }: { node: EditorNode }) {
  const updateNodeRuntime = useWorkflowEditorStore((state) => state.updateNodeRuntime);
  const pushHistory = useWorkflowEditorStore((state) => state.pushHistory);

  const runtime: NodeRuntimeOptions = {
    ...DEFAULT_NODE_RUNTIME_OPTIONS,
    ...(node.data.runtime ?? {}),
  };

  const patch = (partial: Partial<NodeRuntimeOptions>): void => {
    updateNodeRuntime(node.id, { ...runtime, ...partial }, { recordHistory: false });
  };

  const retriesEnabled = runtime.maxAttempts > 1;

  const definition = NODE_DEFINITIONS[node.type as NodeType];
  const hasErrorPort = (definition?.outputs ?? []).some((port) => port.id === ERROR_PORT_ID);

  return (
    <div className="space-y-4">
      <Field
        label="On failure"
        error={
          runtime.onError === NODE_ERROR_POLICIES.ERROR_BRANCH && !hasErrorPort
            ? 'This node has no error output, so the branch policy has no effect'
            : undefined
        }
        hint={ERROR_POLICY_HINTS[runtime.onError]}
      >
        <Select
          value={runtime.onError}
          onValueChange={(value) => {
            pushHistory();
            patch({ onError: value as NodeErrorPolicy });
          }}
        >
          <SelectTrigger aria-label="On failure">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={NODE_ERROR_POLICIES.STOP}>Stop the execution</SelectItem>
            <SelectItem value={NODE_ERROR_POLICIES.CONTINUE}>Continue anyway</SelectItem>
            <SelectItem value={NODE_ERROR_POLICIES.ERROR_BRANCH} disabled={!hasErrorPort}>
              Take the error branch
            </SelectItem>
          </SelectContent>
        </Select>
      </Field>

      <Field
        label="Timeout (ms)"
        htmlFor="runtime-timeout"
        hint="Hard deadline for this node. The run fails if it is exceeded."
      >
        <Input
          id="runtime-timeout"
          type="number"
          min={100}
          max={300_000}
          step={500}
          value={runtime.timeoutMs}
          onFocus={pushHistory}
          onChange={(event) => patch({ timeoutMs: Number(event.target.value) })}
        />
      </Field>

      <div className="grid grid-cols-2 gap-2">
        <Field
          label="Max attempts"
          htmlFor="runtime-attempts"
          hint="1 disables retries."
        >
          <Input
            id="runtime-attempts"
            type="number"
            min={1}
            max={5}
            value={runtime.maxAttempts}
            onFocus={pushHistory}
            onChange={(event) => patch({ maxAttempts: Number(event.target.value) })}
          />
        </Field>

        <Field
          label="Backoff (ms)"
          htmlFor="runtime-backoff"
          hint={retriesEnabled ? 'Doubles each attempt.' : 'Used once retries are on.'}
        >
          <Input
            id="runtime-backoff"
            type="number"
            min={100}
            max={60_000}
            step={100}
            value={runtime.backoffMs}
            disabled={!retriesEnabled}
            onFocus={pushHistory}
            onChange={(event) => patch({ backoffMs: Number(event.target.value) })}
          />
        </Field>
      </div>

      <p className="rounded-lg border border-border bg-surface-sunken p-3 text-[11px] leading-relaxed text-muted-foreground">
        Retries happen before the failure policy applies: a node only "fails" once every
        attempt is used up. Retries only fire for transient failures — a timeout, a dropped connection, or a
        429/5xx from a remote service. A bad expression, an invalid config or a 4xx fails
        immediately, because retrying it would change nothing.
        {retriesEnabled && (
          <>
            {' '}
            With these settings the delays are{' '}
            <span className="font-mono">
              {Array.from({ length: runtime.maxAttempts - 1 }, (_, index) =>
                `${runtime.backoffMs * 2 ** index}ms`,
              ).join(', ')}
            </span>
            .
          </>
        )}
      </p>
    </div>
  );
}
