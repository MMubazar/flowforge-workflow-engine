'use client';

import {
  EXECUTION_EVENT_TYPES,
  EXECUTION_STATUS,
  NODE_EXECUTION_STATUS,
  NODE_UI_STATE,
  type ExecutionDto,
  type ExecutionEvent,
  type NodeExecutionRecord,
  type NodeUiState,
} from '@repo/shared';
import { create } from 'zustand';

/**
 * A *projection* of server state, not a second copy of it.
 *
 * React Query remains the owner of persisted executions. This store holds the one
 * execution the canvas is currently visualising, because React Flow nodes are
 * rendered deep in the tree and only need "what colour am I right now".
 *
 * Phase 2 makes it live: `applyEvent` folds Socket.IO events into the same shape the
 * REST endpoints return, so a node turns amber the moment it starts and green/red the
 * moment it finishes — without polling, and without a second data model.
 */
interface ExecutionUiState {
  execution: ExecutionDto | null;
  /** Nodes currently executing (between node.started and node.succeeded/failed). */
  runningNodeIds: string[];
  /** Retry counter per node, so the canvas can show "attempt 2/3" live. */
  nodeAttempts: Record<string, number>;
  /** True from the moment a run is queued until execution.finished arrives. */
  isRunning: boolean;

  setExecution: (execution: ExecutionDto | null) => void;
  applyEvent: (event: ExecutionEvent) => void;
  setRunning: (isRunning: boolean) => void;
  clear: () => void;
}

export const useExecutionUiStore = create<ExecutionUiState>((set) => ({
  execution: null,
  runningNodeIds: [],
  nodeAttempts: {},
  isRunning: false,

  setExecution: (execution) =>
    set((state) => {
      /*
       * `POST /run` resolves with a PENDING row, but the worker can finish the run before
       * that response reaches the browser — a three-node workflow takes ~20ms. The events
       * arrive first, and writing the PENDING row over them would strand the panel on
       * "Waiting for a worker" for a run that is already green on the canvas.
       *
       * So a state that is already further along for the *same* execution wins.
       */
      if (
        execution &&
        state.execution?.id === execution.id &&
        statusRank(state.execution.status) > statusRank(execution.status)
      ) {
        return state;
      }

      return {
        execution,
        runningNodeIds: [],
        nodeAttempts: {},
        isRunning:
          execution?.status === EXECUTION_STATUS.PENDING ||
          execution?.status === EXECUTION_STATUS.RUNNING,
      };
    }),

  setRunning: (isRunning) => set({ isRunning }),

  clear: () => set({ execution: null, runningNodeIds: [], nodeAttempts: {}, isRunning: false }),

  applyEvent: (event) =>
    set((state) => {
      /*
       * Events for a different execution must not corrupt the one being viewed — another
       * tab running the same workflow is the obvious case. The exception is a *finished*
       * one: the next run's events legitimately arrive before its own `setExecution`,
       * and dropping them would leave the second run of a session stuck on PENDING.
       */
      if (
        state.execution &&
        state.execution.id !== event.executionId &&
        state.isRunning
      ) {
        return state;
      }

      if (state.execution && state.execution.id !== event.executionId) {
        state = { ...state, execution: null, runningNodeIds: [], nodeAttempts: {} };
      }

      const execution = state.execution ?? emptyExecution(event.executionId, event.workflowId);

      switch (event.type) {
        case EXECUTION_EVENT_TYPES.EXECUTION_STARTED:
          return {
            execution: {
              ...execution,
              status: EXECUTION_STATUS.RUNNING,
              startedAt: execution.startedAt ?? event.at,
              attempts: event.attempt,
            },
            runningNodeIds: [],
            nodeAttempts: {},
            isRunning: true,
          };

        case EXECUTION_EVENT_TYPES.NODE_STARTED:
          return {
            execution,
            runningNodeIds: state.runningNodeIds.includes(event.nodeId)
              ? state.runningNodeIds
              : [...state.runningNodeIds, event.nodeId],
            nodeAttempts: { ...state.nodeAttempts, [event.nodeId]: event.attempt },
            isRunning: true,
          };

        case EXECUTION_EVENT_TYPES.NODE_SKIPPED:
          return {
            execution: {
              ...execution,
              nodeResults: {
                ...execution.nodeResults,
                [event.nodeId]: {
                  status: NODE_EXECUTION_STATUS.SKIPPED,
                  input: null,
                  output: null,
                  error: { message: event.reason, code: 'NODE_SKIPPED' },
                  startedAt: event.at,
                  finishedAt: event.at,
                  durationMs: 0,
                  attempts: 0,
                },
              },
            },
            runningNodeIds: state.runningNodeIds.filter((id) => id !== event.nodeId),
            nodeAttempts: state.nodeAttempts,
            isRunning: true,
          };

        case EXECUTION_EVENT_TYPES.NODE_SUCCEEDED:
        case EXECUTION_EVENT_TYPES.NODE_FAILED:
          return {
            execution: {
              ...execution,
              nodeResults: {
                ...execution.nodeResults,
                [event.nodeId]: event.record as NodeExecutionRecord,
              },
            },
            runningNodeIds: state.runningNodeIds.filter((id) => id !== event.nodeId),
            nodeAttempts: state.nodeAttempts,
            isRunning: true,
          };

        case EXECUTION_EVENT_TYPES.EXECUTION_FINISHED:
          return {
            execution: {
              ...execution,
              status: event.status,
              error: event.error,
              finishedAt: event.finishedAt,
            },
            runningNodeIds: [],
            nodeAttempts: state.nodeAttempts,
            isRunning: false,
          };

        default:
          return state;
      }
    }),
}));

function emptyExecution(id: string, workflowId: string): ExecutionDto {
  return {
    id,
    workflowId,
    status: EXECUTION_STATUS.RUNNING,
    nodeResults: {},
    error: null,
    queuedAt: new Date().toISOString(),
    startedAt: null,
    finishedAt: null,
    attempts: 1,
  };
}

/** Visual state for one canvas node. */
export function selectNodeUiState(state: ExecutionUiState, nodeId: string): NodeUiState {
  if (state.runningNodeIds.includes(nodeId)) return NODE_UI_STATE.RUNNING;

  const record = state.execution?.nodeResults[nodeId];
  if (!record) return NODE_UI_STATE.IDLE;

  switch (record.status) {
    case NODE_EXECUTION_STATUS.SUCCESS:
      return NODE_UI_STATE.SUCCESS;
    case NODE_EXECUTION_STATUS.ERROR:
      return NODE_UI_STATE.ERROR;
    case NODE_EXECUTION_STATUS.RUNNING:
      return NODE_UI_STATE.RUNNING;
    case NODE_EXECUTION_STATUS.SKIPPED:
      return NODE_UI_STATE.SKIPPED;
    default:
      return NODE_UI_STATE.IDLE;
  }
}

/**
 * Progress order of an execution's lifecycle. Used to decide which of two views of the
 * same run is the more advanced one; a run never moves backwards.
 */
function statusRank(status: ExecutionDto['status']): number {
  switch (status) {
    case EXECUTION_STATUS.PENDING:
      return 0;
    case EXECUTION_STATUS.RUNNING:
      return 1;
    default:
      return 2;
  }
}

export function selectNodeRecord(
  state: ExecutionUiState,
  nodeId: string,
): NodeExecutionRecord | null {
  return state.execution?.nodeResults[nodeId] ?? null;
}

/** Live attempt number for a node, or null when it is not retrying. */
export function selectNodeAttempt(state: ExecutionUiState, nodeId: string): number | null {
  const attempt = state.nodeAttempts[nodeId];
  return attempt !== undefined && attempt > 1 ? attempt : null;
}
