import { NODE_TYPE_VALUES } from '@repo/shared';
import type { NodeTypes } from '@xyflow/react';
import { WorkflowNodeCard } from './workflow-node-card';

/**
 * Every node type renders through the same definition-driven component, so this map
 * is generated rather than hand-maintained. If a node ever needs bespoke chrome, it
 * can be overridden here without changing the canvas.
 */
export const nodeTypes: NodeTypes = Object.fromEntries(
  NODE_TYPE_VALUES.map((type) => [type, WorkflowNodeCard]),
) as NodeTypes;

export const NODE_DRAG_MIME = 'application/x-flowforge-node';
