import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import {
  listExecutionsQuerySchema,
  workflowExportSchema,
  type ExecutionSummaryDto,
  type ListExecutionsQuery,
  type PaginatedDto,
  type RunWorkflowResponseDto,
  type ScheduleStatusDto,
  type WebhookEndpointDto,
  type WorkflowDto,
  type WorkflowExport,
  type WorkflowSummaryDto,
} from '@repo/shared';
import { ZodValidationPipe, zodBody } from '../../common/pipes/zod-validation.pipe';
import { CurrentAuth, type AuthContext } from '../auth/decorators/current-auth.decorator';
import { RequireCapability } from '../auth/decorators/roles.decorator';
import {
  createWorkflowSchema,
  runWorkflowSchema,
  updateWorkflowSchema,
  workflowIdParamSchema,
  type CreateWorkflowInput,
  type RunWorkflowInput,
  type UpdateWorkflowInput,
} from './dto/workflow.dto';
import { WorkflowsService } from './workflows.service';

const idParamPipe = new ZodValidationPipe(workflowIdParamSchema.shape.id);
const listQueryPipe = new ZodValidationPipe(listExecutionsQuerySchema);

/**
 * Read routes need only membership; write routes declare a capability, which the
 * CapabilityGuard checks against the same table the UI uses to disable its buttons.
 */
@Controller('workflows')
export class WorkflowsController {
  constructor(private readonly workflows: WorkflowsService) {}

  @Post()
  @RequireCapability('EDIT_WORKFLOW')
  async create(
    @CurrentAuth() auth: AuthContext,
    @Body(zodBody(createWorkflowSchema)) body: CreateWorkflowInput,
  ): Promise<WorkflowDto> {
    return this.workflows.create(auth.organizationId, body);
  }

  @Get()
  async list(@CurrentAuth() auth: AuthContext): Promise<WorkflowSummaryDto[]> {
    return this.workflows.findAll(auth.organizationId);
  }

  @Get(':id')
  async findOne(
    @CurrentAuth() auth: AuthContext,
    @Param('id', idParamPipe) id: string,
  ): Promise<WorkflowDto> {
    return this.workflows.findOne(id, auth.organizationId);
  }

  @Put(':id')
  @RequireCapability('EDIT_WORKFLOW')
  async update(
    @CurrentAuth() auth: AuthContext,
    @Param('id', idParamPipe) id: string,
    @Body(zodBody(updateWorkflowSchema)) body: UpdateWorkflowInput,
  ): Promise<WorkflowDto> {
    return this.workflows.update(id, auth.organizationId, body);
  }

  @Delete(':id')
  @RequireCapability('DELETE_WORKFLOW')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(
    @CurrentAuth() auth: AuthContext,
    @Param('id', idParamPipe) id: string,
  ): Promise<void> {
    await this.workflows.remove(id, auth.organizationId);
  }

  @Post(':id/duplicate')
  @RequireCapability('EDIT_WORKFLOW')
  async duplicate(
    @CurrentAuth() auth: AuthContext,
    @Param('id', idParamPipe) id: string,
  ): Promise<WorkflowDto> {
    return this.workflows.duplicate(id, auth.organizationId);
  }

  /** Portable document with credential references stripped. */
  @Get(':id/export')
  async exportWorkflow(
    @CurrentAuth() auth: AuthContext,
    @Param('id', idParamPipe) id: string,
  ): Promise<WorkflowExport> {
    return this.workflows.export(id, auth.organizationId);
  }

  @Post('import')
  @RequireCapability('IMPORT_WORKFLOW')
  async importWorkflow(
    @CurrentAuth() auth: AuthContext,
    @Body(zodBody(workflowExportSchema)) body: WorkflowExport,
  ): Promise<WorkflowDto> {
    return this.workflows.import(auth.organizationId, body);
  }

  /** Execution history, newest first. */
  @Get(':id/executions')
  async listExecutions(
    @CurrentAuth() auth: AuthContext,
    @Param('id', idParamPipe) id: string,
    @Query(listQueryPipe) query: ListExecutionsQuery,
  ): Promise<PaginatedDto<ExecutionSummaryDto>> {
    return this.workflows.listExecutions(id, auth.organizationId, query);
  }

  /** Schedule Triggers on this workflow, with their next fire time. */
  @Get(':id/schedules')
  async listSchedules(
    @CurrentAuth() auth: AuthContext,
    @Param('id', idParamPipe) id: string,
  ): Promise<ScheduleStatusDto[]> {
    return this.workflows.listSchedules(id, auth.organizationId);
  }

  /** Webhook Triggers on this workflow, with their production and test paths. */
  @Get(':id/webhooks')
  async listWebhooks(
    @CurrentAuth() auth: AuthContext,
    @Param('id', idParamPipe) id: string,
  ): Promise<WebhookEndpointDto[]> {
    return this.workflows.listWebhooks(id, auth.organizationId);
  }

  /**
   * Queues a run. The returned execution is PENDING — the worker executes it, and the
   * client follows progress over Socket.IO.
   */
  @Post(':id/run')
  @RequireCapability('RUN_WORKFLOW')
  async run(
    @CurrentAuth() auth: AuthContext,
    @Param('id', idParamPipe) id: string,
    @Body(zodBody(runWorkflowSchema)) body: RunWorkflowInput,
  ): Promise<RunWorkflowResponseDto> {
    const execution = await this.workflows.run(id, auth.organizationId, body);
    return { execution };
  }
}
