import { Injectable, Logger } from '@nestjs/common';
import { WEBHOOK_TEST_CHANNEL, webhookTestEventSchema } from '@repo/shared';
import { AppConfigService } from '../../config/app-config.service';
import { RedisService } from '../../redis/redis.service';

/**
 * Arming state for test webhooks.
 *
 * Test mode exists so a user can point a third-party service at a URL and *see* the
 * payload before committing the workflow to production. It is armed explicitly from the
 * editor and expires on its own, which matters for two reasons:
 *
 *  - an un-armed test URL is inert, so a leaked test URL cannot be used to trigger runs;
 *  - the arm is stored in Redis rather than in process memory, so it works with several
 *    API instances behind a load balancer and survives a restart.
 *
 * The arm is single-use: consuming it is an atomic read-and-delete, so two simultaneous
 * calls cannot both be accepted.
 */
@Injectable()
export class WebhookTestRegistryService {
  private readonly logger = new Logger(WebhookTestRegistryService.name);

  constructor(
    private readonly redis: RedisService,
    private readonly config: AppConfigService,
  ) {}

  async arm(workflowId: string, nodeId: string): Promise<{ expiresInSeconds: number }> {
    const ttl = this.config.webhook.testTtlSeconds;
    await this.redis.client.set(key(workflowId, nodeId), '1', 'EX', ttl);

    this.logger.log(`Armed test webhook ${workflowId}/${nodeId} for ${ttl}s`);
    return { expiresInSeconds: ttl };
  }

  async disarm(workflowId: string, nodeId: string): Promise<void> {
    await this.redis.client.del(key(workflowId, nodeId));
  }

  /** Atomically consumes the arm. Returns false when the URL was not armed. */
  async consume(workflowId: string, nodeId: string): Promise<boolean> {
    const value = await this.redis.getDelete(key(workflowId, nodeId));
    return value !== null;
  }

  async isArmed(workflowId: string, nodeId: string): Promise<boolean> {
    return (await this.redis.client.exists(key(workflowId, nodeId))) === 1;
  }

  /**
   * Publishes the captured payload so the editor can display it. Goes through the same
   * Redis-channel-to-Socket.IO path as execution events, so the API instance holding the
   * user's WebSocket does not have to be the one that received the webhook.
   */
  async publishCapture(params: {
    workflowId: string;
    nodeId: string;
    payload: Record<string, unknown>;
    executionId: string | null;
  }): Promise<void> {
    const event = webhookTestEventSchema.parse({
      workflowId: params.workflowId,
      nodeId: params.nodeId,
      at: new Date().toISOString(),
      payload: params.payload,
      executionId: params.executionId,
    });

    await this.redis.publisher
      .publish(WEBHOOK_TEST_CHANNEL, JSON.stringify(event))
      .catch((error: unknown) => {
        // The execution still ran; only the live preview is lost.
        this.logger.warn(
          `Could not publish the test capture: ${
            error instanceof Error ? error.message : 'unknown error'
          }`,
        );
      });
  }
}

function key(workflowId: string, nodeId: string): string {
  return `flowforge:webhook-test:${workflowId}:${nodeId}`;
}
