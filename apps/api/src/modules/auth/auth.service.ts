import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import {
  ORG_ROLES,
  type AuthSessionDto,
  type LoginInput,
  type OrgRole,
  type RegisterInput,
} from '@repo/shared';
import type { Organization, User } from '@prisma/client';
import { toIso } from '../../common/utils/serialization';
import { AppConfigService } from '../../config/app-config.service';
import { PrismaService } from '../../prisma/prisma.service';
import { PasswordService } from './password.service';

/**
 * Accounts, organizations and sign-in.
 *
 * Two deliberate behaviours worth knowing:
 *
 *  - **Registration creates an organization.** There is no "user without a tenant" state,
 *    so every subsequent query has a scope and no code path has to handle a null one.
 *
 *  - **The first user claims orphaned data.** When Phase 4 is applied to a database that
 *    already had workflows, the migration parks them in an organization with no members.
 *    The first person to register adopts it as owner — and it is renamed to whatever they
 *    asked for — so upgrading a single-user instance neither loses their work nor drops
 *    them into a placeholder workspace. On a fresh install there is no orphan, and once an
 *    organization has a member this never triggers again.
 */
@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly passwords: PasswordService,
    private readonly config: AppConfigService,
  ) {}

  async register(input: RegisterInput): Promise<AuthSessionDto> {
    if (!this.config.allowRegistration) {
      throw new ForbiddenException('Sign-up is disabled on this instance');
    }

    const existing = await this.prisma.user.findUnique({ where: { email: input.email } });
    if (existing) {
      throw new ConflictException('An account with that email already exists');
    }

    const passwordHash = await this.passwords.hash(input.password);
    const orphan = await this.findOrphanedOrganization();

    const result = await this.prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: { email: input.email, name: input.name, passwordHash },
      });

      const desiredName = input.organizationName?.trim() || `${input.name}'s workspace`;

      /*
       * Adopting an orphan must not silently discard the name the user typed. They asked
       * for "Acme Automations" and would otherwise land in "Default organization" with no
       * explanation — the data is inherited, the identity is theirs.
       */
      const organization = orphan
        ? await tx.organization.update({
            where: { id: orphan.id },
            data: {
              name: desiredName,
              ...(input.organizationName ? { slug: await this.uniqueSlug(desiredName) } : {}),
            },
          })
        : await tx.organization.create({
            data: { name: desiredName, slug: await this.uniqueSlug(desiredName) },
          });

      await tx.membership.create({
        data: { userId: user.id, organizationId: organization.id, role: ORG_ROLES.OWNER },
      });

      return { user, organization };
    });

    this.logger.log(
      `Registered ${result.user.email} as owner of "${result.organization.name}"` +
        (orphan ? ' (adopted existing data)' : ''),
    );

    return this.toSession(result.user, result.organization, ORG_ROLES.OWNER);
  }

  /**
   * Verifies credentials and returns the session claims. Called by the web app's Auth.js
   * Credentials provider — this service never issues a token itself, which keeps token
   * minting in exactly two places (Auth.js, and TokenService for non-browser clients).
   */
  async login(input: LoginInput): Promise<AuthSessionDto> {
    const user = await this.prisma.user.findUnique({ where: { email: input.email } });

    // Same message and roughly the same work either way: an attacker must not be able to
    // tell a non-existent account from a wrong password.
    if (!user) {
      await this.passwords.verify(input.password, 'scrypt$32768$8$1$AAAA$AAAA');
      throw new UnauthorizedException('Incorrect email or password');
    }

    const valid = await this.passwords.verify(input.password, user.passwordHash);
    if (!valid) {
      throw new UnauthorizedException('Incorrect email or password');
    }

    if (this.passwords.needsRehash(user.passwordHash)) {
      // Transparent upgrade: the user never notices the cost parameters changed.
      const passwordHash = await this.passwords.hash(input.password);
      await this.prisma.user.update({ where: { id: user.id }, data: { passwordHash } });
    }

    const membership = await this.primaryMembership(user.id);
    return this.toSession(user, membership.organization, membership.role as OrgRole);
  }

  /** Re-reads the session from the database, so a role change takes effect on refresh. */
  async currentSession(userId: string, organizationId: string): Promise<AuthSessionDto> {
    const membership = await this.prisma.membership.findUnique({
      where: { userId_organizationId: { userId, organizationId } },
      include: { user: true, organization: true },
    });

    if (!membership) {
      throw new UnauthorizedException('You are no longer a member of this organization');
    }

    return this.toSession(
      membership.user,
      membership.organization,
      membership.role as OrgRole,
    );
  }

  private async primaryMembership(userId: string): Promise<{
    organization: Organization;
    role: string;
  }> {
    const membership = await this.prisma.membership.findFirst({
      where: { userId },
      orderBy: { createdAt: 'asc' },
      include: { organization: true },
    });

    if (!membership) {
      // Registration always creates one, so this means the org was deleted underneath.
      throw new ForbiddenException('Your account has no organization. Contact an owner.');
    }

    return { organization: membership.organization, role: membership.role };
  }

  /** An organization with no members: pre-Phase-4 data waiting to be adopted. */
  private async findOrphanedOrganization(): Promise<Organization | null> {
    return this.prisma.organization.findFirst({
      where: { memberships: { none: {} } },
      orderBy: { createdAt: 'asc' },
    });
  }

  private async uniqueSlug(source: string): Promise<string> {
    const base =
      source
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 40) || 'workspace';

    for (let suffix = 0; suffix < 50; suffix += 1) {
      const slug = suffix === 0 ? base : `${base}-${suffix + 1}`;
      const taken = await this.prisma.organization.findUnique({ where: { slug } });
      if (!taken) return slug;
    }

    throw new BadRequestException('Could not derive a unique workspace name');
  }

  private toSession(user: User, organization: Organization, role: OrgRole): AuthSessionDto {
    return {
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        createdAt: toIso(user.createdAt),
      },
      organization: {
        id: organization.id,
        name: organization.name,
        slug: organization.slug,
        createdAt: toIso(organization.createdAt),
      },
      role,
    };
  }
}
