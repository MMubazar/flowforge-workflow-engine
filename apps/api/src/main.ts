import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { HttpLoggingInterceptor } from './common/logging/http-logging.interceptor';
import { PinoLoggerService } from './common/logging/pino-logger.service';
import { AppConfigService } from './config/app-config.service';

async function bootstrap(): Promise<void> {
  /*
   * `bufferLogs` holds Nest's own startup lines until the Pino logger is installed, so
   * boot output is structured too rather than being the only unstructured part of the log.
   */
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bufferLogs: true });

  const pinoLogger = app.get(PinoLoggerService);
  app.useLogger(pinoLogger);
  app.flushLogs();

  const config = app.get(AppConfigService);
  const logger = new Logger('Bootstrap');

  app.useGlobalFilters(new AllExceptionsFilter());
  app.useGlobalInterceptors(app.get(HttpLoggingInterceptor));
  app.enableShutdownHooks();

  /*
   * Workflow graphs and webhook payloads are both larger than Express's 100kb default.
   * The webhook route additionally enforces WEBHOOK_MAX_BODY_BYTES per request, so this
   * is only the outer ceiling.
   */
  app.useBodyParser('json', { limit: '2mb' });

  app.enableCors({
    origin: config.webOrigin,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    credentials: false,
  });

  await app.listen(config.port);

  logger.log(`API listening on http://localhost:${config.port}`);
  logger.log(`CORS origin: ${config.webOrigin}`);
  if (config.httpNode.allowPrivateNetwork) {
    logger.warn(
      'HTTP_NODE_ALLOW_PRIVATE_NETWORK=true — the HTTP Request node can reach private networks. Never enable this in production.',
    );
  }
}

void bootstrap();
