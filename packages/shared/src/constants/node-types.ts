/**
 * The catalogue of node types the platform knows about.
 *
 * Adding an integration means: add a type here, add its Zod config schema, add
 * its definition (ports/category/icon), and register one executor in the API's
 * NodeRegistry. Nothing in the execution engine itself changes.
 */
export const NODE_TYPES = {
  // Phase 1
  WEBHOOK_TRIGGER: 'webhookTrigger',
  HTTP_REQUEST: 'httpRequest',
  SET_DATA: 'setData',
  LOG_OUTPUT: 'logOutput',
  // Phase 2
  AI_MODEL: 'aiModel',
  CODE: 'code',
  GMAIL_SEND_MESSAGE: 'gmailSendMessage',
  GOOGLE_SHEETS_APPEND_ROW: 'googleSheetsAppendRow',
  // Phase 3
  SCHEDULE_TRIGGER: 'scheduleTrigger',
} as const;

export type NodeType = (typeof NODE_TYPES)[keyof typeof NODE_TYPES];

export const NODE_TYPE_VALUES = Object.values(NODE_TYPES) as [NodeType, ...NodeType[]];

export function isNodeType(value: unknown): value is NodeType {
  return typeof value === 'string' && (NODE_TYPE_VALUES as readonly string[]).includes(value);
}

export const NODE_CATEGORIES = {
  TRIGGERS: 'triggers',
  ACTIONS: 'actions',
  UTILITIES: 'utilities',
} as const;

export type NodeCategory = (typeof NODE_CATEGORIES)[keyof typeof NODE_CATEGORIES];

export const NODE_CATEGORY_ORDER: readonly NodeCategory[] = [
  NODE_CATEGORIES.TRIGGERS,
  NODE_CATEGORIES.ACTIONS,
  NODE_CATEGORIES.UTILITIES,
];

export const NODE_CATEGORY_LABELS: Record<NodeCategory, string> = {
  [NODE_CATEGORIES.TRIGGERS]: 'Triggers',
  [NODE_CATEGORIES.ACTIONS]: 'Actions',
  [NODE_CATEGORIES.UTILITIES]: 'Utilities',
};

/**
 * Phase 1 nodes have a single logical port on each side. The id is persisted on
 * edges (`sourceHandle` / `targetHandle`) so typed/multi-port nodes (error
 * branches, conditional outputs) can be introduced later without a migration.
 */
export const DEFAULT_PORT_ID = 'main';

/**
 * Second output port used by the `errorBranch` error policy (Phase 3). Declared on
 * every node that can fail mid-flow, so an edge can be attached to it in the editor
 * and the validator can accept `sourceHandle: 'error'`.
 */
export const ERROR_PORT_ID = 'error';
