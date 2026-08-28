'use client';

import {
  EXECUTION_EVENT_TYPES,
  SOCKET_CLIENT_EVENTS,
  SOCKET_SERVER_EVENT,
  executionEventSchema,
} from '@repo/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { getExecutionSocket } from '@/lib/socket-client';
import { useExecutionUiStore } from '@/stores/execution-ui-store';
import { queryKeys } from './use-workflow-queries';

interface ExecutionEventsState {
  /** Drives the "Live"/"Offline" indicator in the toolbar. */
  connected: boolean;
}

/**
 * Subscribes the editor to its workflow's execution events.
 *
 * Two responsibilities, deliberately kept together because they are two halves of
 * the same signal:
 *  - fold each event into the execution UI store (live node status on the canvas);
 *  - invalidate the React Query caches that just went stale (history list, execution
 *    detail) when a run finishes, so the server stays the source of truth.
 *
 * Events are parsed with the shared schema rather than trusted: they cross a process
 * boundary, and a version skew between web and API should be a dropped event with a
 * console warning, not a corrupted UI.
 */
export function useExecutionEvents(workflowId: string): ExecutionEventsState {
  const [connected, setConnected] = useState(false);
  const applyEvent = useExecutionUiStore((state) => state.applyEvent);
  const queryClient = useQueryClient();

  useEffect(() => {
    const socket = getExecutionSocket();

    const subscribe = (): void => {
      socket.emit(SOCKET_CLIENT_EVENTS.SUBSCRIBE_WORKFLOW, { workflowId });
    };

    const handleConnect = (): void => {
      setConnected(true);
      subscribe();
    };

    const handleDisconnect = (): void => setConnected(false);

    const handleEvent = (payload: unknown): void => {
      const parsed = executionEventSchema.safeParse(payload);
      if (!parsed.success) {
        console.warn('Ignored a malformed execution event', parsed.error.issues);
        return;
      }

      const event = parsed.data;
      applyEvent(event);

      if (event.type === EXECUTION_EVENT_TYPES.EXECUTION_FINISHED) {
        void queryClient.invalidateQueries({
          queryKey: queryKeys.workflowExecutions(event.workflowId),
        });
        void queryClient.invalidateQueries({
          queryKey: queryKeys.execution(event.executionId),
        });
      }
    };

    socket.on('connect', handleConnect);
    socket.on('disconnect', handleDisconnect);
    socket.on(SOCKET_SERVER_EVENT, handleEvent);

    if (socket.connected) handleConnect();

    return () => {
      socket.emit(SOCKET_CLIENT_EVENTS.UNSUBSCRIBE_WORKFLOW, { workflowId });
      socket.off('connect', handleConnect);
      socket.off('disconnect', handleDisconnect);
      socket.off(SOCKET_SERVER_EVENT, handleEvent);
    };
  }, [applyEvent, queryClient, workflowId]);

  return { connected };
}
