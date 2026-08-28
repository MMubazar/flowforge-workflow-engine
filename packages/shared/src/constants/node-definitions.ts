import type { NodePortDefinition } from '../types/node';
import {
  DEFAULT_PORT_ID,
  ERROR_PORT_ID,
  NODE_CATEGORIES,
  NODE_TYPES,
  type NodeCategory,
  type NodeType,
} from './node-types';

/**
 * Declarative, transport-agnostic description of a node type. Shared by:
 *  - the sidebar / canvas (label, description, icon, category, port count)
 *  - the graph validator (isTrigger, valid handle ids)
 * so the UI and the engine can never disagree about a node's shape.
 */
export interface NodeDefinition {
  type: NodeType;
  label: string;
  description: string;
  category: NodeCategory;
  /** Lucide icon name; the web app maps this to a component. */
  icon: string;
  isTrigger: boolean;
  inputs: NodePortDefinition[];
  outputs: NodePortDefinition[];
}

const mainPort = (label = 'Main'): NodePortDefinition => ({
  id: DEFAULT_PORT_ID,
  label,
  dataType: 'main',
});

/**
 * Failure output. Present on every node that performs work mid-flow so a workflow can
 * route failures (`onError: 'errorBranch'`) instead of stopping. Triggers do not have
 * one — there is nothing upstream to fall back to — and terminal nodes have no outputs
 * at all.
 */
const errorPort = (): NodePortDefinition => ({
  id: ERROR_PORT_ID,
  label: 'Error',
  dataType: 'main',
});

export const NODE_DEFINITIONS: Record<NodeType, NodeDefinition> = {
  [NODE_TYPES.WEBHOOK_TRIGGER]: {
    type: NODE_TYPES.WEBHOOK_TRIGGER,
    label: 'Webhook Trigger',
    description: 'Starts the workflow with incoming data',
    category: NODE_CATEGORIES.TRIGGERS,
    icon: 'webhook',
    isTrigger: true,
    inputs: [],
    outputs: [mainPort()],
  },
  [NODE_TYPES.SCHEDULE_TRIGGER]: {
    type: NODE_TYPES.SCHEDULE_TRIGGER,
    label: 'Schedule Trigger',
    description: 'Runs the workflow on a cron schedule',
    category: NODE_CATEGORIES.TRIGGERS,
    icon: 'clock',
    isTrigger: true,
    inputs: [],
    outputs: [mainPort()],
  },
  [NODE_TYPES.HTTP_REQUEST]: {
    type: NODE_TYPES.HTTP_REQUEST,
    label: 'HTTP Request',
    description: 'Send an HTTP request',
    category: NODE_CATEGORIES.ACTIONS,
    icon: 'globe',
    isTrigger: false,
    inputs: [mainPort()],
    outputs: [mainPort(), errorPort()],
  },
  [NODE_TYPES.SET_DATA]: {
    type: NODE_TYPES.SET_DATA,
    label: 'Set Data',
    description: 'Build or reshape a JSON object',
    category: NODE_CATEGORIES.ACTIONS,
    icon: 'braces',
    isTrigger: false,
    inputs: [mainPort()],
    outputs: [mainPort(), errorPort()],
  },
  [NODE_TYPES.AI_MODEL]: {
    type: NODE_TYPES.AI_MODEL,
    label: 'AI Model',
    description: 'Prompt a Claude model',
    category: NODE_CATEGORIES.ACTIONS,
    icon: 'sparkles',
    isTrigger: false,
    inputs: [mainPort()],
    outputs: [mainPort(), errorPort()],
  },
  [NODE_TYPES.CODE]: {
    type: NODE_TYPES.CODE,
    label: 'Code',
    description: 'Transform data with sandboxed JavaScript',
    category: NODE_CATEGORIES.UTILITIES,
    icon: 'code',
    isTrigger: false,
    inputs: [mainPort()],
    outputs: [mainPort(), errorPort()],
  },
  [NODE_TYPES.GMAIL_SEND_MESSAGE]: {
    type: NODE_TYPES.GMAIL_SEND_MESSAGE,
    label: 'Gmail Send Message',
    description: 'Send an email through Gmail',
    category: NODE_CATEGORIES.ACTIONS,
    icon: 'mail',
    isTrigger: false,
    inputs: [mainPort()],
    outputs: [mainPort(), errorPort()],
  },
  [NODE_TYPES.GOOGLE_SHEETS_APPEND_ROW]: {
    type: NODE_TYPES.GOOGLE_SHEETS_APPEND_ROW,
    label: 'Google Sheets Append Row',
    description: 'Append a row to a spreadsheet',
    category: NODE_CATEGORIES.ACTIONS,
    icon: 'table',
    isTrigger: false,
    inputs: [mainPort()],
    outputs: [mainPort(), errorPort()],
  },
  [NODE_TYPES.LOG_OUTPUT]: {
    type: NODE_TYPES.LOG_OUTPUT,
    label: 'Log Output',
    description: 'Inspect data at the end of a branch',
    category: NODE_CATEGORIES.UTILITIES,
    icon: 'terminal',
    isTrigger: false,
    inputs: [mainPort()],
    outputs: [],
  },
};

export const NODE_DEFINITION_LIST: NodeDefinition[] = Object.values(NODE_DEFINITIONS);

export function getNodeDefinition(type: NodeType): NodeDefinition {
  return NODE_DEFINITIONS[type];
}

export function isTriggerNodeType(type: NodeType): boolean {
  return NODE_DEFINITIONS[type].isTrigger;
}

export function nodeDefinitionsByCategory(category: NodeCategory): NodeDefinition[] {
  return NODE_DEFINITION_LIST.filter((definition) => definition.category === category);
}
