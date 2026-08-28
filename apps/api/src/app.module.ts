import { Module, type MiddlewareConsumer, type NestModule } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { LoggingModule } from './common/logging/logging.module';
import { RequestContextMiddleware } from './common/logging/request-context.middleware';
import { AppConfigModule } from './config/config.module';
import { PrismaModule } from './prisma/prisma.module';
import { RedisModule } from './redis/redis.module';
import { AuthModule } from './modules/auth/auth.module';
import { CapabilityGuard } from './modules/auth/guards/capability.guard';
import { JwtAuthGuard } from './modules/auth/guards/jwt-auth.guard';
import { CredentialsModule } from './modules/credentials/credentials.module';
import { MetricsModule } from './modules/metrics/metrics.module';
import { QueueDashboardModule } from './modules/queue-dashboard/queue-dashboard.module';
import { OrganizationsModule } from './modules/organizations/organizations.module';
import { TemplatesModule } from './modules/templates/templates.module';
import { ExecutionEngineModule } from './modules/execution-engine/execution-engine.module';
import { ExecutionEventsModule } from './modules/events/execution-events.module';
import { ExecutionsModule } from './modules/executions/executions.module';
import { HealthModule } from './modules/health/health.module';
import { LauncherModule } from './modules/launcher/launcher.module';
import { QueueModule } from './modules/queue/queue.module';
import { SchedulesModule } from './modules/schedules/schedules.module';
import { WebhooksModule } from './modules/webhooks/webhooks.module';
import { WorkflowsModule } from './modules/workflows/workflows.module';

/**
 * API process.
 *
 * Layering (§41) with the Phase 2 additions:
 *   AuthModule         (accounts, organizations, session tokens — global)
 *   WorkflowsModule / WebhooksModule (API surface)
 *     -> LauncherModule: validate -> create PENDING execution -> enqueue
 *   SchedulesModule    (cron preview; reconciliation lives in SchedulesCoreModule)
 *   CredentialsModule  (encrypted store + Google OAuth2; no endpoint returns a secret)
 *   ExecutionEventsModule (Redis channels -> Socket.IO rooms)
 *
 * The API no longer executes workflows: that lives in apps/worker. It still binds
 * the engine because it needs the validator, and because the Code node's runner is
 * deliberately the "unavailable" one here — user JavaScript never runs in the
 * web-facing process.
 */
@Module({
  imports: [
    AppConfigModule,
    LoggingModule,
    PrismaModule,
    RedisModule,
    AuthModule,
    OrganizationsModule,
    ExecutionsModule,
    ExecutionEngineModule.forRoot(),
    QueueModule,
    LauncherModule,
    ExecutionEventsModule,
    CredentialsModule,
    SchedulesModule,
    WebhooksModule,
    WorkflowsModule,
    TemplatesModule,
    HealthModule,
    MetricsModule,
    QueueDashboardModule,
  ],
  providers: [
    /*
     * Authentication is the default for every route: JwtAuthGuard runs first and rejects
     * anything without a valid session unless the handler is marked `@Public()`, then
     * CapabilityGuard enforces `@RequireCapability(...)`. Registering them globally means
     * a new controller is protected the moment it is added — the safe direction for an
     * omission.
     */
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: CapabilityGuard },
  ],
})
export class AppModule implements NestModule {
  /**
   * The correlation middleware must run before anything else, so that guards, handlers and
   * even the exception filter all log under the same request id.
   */
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(RequestContextMiddleware).forRoutes('*');
  }
}
