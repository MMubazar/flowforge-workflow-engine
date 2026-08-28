'use client';

import {
  SOCKET_WEBHOOK_TEST_EVENT,
  webhookTestEventSchema,
  type WebhookTestEvent,
} from '@repo/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, type ApiError } from '@/lib/api-client';
import { getExecutionSocket } from '@/lib/socket-client';

export type WebhookTestState = 'idle' | 'waiting' | 'captured';

interface UseWebhookTestResult {
  state: WebhookTestState;
  /** Seconds until the arm expires; 0 when not waiting. */
  secondsLeft: number;
  capture: WebhookTestEvent | null;
  error: string | null;
  arm: () => void;
  cancel: () => void;
  reset: () => void;
}

/**
 * Drives the "Waiting for you to call the Test URL…" flow.
 *
 * The arm lives server-side (Redis, with a TTL), so this hook only mirrors it: it asks
 * the API to arm, counts down locally, and resolves when the capture arrives over the
 * existing Socket.IO connection. That means the tab can be refreshed without leaving a
 * dangling listener, and the arm expires on its own if nobody calls the URL.
 */
export function useWebhookTest(workflowId: string, nodeId: string): UseWebhookTestResult {
  const [state, setState] = useState<WebhookTestState>('idle');
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [capture, setCapture] = useState<WebhookTestEvent | null>(null);
  const [error, setError] = useState<string | null>(null);

  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const stopTimer = useCallback(() => {
    if (timerRef.current !== null) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  // Selecting a different node must not leave the previous one's state on screen.
  useEffect(() => {
    setState('idle');
    setCapture(null);
    setError(null);
    setSecondsLeft(0);
    stopTimer();
  }, [nodeId, stopTimer, workflowId]);

  useEffect(() => stopTimer, [stopTimer]);

  useEffect(() => {
    const socket = getExecutionSocket();

    const handler = (payload: unknown): void => {
      const parsed = webhookTestEventSchema.safeParse(payload);
      if (!parsed.success) return;
      if (parsed.data.workflowId !== workflowId || parsed.data.nodeId !== nodeId) return;

      stopTimer();
      setSecondsLeft(0);
      setCapture(parsed.data);
      setState('captured');
    };

    socket.on(SOCKET_WEBHOOK_TEST_EVENT, handler);
    return () => {
      socket.off(SOCKET_WEBHOOK_TEST_EVENT, handler);
    };
  }, [nodeId, stopTimer, workflowId]);

  const arm = useCallback(() => {
    setError(null);
    setCapture(null);

    void api
      .armWebhookTest(workflowId, nodeId)
      .then(({ expiresInSeconds }) => {
        setState('waiting');
        setSecondsLeft(expiresInSeconds);

        stopTimer();
        timerRef.current = setInterval(() => {
          setSecondsLeft((current) => {
            if (current <= 1) {
              stopTimer();
              setState('idle');
              return 0;
            }
            return current - 1;
          });
        }, 1_000);
      })
      .catch((requestError: ApiError) => {
        setError(requestError.message);
        setState('idle');
      });
  }, [nodeId, stopTimer, workflowId]);

  const cancel = useCallback(() => {
    stopTimer();
    setState('idle');
    setSecondsLeft(0);
    void api.cancelWebhookTest(workflowId, nodeId).catch(() => undefined);
  }, [nodeId, stopTimer, workflowId]);

  const reset = useCallback(() => {
    stopTimer();
    setState('idle');
    setSecondsLeft(0);
    setCapture(null);
    setError(null);
  }, [stopTimer]);

  return { state, secondsLeft, capture, error, arm, cancel, reset };
}
