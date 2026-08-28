import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import {
  CREDENTIAL_DATA_SCHEMAS,
  CREDENTIAL_TYPES,
  type CredentialData,
  type CredentialSummaryDto,
  type CredentialType,
  type GoogleOAuth2Data,
} from '@repo/shared';
import type { Credential } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { ResourceNotFoundException } from '../../common/exceptions/resource-not-found.exception';
import { toIso } from '../../common/utils/serialization';
import { PrismaService } from '../../prisma/prisma.service';
import {
  CredentialEncryptionService,
  CredentialEncryptionUnavailableError,
} from './credential-encryption.service';

export interface DecryptedCredential {
  id: string;
  name: string;
  type: CredentialType;
  data: CredentialData;
}

/**
 * Credential CRUD and the only path to a decrypted secret.
 *
 * Invariants enforced here, not by convention:
 *  - `toSummary` is the ONLY shape that leaves this service towards HTTP. There is no
 *    method that returns decrypted data to a controller, so no endpoint can leak one
 *    by accident.
 *  - the id is generated before insert, because it is part of the AES-GCM additional
 *    authenticated data — ciphertext is bound to its row.
 *  - data is parsed with the per-type Zod schema on the way in AND on the way out, so
 *    a partially-written or key-mismatched credential fails loudly.
 */
@Injectable()
export class CredentialsService {
  private readonly logger = new Logger(CredentialsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly encryption: CredentialEncryptionService,
  ) {}

  get isConfigured(): boolean {
    return this.encryption.isConfigured;
  }

  async create(input: {
    organizationId: string;
    name: string;
    type: CredentialType;
    data: unknown;
  }): Promise<CredentialSummaryDto> {
    this.assertConfigured();

    const parsed = this.parseData(input.type, input.data);
    const id = randomUUID();

    const credential = await this.prisma.credential.create({
      data: {
        id,
        organizationId: input.organizationId,
        name: input.name,
        type: input.type,
        encryptedData: this.encryption.encrypt(JSON.stringify(parsed), aadFor(id, input.type)),
        accountLabel: accountLabelFor(input.type, parsed),
      },
    });

    this.logger.log(`Created ${input.type} credential ${id}`);
    return this.toSummary(credential);
  }

  /** Called by the OAuth callback; keeps token handling out of the controller. */
  async createGoogleCredential(
    organizationId: string,
    name: string,
    data: GoogleOAuth2Data,
  ): Promise<CredentialSummaryDto> {
    return this.create({ organizationId, name, type: CREDENTIAL_TYPES.GOOGLE_OAUTH2, data });
  }

  async list(organizationId: string, type?: CredentialType): Promise<CredentialSummaryDto[]> {
    const credentials = await this.prisma.credential.findMany({
      where: { organizationId, ...(type ? { type } : {}) },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    return credentials.map((credential) => this.toSummary(credential));
  }

  async findOne(id: string, organizationId: string): Promise<CredentialSummaryDto> {
    return this.toSummary(await this.findEntityOrThrow(id, organizationId));
  }

  async update(
    id: string,
    organizationId: string,
    input: { name?: string; data?: unknown },
  ): Promise<CredentialSummaryDto> {
    const existing = await this.findEntityOrThrow(id, organizationId);
    const type = existing.type as CredentialType;

    let encryptedData: string | undefined;
    let accountLabel: string | null | undefined;

    if (input.data !== undefined) {
      this.assertConfigured();
      const parsed = this.parseData(type, input.data);
      encryptedData = this.encryption.encrypt(JSON.stringify(parsed), aadFor(id, type));
      accountLabel = accountLabelFor(type, parsed);
    }

    const credential = await this.prisma.credential.update({
      where: { id },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(encryptedData !== undefined ? { encryptedData } : {}),
        ...(accountLabel !== undefined ? { accountLabel } : {}),
      },
    });

    return this.toSummary(credential);
  }

  async remove(id: string, organizationId: string): Promise<void> {
    await this.findEntityOrThrow(id, organizationId);
    await this.prisma.credential.delete({ where: { id } });
    // Node configs keep the dangling id; a run then fails with a readable message
    // rather than silently sending an unauthenticated request.
    this.logger.log(`Deleted credential ${id}`);
  }

  /**
   * INTERNAL: returns decrypted values. Reachable only from the credential resolver
   * and the OAuth refresh path — never from a controller.
   */
  async readSecret(id: string, organizationId: string): Promise<DecryptedCredential> {
    this.assertConfigured();

    const credential = await this.findEntityOrThrow(id, organizationId);
    const type = credential.type as CredentialType;

    const plaintext = this.encryption.decrypt(credential.encryptedData, aadFor(id, type));

    let raw: unknown;
    try {
      raw = JSON.parse(plaintext) as unknown;
    } catch {
      throw new BadRequestException(`Credential "${credential.name}" contains malformed data`);
    }

    return {
      id: credential.id,
      name: credential.name,
      type,
      data: this.parseData(type, raw) as CredentialData,
    };
  }

  /** Re-encrypts a credential in place. Used after an OAuth token refresh. */
  async replaceSecret(id: string, type: CredentialType, data: CredentialData): Promise<void> {
    const parsed = this.parseData(type, data);
    await this.prisma.credential.update({
      where: { id },
      data: {
        encryptedData: this.encryption.encrypt(JSON.stringify(parsed), aadFor(id, type)),
        accountLabel: accountLabelFor(type, parsed),
      },
    });
  }

  toSummary(credential: Credential): CredentialSummaryDto {
    return {
      id: credential.id,
      name: credential.name,
      type: credential.type,
      accountLabel: credential.accountLabel,
      // "Usable" means the server can decrypt at all. A per-credential check would
      // require decrypting every row on every list request, which is not worth it.
      usable: this.encryption.isConfigured,
      createdAt: toIso(credential.createdAt),
      updatedAt: toIso(credential.updatedAt),
    };
  }

  /**
   * Scoped lookup. A credential belonging to another organization reports as "not found"
   * rather than "forbidden" — a 403 would confirm the id exists.
   */
  private async findEntityOrThrow(id: string, organizationId: string): Promise<Credential> {
    const credential = await this.prisma.credential.findFirst({
      where: { id, organizationId },
    });
    if (!credential) {
      throw ResourceNotFoundException.credential(id);
    }
    return credential;
  }

  private parseData(type: CredentialType, data: unknown): CredentialData {
    const schema = CREDENTIAL_DATA_SCHEMAS[type];
    if (!schema) {
      throw new BadRequestException(`Unknown credential type "${type}"`);
    }

    const result = schema.safeParse(data);
    if (!result.success) {
      // Only field names and messages — never the submitted values.
      const details = result.error.issues
        .map((issue) => `${issue.path.join('.') || 'data'}: ${issue.message}`)
        .join('; ');
      throw new BadRequestException(`Credential data is invalid (${details})`);
    }

    return result.data as CredentialData;
  }

  private assertConfigured(): void {
    if (!this.encryption.isConfigured) {
      throw new CredentialEncryptionUnavailableError();
    }
  }
}

/** Additional authenticated data: binds ciphertext to this row and this type. */
function aadFor(id: string, type: string): string {
  return `${id}:${type}`;
}

/** Non-secret display hint. Must never include a token or a header value. */
function accountLabelFor(type: CredentialType, data: CredentialData): string | null {
  if (type === CREDENTIAL_TYPES.GOOGLE_OAUTH2) {
    return data.accountEmail && data.accountEmail.length > 0 ? data.accountEmail : null;
  }
  if (type === CREDENTIAL_TYPES.HTTP_HEADER_AUTH) {
    return data.headerName ?? null;
  }
  return null;
}
