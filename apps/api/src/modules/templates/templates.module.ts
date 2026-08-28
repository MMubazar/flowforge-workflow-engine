import { Module } from '@nestjs/common';
import { WorkflowsModule } from '../workflows/workflows.module';
import { TemplatesController } from './templates.controller';

@Module({
  imports: [WorkflowsModule],
  controllers: [TemplatesController],
})
export class TemplatesModule {}
