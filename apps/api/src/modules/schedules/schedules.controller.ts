import { Body, Controller, Post } from '@nestjs/common';
import { cronPreviewSchema, type CronPreviewDto, type CronPreviewInput } from '@repo/shared';
import { zodBody } from '../../common/pipes/zod-validation.pipe';
import { CronService } from './cron.service';

/** Preview is a pure calculation, so any member may call it. */
@Controller('schedules')
export class SchedulesController {
  constructor(private readonly cron: CronService) {}

  /**
   * Next fire times for a cron expression. Computed server-side so the editor's
   * preview uses the same parser and timezone handling as the scheduler.
   */
  @Post('preview')
  preview(@Body(zodBody(cronPreviewSchema)) body: CronPreviewInput): CronPreviewDto {
    return {
      cron: body.cron,
      timezone: body.timezone,
      nextRuns: this.cron.nextRuns(body.cron, body.timezone, body.count),
    };
  }
}
