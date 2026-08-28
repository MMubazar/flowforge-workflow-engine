import { Module } from '@nestjs/common';
import { SchedulesController } from './schedules.controller';
import { SchedulesCoreModule } from './schedules-core.module';

@Module({
  imports: [SchedulesCoreModule],
  controllers: [SchedulesController],
})
export class SchedulesModule {}
