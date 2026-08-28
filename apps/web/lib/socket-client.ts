'use client';

import { EXECUTION_SOCKET_NAMESPACE } from '@repo/shared';
import { io, type Socket } from 'socket.io-client';
import { API_URL, getSessionToken } from './api-client';

/**
 * One shared Socket.IO connection for the whole app.
 *
 * A module-level singleton (rather than a connection per hook) matters here: the
 * editor mounts and unmounts panels freely, and reconnect storms would otherwise be
 * easy to cause. Room membership is what varies per view, not the socket.
 */
let socket: Socket | null = null;

/**
 * The gateway authenticates the handshake and only lets a client join rooms for its own
 * organization, so the token is supplied through `auth` — re-read on every reconnect via
 * the callback form, which is what lets a refreshed session recover without a page reload.
 */
export function getExecutionSocket(): Socket {
  if (!socket) {
    socket = io(`${API_URL}${EXECUTION_SOCKET_NAMESPACE}`, {
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionDelay: 500,
      reconnectionDelayMax: 5_000,
      timeout: 10_000,
      auth: (callback: (data: { token: string | null }) => void) => {
        void getSessionToken().then((token) => callback({ token }));
      },
    });
  }
  return socket;
}

/** Used by tests and hot-reload paths; not part of normal operation. */
export function disconnectExecutionSocket(): void {
  socket?.disconnect();
  socket = null;
}
