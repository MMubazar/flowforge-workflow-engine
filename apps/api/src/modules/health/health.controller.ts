import { Controller, Get } from '@nestjs/common';
import { Public } from '../auth/decorators/public.decorator';
import { PrismaService } from '../../prisma/prisma.service';
import { AnthropicProviderService } from '../execution-engine/ai/anthropic-provider.service';
import { NodeRegistryService } from '../execution-engine/services/node-registry.service';
import { ExecutionQueueService } from '../queue/execution-queue.service';

interface HealthResponse {
  status: 'ok' | 'degraded';
  service: string;
  version: string;
  database: 'up' | 'down';
  queue: 'up' | 'down';
  queueCounts: Record<string, number> | null;
  aiProviderConfigured: boolean;
  registeredNodeTypes: string[];
  uptimeSeconds: number;
}

@Controller('health')
export class HealthController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly registry: NodeRegistryService,
    private readonly queue: ExecutionQueueService,
    private readonly ai: AnthropicProviderService,
  ) {}

  /** Public: a load balancer cannot authenticate, and liveness is not sensitive. */
  @Public()
  @Get()
  async check(): Promise<HealthResponse> {
    let database: 'up' | 'down' = 'up';
    try {
      await this.prisma.$queryRaw`SELECT 1`;
    } catch {
      database = 'down';
    }

    let queue: 'up' | 'down' = 'up';
    let queueCounts: Record<string, number> | null = null;
    try {
      queueCounts = await this.queue.counts();
    } catch {
      queue = 'down';
    }

    return {
      status: database === 'up' && queue === 'up' ? 'ok' : 'degraded',
      service: process.env.SERVICE_NAME ?? 'api',
      // Set from the image tag at build time; useful when two versions are live at once.
      version: process.env.APP_VERSION ?? 'dev',
      database,
      queue,
      queueCounts,
      aiProviderConfigured: this.ai.isConfigured,
      registeredNodeTypes: this.registry.registeredTypes(),
      uptimeSeconds: Math.round(process.uptime()),
    };
  }
}
