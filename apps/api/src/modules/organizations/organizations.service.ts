import { BadRequestException, ConflictException, Injectable, Logger } from '@nestjs/common';
import {
  ORG_ROLES,
  type InviteMemberInput,
  type MemberDto,
  type OrganizationDto,
  type OrgRole,
  type UpdateMemberRoleInput,
  type UpdateOrganizationInput,
} from '@repo/shared';
import { ResourceNotFoundException } from '../../common/exceptions/resource-not-found.exception';
import { toIso } from '../../common/utils/serialization';
import { PrismaService } from '../../prisma/prisma.service';
import { PasswordService } from '../auth/password.service';

/**
 * Members and organization settings.
 *
 * The rule that shapes this file: an organization must never end up with zero owners. That
 * is checked on every role change and removal, including an owner acting on themselves —
 * otherwise a workspace becomes permanently unmanageable with one careless click.
 */
@Injectable()
export class OrganizationsService {
  private readonly logger = new Logger(OrganizationsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly passwords: PasswordService,
  ) {}

  async find(organizationId: string): Promise<OrganizationDto> {
    const organization = await this.prisma.organization.findUnique({
      where: { id: organizationId },
    });
    if (!organization) throw ResourceNotFoundException.organization(organizationId);

    return {
      id: organization.id,
      name: organization.name,
      slug: organization.slug,
      createdAt: toIso(organization.createdAt),
    };
  }

  async update(
    organizationId: string,
    input: UpdateOrganizationInput,
  ): Promise<OrganizationDto> {
    await this.find(organizationId);
    const organization = await this.prisma.organization.update({
      where: { id: organizationId },
      data: { name: input.name },
    });

    return {
      id: organization.id,
      name: organization.name,
      slug: organization.slug,
      createdAt: toIso(organization.createdAt),
    };
  }

  async listMembers(organizationId: string): Promise<MemberDto[]> {
    const memberships = await this.prisma.membership.findMany({
      where: { organizationId },
      include: { user: true },
      orderBy: { createdAt: 'asc' },
    });

    return memberships.map((membership) => ({
      userId: membership.userId,
      email: membership.user.email,
      name: membership.user.name,
      role: membership.role as OrgRole,
      joinedAt: toIso(membership.createdAt),
    }));
  }

  /**
   * Adds a member.
   *
   * There is no email delivery in this phase, so "invite" means one of two things: add an
   * existing account, or create an account with a password the owner sets and communicates
   * out of band. That is stated plainly in the UI rather than pretending an email was sent.
   */
  async inviteMember(organizationId: string, input: InviteMemberInput): Promise<MemberDto> {
    let user = await this.prisma.user.findUnique({ where: { email: input.email } });

    if (!user) {
      if (!input.password || !input.name) {
        throw new BadRequestException(
          `No account exists for ${input.email}. Provide a name and an initial password to create one.`,
        );
      }
      user = await this.prisma.user.create({
        data: {
          email: input.email,
          name: input.name,
          passwordHash: await this.passwords.hash(input.password),
        },
      });
    }

    const existing = await this.prisma.membership.findUnique({
      where: { userId_organizationId: { userId: user.id, organizationId } },
    });
    if (existing) {
      throw new ConflictException(`${input.email} is already a member`);
    }

    const membership = await this.prisma.membership.create({
      data: { userId: user.id, organizationId, role: input.role },
    });

    this.logger.log(`Added ${input.email} to ${organizationId} as ${input.role}`);

    return {
      userId: user.id,
      email: user.email,
      name: user.name,
      role: membership.role as OrgRole,
      joinedAt: toIso(membership.createdAt),
    };
  }

  async updateMemberRole(
    organizationId: string,
    userId: string,
    input: UpdateMemberRoleInput,
  ): Promise<MemberDto> {
    const membership = await this.requireMembership(organizationId, userId);

    if (membership.role === ORG_ROLES.OWNER && input.role !== ORG_ROLES.OWNER) {
      await this.assertNotLastOwner(organizationId, userId);
    }

    const updated = await this.prisma.membership.update({
      where: { id: membership.id },
      data: { role: input.role },
      include: { user: true },
    });

    return {
      userId: updated.userId,
      email: updated.user.email,
      name: updated.user.name,
      role: updated.role as OrgRole,
      joinedAt: toIso(updated.createdAt),
    };
  }

  async removeMember(organizationId: string, userId: string): Promise<void> {
    const membership = await this.requireMembership(organizationId, userId);

    if (membership.role === ORG_ROLES.OWNER) {
      await this.assertNotLastOwner(organizationId, userId);
    }

    await this.prisma.membership.delete({ where: { id: membership.id } });
    this.logger.log(`Removed user ${userId} from ${organizationId}`);
  }

  private async requireMembership(organizationId: string, userId: string) {
    const membership = await this.prisma.membership.findUnique({
      where: { userId_organizationId: { userId, organizationId } },
    });
    if (!membership) {
      throw ResourceNotFoundException.member(userId);
    }
    return membership;
  }

  private async assertNotLastOwner(organizationId: string, userId: string): Promise<void> {
    const owners = await this.prisma.membership.count({
      where: { organizationId, role: ORG_ROLES.OWNER, NOT: { userId } },
    });

    if (owners === 0) {
      throw new BadRequestException(
        'This is the only owner. Promote someone else to owner first.',
      );
    }
  }
}
