import { BadRequestException, Body, Controller, Get, Param, Post } from '@nestjs/common';
import {
  WORKFLOW_TEMPLATES,
  findTemplate,
  stripCredentialReferences,
  type WorkflowDto,
  type WorkflowTemplate,
} from '@repo/shared';
import { z } from 'zod';
import { ZodValidationPipe, zodBody } from '../../common/pipes/zod-validation.pipe';
import { CurrentAuth, type AuthContext } from '../auth/decorators/current-auth.decorator';
import { RequireCapability } from '../auth/decorators/roles.decorator';
import { WorkflowsService } from '../workflows/workflows.service';

const idPipe = new ZodValidationPipe(z.string().min(1).max(128));
const instantiateSchema = z.object({ name: z.string().trim().min(1).max(120).optional() });

/**
 * Built-in templates.
 *
 * The catalogue is static data from @repo/shared, so listing needs no database and a
 * template cannot drift from the node schemas it is written against. Instantiating is a
 * normal workflow create in the caller's organization — templates are a starting point,
 * not a linked entity, so editing a workflow never mutates a template.
 */
@Controller('templates')
export class TemplatesController {
  constructor(private readonly workflows: WorkflowsService) {}

  @Get()
  list(): WorkflowTemplate[] {
    return WORKFLOW_TEMPLATES;
  }

  @Post(':id/instantiate')
  @RequireCapability('EDIT_WORKFLOW')
  async instantiate(
    @CurrentAuth() auth: AuthContext,
    @Param('id', idPipe) id: string,
    @Body(zodBody(instantiateSchema)) body: { name?: string },
  ): Promise<WorkflowDto> {
    const template = findTemplate(id);
    if (!template) {
      throw new BadRequestException(`No template with id "${id}"`);
    }

    return this.workflows.create(auth.organizationId, {
      name: body.name?.trim() || template.name,
      // Templates ship with null credential ids already; stripping again keeps the
      // guarantee local to this call rather than relying on the catalogue's discipline.
      nodes: stripCredentialReferences(template.nodes),
      edges: template.edges,
    });
  }
}
