export const EXECUTION_STATUS = {
  PENDING: 'PENDING',
  RUNNING: 'RUNNING',
  SUCCESS: 'SUCCESS',
  ERROR: 'ERROR',
} as const;

export type ExecutionStatus = (typeof EXECUTION_STATUS)[keyof typeof EXECUTION_STATUS];

export const EXECUTION_STATUS_VALUES = Object.values(EXECUTION_STATUS) as [
  ExecutionStatus,
  ...ExecutionStatus[],
];

export const NODE_EXECUTION_STATUS = {
  RUNNING: 'RUNNING',
  SUCCESS: 'SUCCESS',
  ERROR: 'ERROR',
  /** Reserved: reached once error policies / branching land in Phase 3. */
  SKIPPED: 'SKIPPED',
} as const;

export type NodeExecutionStatus =
  (typeof NODE_EXECUTION_STATUS)[keyof typeof NODE_EXECUTION_STATUS];

export const NODE_EXECUTION_STATUS_VALUES = Object.values(NODE_EXECUTION_STATUS) as [
  NodeExecutionStatus,
  ...NodeExecutionStatus[],
];

/** UI-only state: a node that has never run in the currently loaded execution. */
export const NODE_UI_STATE = {
  IDLE: 'idle',
  RUNNING: 'running',
  SUCCESS: 'success',
  ERROR: 'error',
  /** Not reached: an upstream branch was not taken (Phase 3 error branches). */
  SKIPPED: 'skipped',
} as const;

export type NodeUiState = (typeof NODE_UI_STATE)[keyof typeof NODE_UI_STATE];

export const HTTP_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const;
export type HttpMethod = (typeof HTTP_METHODS)[number];
