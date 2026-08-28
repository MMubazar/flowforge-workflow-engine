import { Controller, Get, Param } from '@nestjs/common';
import { workflowIdParamSchema, type ExecutionDto } from '@repo/shared';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { CurrentAuth, type AuthContext } from '../auth/decorators/current-auth.decorator';
import { ExecutionsService } from './executions.service';

const idParamPipe = new ZodValidationPipe(workflowIdParamSchema.shape.id);

@Controller('executions')
export class ExecutionsController {
  constructor(private readonly executions: ExecutionsService) {}

  /**
   * Phase 2: the client polls or re-fetches this after a reconnect, since the run is
   * asynchronous and Socket.IO events can be missed while the tab was closed.
   */
  @Get(':id')
  async findOne(
    @CurrentAuth() auth: AuthContext,
    @Param('id', idParamPipe) id: string,
  ): Promise<ExecutionDto> {
    const execution = await this.executions.findByIdOrThrow(id, auth.organizationId);
    return this.executions.toDto(execution);
  }
}
