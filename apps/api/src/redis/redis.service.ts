import { Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import Redis, { type RedisOptions } from 'ioredis';
import { AppConfigService } from '../config/app-config.service';

/**
 * Owns every Redis connection in the process.
 *
 * Three distinct connections are needed and must not be shared:
 *  - `client`      general commands + BullMQ queue/worker
 *  - `subscriber`  a connection in subscribe mode cannot issue other commands
 *  - `publisher`   plain client used only for PUBLISH
 *
 * BullMQ requires `maxRetriesPerRequest: null` on the connection it uses for
 * blocking commands, so that is the default here.
 */
@Injectable()
export class RedisService implements OnModuleDestroy {
  private readonly logger = new Logger(RedisService.name);
  private readonly connections: Redis[] = [];

  private clientInstance: Redis | undefined;
  private publisherInstance: Redis | undefined;

  constructor(private readonly config: AppConfigService) {}

  get client(): Redis {
    if (!this.clientInstance) this.clientInstance = this.create('client');
    return this.clientInstance;
  }

  get publisher(): Redis {
    if (!this.publisherInstance) this.publisherInstance = this.create('publisher');
    return this.publisherInstance;
  }

  /** A fresh connection dedicated to subscribe mode. */
  createSubscriber(): Redis {
    return this.create('subscriber');
  }

  /** BullMQ takes a connection it can own; give it its own. */
  createQueueConnection(): Redis {
    return this.create('bullmq');
  }

  /**
   * Atomic read-and-delete for single-use tokens (OAuth state, armed test webhooks).
   *
   * Redis's own GETDEL only exists from 6.2, and refusing to run on 6.0 for the sake of
   * one command would be a poor trade — this Lua script is atomic on every version from
   * 2.6 and behaves identically.
   */
  async getDelete(key: string): Promise<string | null> {
    const result: unknown = await this.client.eval(
      "local value = redis.call('GET', KEYS[1]); " +
        "if value then redis.call('DEL', KEYS[1]); end; " +
        'return value',
      1,
      key,
    );
    return typeof result === 'string' ? result : null;
  }

  private create(role: string): Redis {
    const options: RedisOptions = {
      // Required by BullMQ for blocking commands; harmless for the others.
      maxRetriesPerRequest: null,
      enableReadyCheck: true,
      retryStrategy: (attempt) => Math.min(attempt * 200, 5_000),
      connectionName: `flowforge:${role}`,
    };

    const connection = new Redis(this.config.redisUrl, options);
    connection.on('error', (error: Error) => {
      // ioredis reconnects on its own; log once per error without crashing.
      this.logger.warn(`Redis (${role}) error: ${error.message}`);
    });
    connection.on('ready', () => this.logger.log(`Redis (${role}) connected`));

    this.connections.push(connection);
    return connection;
  }

  async onModuleDestroy(): Promise<void> {
    await Promise.all(
      this.connections.map(async (connection) => {
        try {
          await connection.quit();
        } catch {
          connection.disconnect();
        }
      }),
    );
  }
}
