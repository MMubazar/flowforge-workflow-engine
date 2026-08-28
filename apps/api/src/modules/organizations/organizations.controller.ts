import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Patch, Post } from '@nestjs/common';
import {
  inviteMemberSchema,
  updateMemberRoleSchema,
  updateOrganizationSchema,
  type InviteMemberInput,
  type MemberDto,
  type OrganizationDto,
  type UpdateMemberRoleInput,
  type UpdateOrganizationInput,
} from '@repo/shared';
import { z } from 'zod';
import { ZodValidationPipe, zodBody } from '../../common/pipes/zod-validation.pipe';
import { CurrentAuth, type AuthContext } from '../auth/decorators/current-auth.decorator';
import { RequireCapability } from '../auth/decorators/roles.decorator';
import { OrganizationsService } from './organizations.service';

const userIdPipe = new ZodValidationPipe(z.string().min(1).max(128));

/**
 * The organization is always the caller's own — there is no `:orgId` in the path.
 *
 * That is deliberate: a route that takes an organization id invites the bug where the id
 * is trusted. Scope comes from the verified token, so there is nothing to tamper with.
 */
@Controller('organization')
export class OrganizationsController {
  constructor(private readonly organizations: OrganizationsService) {}

  @Get()
  async find(@CurrentAuth() auth: AuthContext): Promise<OrganizationDto> {
    return this.organizations.find(auth.organizationId);
  }

  @Patch()
  @RequireCapability('MANAGE_ORGANIZATION')
  async update(
    @CurrentAuth() auth: AuthContext,
    @Body(zodBody(updateOrganizationSchema)) body: UpdateOrganizationInput,
  ): Promise<OrganizationDto> {
    return this.organizations.update(auth.organizationId, body);
  }

  @Get('members')
  async listMembers(@CurrentAuth() auth: AuthContext): Promise<MemberDto[]> {
    return this.organizations.listMembers(auth.organizationId);
  }

  @Post('members')
  @RequireCapability('MANAGE_MEMBERS')
  async invite(
    @CurrentAuth() auth: AuthContext,
    @Body(zodBody(inviteMemberSchema)) body: InviteMemberInput,
  ): Promise<MemberDto> {
    return this.organizations.inviteMember(auth.organizationId, body);
  }

  @Patch('members/:userId')
  @RequireCapability('MANAGE_MEMBERS')
  async updateRole(
    @CurrentAuth() auth: AuthContext,
    @Param('userId', userIdPipe) userId: string,
    @Body(zodBody(updateMemberRoleSchema)) body: UpdateMemberRoleInput,
  ): Promise<MemberDto> {
    return this.organizations.updateMemberRole(auth.organizationId, userId, body);
  }

  @Delete('members/:userId')
  @RequireCapability('MANAGE_MEMBERS')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(
    @CurrentAuth() auth: AuthContext,
    @Param('userId', userIdPipe) userId: string,
  ): Promise<void> {
    await this.organizations.removeMember(auth.organizationId, userId);
  }
}
