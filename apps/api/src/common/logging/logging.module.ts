import { Global, Module } from '@nestjs/common';
import { HttpLoggingInterceptor } from './http-logging.interceptor';
import { PinoLoggerService } from './pino-logger.service';

/**
 * Global so any service can inject the logger for a child instance, and so the worker gets
 * the same structured output as the API without duplicating configuration.
 */
@Global()
@Module({
  providers: [PinoLoggerService, HttpLoggingInterceptor],
  exports: [PinoLoggerService, HttpLoggingInterceptor],
})
export class LoggingModule {}
