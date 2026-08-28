import {
  Controller,
  ForbiddenException,
  Get,
  Header,
  Query,
  UnauthorizedException,
  Req,
} from '@nestjs/common';
import type { MetricsSnapshot } from '@repo/shared';
import type { Request } from 'express';
import { z } from 'zod';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { AppConfigService } from '../../config/app-config.service';
import { CurrentAuth, type AuthContext } from '../auth/decorators/current-auth.decorator';
import { Public } from '../auth/decorators/public.decorator';
import { extractBearer } from '../auth/guards/jwt-auth.guard';
import { MetricsService } from './metrics.service';

const windowQueryPipe = new ZodValidationPipe(
  z.object({ windowMinutes: z.coerce.number().int().min(1).max(1_440).default(60) }),
);

@Controller('metrics')
export class MetricsController {
  constructor(
    private readonly metrics: MetricsService,
    private readonly config: AppConfigService,
  ) {}

  /**
   * Prometheus scrape endpoint. Instance-wide (not tenant-scoped) — that is what a
   * monitoring system wants, and the reason it is protected separately from user sessions.
   *
   * A scraper cannot hold a user session, so it authenticates with `METRICS_TOKEN`. If that
   * is unset the endpoint is **disabled** rather than left open: an unauthenticated metrics
   * endpoint leaks execution volume and failure rates to anyone who can reach the port.
   */
  @Public()
  @Get()
  @Header('content-type', 'text/plain; version=0.0.4; charset=utf-8')
  @Header('cache-control', 'no-store')
  async prometheus(@Req() request: Request): Promise<string> {
    const expected = this.config.metricsToken;
    if (!expected) {
      throw new ForbiddenException(
        'The Prometheus endpoint is disabled. Set METRICS_TOKEN to enable it.',
      );
    }

    const provided = extractBearer(request.headers.authorization);
    if (provided !== expected) {
      throw new UnauthorizedException('Invalid metrics token');
    }

    return this.metrics.prometheus();
  }

  /** Tenant-scoped numbers for the dashboard. Any member may read their own workspace. */
  @Get('summary')
  async summary(
    @CurrentAuth() auth: AuthContext,
    @Query(windowQueryPipe) query: { windowMinutes: number },
  ): Promise<MetricsSnapshot> {
    return this.metrics.snapshot({
      organizationId: auth.organizationId,
      windowMinutes: query.windowMinutes,
    });
  }
}
