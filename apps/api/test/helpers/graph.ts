import { DEFAULT_PORT_ID, NODE_TYPES, type WorkflowEdge, type WorkflowNode } from '@repo/shared';

/**
 * A small, genuinely runnable graph, used by the integration and E2E-adjacent tests:
 *
 *   Webhook Trigger -> Set Data -> Log Output
 *
 * It uses only nodes that need no credential and make no outbound call, so a run can be
 * asserted end to end without a network.
 */
export function sampleGraph(): { nodes: WorkflowNode[]; edges: WorkflowEdge[] } {
  return {
    nodes: [
      {
        id: 'trigger-1',
        type: NODE_TYPES.WEBHOOK_TRIGGER,
        position: { x: 0, y: 0 },
        data: { label: 'Webhook Trigger', config: {} },
      },
      {
        id: 'set-1',
        type: NODE_TYPES.SET_DATA,
        position: { x: 280, y: 0 },
        data: {
          label: 'Set Data',
          config: {
            fields: [
              { key: 'greeting', value: 'Hello {{ $node["Webhook Trigger"].json.name }}' },
            ],
          },
        },
      },
      {
        id: 'log-1',
        type: NODE_TYPES.LOG_OUTPUT,
        position: { x: 560, y: 0 },
        data: { label: 'Log Output', config: {} },
      },
    ] as WorkflowNode[],
    edges: [
      {
        id: 'edge-1',
        source: 'trigger-1',
        target: 'set-1',
        sourceHandle: DEFAULT_PORT_ID,
        targetHandle: DEFAULT_PORT_ID,
      },
      {
        id: 'edge-2',
        source: 'set-1',
        target: 'log-1',
        sourceHandle: DEFAULT_PORT_ID,
        targetHandle: DEFAULT_PORT_ID,
      },
    ],
  };
}

/** The same graph with the trigger removed: valid JSON, invalid workflow. */
export function graphWithoutTrigger(): { nodes: WorkflowNode[]; edges: WorkflowEdge[] } {
  const { nodes, edges } = sampleGraph();
  return {
    nodes: nodes.filter((node) => node.id !== 'trigger-1'),
    edges: edges.filter((edge) => edge.source !== 'trigger-1'),
  };
}
