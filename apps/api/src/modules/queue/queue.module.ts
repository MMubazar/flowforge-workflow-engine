import { Module } from '@nestjs/common';
import { ExecutionQueueService } from './execution-queue.service';

@Module({
  providers: [ExecutionQueueService],
  exports: [ExecutionQueueService],
})
export class QueueModule {}
