import { Module } from '@nestjs/common';
import { CronService } from './cron.service';
import { ScheduleQueueService } from './schedule-queue.service';
import { ScheduleSyncService } from './schedule-sync.service';

/** Scheduling without an HTTP surface; imported by both the API and the worker. */
@Module({
  providers: [CronService, ScheduleQueueService, ScheduleSyncService],
  exports: [CronService, ScheduleQueueService, ScheduleSyncService],
})
export class SchedulesCoreModule {}
