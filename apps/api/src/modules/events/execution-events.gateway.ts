import { Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import {
  ConnectedSocket,
  MessageBody,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
  type OnGatewayConnection,
  type OnGatewayDisconnect,
} from '@nestjs/websockets';
import {
  EXECUTION_EVENT_CHANNEL,
  EXECUTION_SOCKET_NAMESPACE,
  SOCKET_CLIENT_EVENTS,
  SOCKET_SERVER_EVENT,
  SOCKET_WEBHOOK_TEST_EVENT,
  WEBHOOK_TEST_CHANNEL,
  executionEventSchema,
  executionRoom,
  webhookTestEventSchema,
  workflowRoom,
} from '@repo/shared';
import type { Redis } from 'ioredis';
import type { Server, Socket } from 'socket.io';
import { z } from 'zod';
import { RedisService } from '../../redis/redis.service';
import { TokenService } from '../auth/token.service';
import { WorkflowsRepository } from '../workflows/workflows.repository';

/**
 * Bridges the Redis event channel to browser clients.
 *
 * Gateway decorator metadata is static, so the CORS origin is read from the raw
 * environment here; the validated AppConfigService still governs HTTP CORS. Both
 * read the same WEB_ORIGIN variable.
 */
const WEB_ORIGIN = process.env.WEB_ORIGIN ?? 'http://localhost:3000';

const subscribePayloadSchema = z.object({
  workflowId: z.string().min(1).max(128),
});

/** Per-connection state, set during the handshake. */
interface SocketAuth {
  userId: string;
  organizationId: string;
}

type AuthenticatedSocket = Socket & { data: { auth?: SocketAuth } };

@WebSocketGateway({
  namespace: EXECUTION_SOCKET_NAMESPACE,
  cors: { origin: WEB_ORIGIN, credentials: false },
  transports: ['websocket', 'polling'],
})
export class ExecutionEventsGateway
  implements OnGatewayConnection, OnGatewayDisconnect, OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(ExecutionEventsGateway.name);
  private subscriber: Redis | undefined;

  @WebSocketServer()
  private server!: Server;

  constructor(
    private readonly redis: RedisService,
    private readonly tokens: TokenService,
    private readonly workflows: WorkflowsRepository,
  ) {}

  async onModuleInit(): Promise<void> {
    const subscriber = this.redis.createSubscriber();
    this.subscriber = subscriber;

    subscriber.on('message', (channel: string, message: string) => {
      if (channel === EXECUTION_EVENT_CHANNEL) {
        this.broadcast(message);
        return;
      }
      if (channel === WEBHOOK_TEST_CHANNEL) {
        this.broadcastWebhookTest(message);
      }
    });

    await subscriber.subscribe(EXECUTION_EVENT_CHANNEL, WEBHOOK_TEST_CHANNEL);
    this.logger.log(
      `Subscribed to ${EXECUTION_EVENT_CHANNEL} and ${WEBHOOK_TEST_CHANNEL}`,
    );
  }

  async onModuleDestroy(): Promise<void> {
    if (this.subscriber) {
      await this.subscriber
        .unsubscribe(EXECUTION_EVENT_CHANNEL, WEBHOOK_TEST_CHANNEL)
        .catch(() => undefined);
    }
  }

  /**
   * Authenticates the handshake.
   *
   * The token arrives in `handshake.auth.token` (set by the client) rather than a cookie:
   * the API is cross-origin, and a WebSocket upgrade carries cookies without any CSRF
   * protection. An unauthenticated socket is disconnected immediately — it has nothing to
   * subscribe to.
   */
  async handleConnection(client: AuthenticatedSocket): Promise<void> {
    const token = readHandshakeToken(client);

    if (!token) {
      this.logger.debug(`Rejected socket ${client.id}: no token`);
      client.emit('auth:error', { message: 'Sign in to receive live updates' });
      client.disconnect(true);
      return;
    }

    try {
      const claims = await this.tokens.verify(token);
      client.data.auth = { userId: claims.sub, organizationId: claims.orgId };
      this.logger.debug(`Socket ${client.id} authenticated as ${claims.email}`);
    } catch {
      client.emit('auth:error', { message: 'Your session has expired' });
      client.disconnect(true);
    }
  }

  handleDisconnect(client: Socket): void {
    this.logger.debug(`Client disconnected: ${client.id}`);
  }

  /**
   * Joins a workflow's event room — after checking the workflow belongs to the caller's
   * organization. Without that check any authenticated user could subscribe to any
   * workflow id and watch another tenant's executions stream past.
   */
  @SubscribeMessage(SOCKET_CLIENT_EVENTS.SUBSCRIBE_WORKFLOW)
  async handleSubscribe(
    @MessageBody() body: unknown,
    @ConnectedSocket() client: AuthenticatedSocket,
  ): Promise<{ ok: boolean; room?: string; error?: string }> {
    const auth = client.data.auth;
    if (!auth) return { ok: false, error: 'Not authenticated' };

    const parsed = subscribePayloadSchema.safeParse(body);
    if (!parsed.success) return { ok: false, error: 'workflowId is required' };

    try {
      await this.workflows.findByIdOrThrow(parsed.data.workflowId, auth.organizationId);
    } catch {
      // Same answer for "does not exist" and "belongs to someone else".
      return { ok: false, error: 'Workflow not found' };
    }

    const room = workflowRoom(parsed.data.workflowId);
    await client.join(room);
    return { ok: true, room };
  }

  @SubscribeMessage(SOCKET_CLIENT_EVENTS.UNSUBSCRIBE_WORKFLOW)
  handleUnsubscribe(
    @MessageBody() body: unknown,
    @ConnectedSocket() client: AuthenticatedSocket,
  ): { ok: boolean } {
    const parsed = subscribePayloadSchema.safeParse(body);
    if (!parsed.success) return { ok: false };

    void client.leave(workflowRoom(parsed.data.workflowId));
    return { ok: true };
  }

  /**
   * A captured test-webhook payload. Delivered to the workflow room so the editor's
   * "Waiting for you to call the Test URL…" state can resolve into the real payload.
   */
  private broadcastWebhookTest(raw: string): void {
    let payload: unknown;
    try {
      payload = JSON.parse(raw) as unknown;
    } catch {
      this.logger.warn('Discarded a non-JSON webhook test event');
      return;
    }

    const parsed = webhookTestEventSchema.safeParse(payload);
    if (!parsed.success) {
      this.logger.warn(`Discarded a malformed webhook test event: ${parsed.error.message}`);
      return;
    }

    this.server
      .to(workflowRoom(parsed.data.workflowId))
      .emit(SOCKET_WEBHOOK_TEST_EVENT, parsed.data);
  }

  /**
   * Messages arriving off the channel are parsed with the shared schema rather than
   * cast: they cross a process boundary, so a version skew between API and worker
   * shows up as a logged warning instead of a malformed payload in the browser.
   */
  private broadcast(raw: string): void {
    let payload: unknown;
    try {
      payload = JSON.parse(raw) as unknown;
    } catch {
      this.logger.warn('Discarded a non-JSON execution event');
      return;
    }

    const parsed = executionEventSchema.safeParse(payload);
    if (!parsed.success) {
      this.logger.warn(`Discarded a malformed execution event: ${parsed.error.message}`);
      return;
    }

    const event = parsed.data;
    this.server
      .to(workflowRoom(event.workflowId))
      .to(executionRoom(event.executionId))
      .emit(SOCKET_SERVER_EVENT, event);
  }
}

/** Accepts `auth.token` (preferred) or the `Authorization` header on the upgrade. */
function readHandshakeToken(client: Socket): string | null {
  const fromAuth = (client.handshake.auth as { token?: unknown } | undefined)?.token;
  if (typeof fromAuth === 'string' && fromAuth.trim().length > 0) return fromAuth.trim();

  const header = client.handshake.headers.authorization;
  if (typeof header === 'string') {
    const [scheme, value] = header.split(' ');
    if (scheme?.toLowerCase() === 'bearer' && value) return value.trim();
  }

  return null;
}
