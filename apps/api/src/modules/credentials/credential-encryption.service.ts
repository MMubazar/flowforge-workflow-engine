import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { createCipheriv, createDecipheriv, randomBytes, timingSafeEqual } from 'node:crypto';
import { AppConfigService } from '../../config/app-config.service';

/**
 * AES-256-GCM envelope encryption for credential payloads.
 *
 * Format: `v1.<iv>.<authTag>.<ciphertext>` — three base64url parts behind a version
 * prefix, so a future key rotation or algorithm change can be detected rather than
 * guessed.
 *
 * Design decisions worth knowing:
 *  - **GCM, not CBC**: the auth tag makes tampering detectable. A modified ciphertext
 *    fails to decrypt instead of yielding garbage that gets sent to Google.
 *  - **AAD binds the ciphertext to its row** (`<id>:<type>`). Copying one credential's
 *    ciphertext into another row, or changing its type to make a different node accept
 *    it, breaks decryption. This is why credential ids are generated before insert.
 *  - **A fresh 12-byte IV per encryption.** Never derived, never reused: IV reuse under
 *    the same key is the one thing that actually breaks GCM.
 *  - The key never leaves this class, and plaintext is never logged — not even on
 *    failure, where only the credential id is reported.
 */
@Injectable()
export class CredentialEncryptionService implements OnModuleInit {
  private static readonly VERSION = 'v1';
  private static readonly ALGORITHM = 'aes-256-gcm';
  private static readonly IV_BYTES = 12;
  private static readonly KEY_BYTES = 32;

  private readonly logger = new Logger(CredentialEncryptionService.name);
  private key: Buffer | undefined;

  constructor(private readonly config: AppConfigService) {}

  onModuleInit(): void {
    if (!this.isConfigured) {
      this.logger.warn(
        'CREDENTIALS_ENCRYPTION_KEY is not set — credentials cannot be created or used.',
      );
      return;
    }
    // Parse once at boot so a malformed key is a startup failure, not a 500 later.
    this.getKey();
    this.logger.log('Credential encryption ready (AES-256-GCM)');
  }

  get isConfigured(): boolean {
    return this.config.credentialsEncryptionKey !== undefined;
  }

  encrypt(plaintext: string, aad: string): string {
    const iv = randomBytes(CredentialEncryptionService.IV_BYTES);
    const cipher = createCipheriv(CredentialEncryptionService.ALGORITHM, this.getKey(), iv);
    cipher.setAAD(Buffer.from(aad, 'utf8'));

    const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    const authTag = cipher.getAuthTag();

    return [
      CredentialEncryptionService.VERSION,
      iv.toString('base64url'),
      authTag.toString('base64url'),
      ciphertext.toString('base64url'),
    ].join('.');
  }

  decrypt(envelope: string, aad: string): string {
    const parts = envelope.split('.');
    if (parts.length !== 4 || parts[0] !== CredentialEncryptionService.VERSION) {
      throw new CredentialDecryptionError('the stored envelope is malformed or an unknown version');
    }

    const [, ivPart, tagPart, ciphertextPart] = parts;

    try {
      const decipher = createDecipheriv(
        CredentialEncryptionService.ALGORITHM,
        this.getKey(),
        Buffer.from(ivPart as string, 'base64url'),
      );
      decipher.setAAD(Buffer.from(aad, 'utf8'));
      decipher.setAuthTag(Buffer.from(tagPart as string, 'base64url'));

      return Buffer.concat([
        decipher.update(Buffer.from(ciphertextPart as string, 'base64url')),
        decipher.final(),
      ]).toString('utf8');
    } catch {
      /*
       * GCM cannot distinguish "wrong key", "wrong AAD" and "tampered ciphertext",
       * and it should not try: a single opaque failure avoids leaking which one it was.
       */
      throw new CredentialDecryptionError(
        'it could not be decrypted — the encryption key may have changed, or the record was altered',
      );
    }
  }

  /** Constant-time comparison for shared-secret checks (webhook headers). */
  static safeEquals(a: string, b: string): boolean {
    const left = Buffer.from(a, 'utf8');
    const right = Buffer.from(b, 'utf8');
    // Length must be compared first, but leaking length is unavoidable and harmless.
    if (left.length !== right.length) return false;
    return timingSafeEqual(left, right);
  }

  private getKey(): Buffer {
    if (this.key) return this.key;

    const raw = this.config.credentialsEncryptionKey;
    if (!raw) {
      throw new CredentialEncryptionUnavailableError();
    }

    const key = Buffer.from(raw, 'base64');
    if (key.length !== CredentialEncryptionService.KEY_BYTES) {
      throw new Error(
        `CREDENTIALS_ENCRYPTION_KEY must be ${CredentialEncryptionService.KEY_BYTES} bytes ` +
          `base64-encoded (got ${key.length}). Generate one with: openssl rand -base64 32`,
      );
    }

    this.key = key;
    return key;
  }
}

export class CredentialEncryptionUnavailableError extends Error {
  constructor() {
    super(
      'Credentials are unavailable: set CREDENTIALS_ENCRYPTION_KEY (openssl rand -base64 32) and restart.',
    );
    this.name = 'CredentialEncryptionUnavailableError';
  }
}

export class CredentialDecryptionError extends Error {
  constructor(reason: string) {
    super(`The credential could not be read: ${reason}`);
    this.name = 'CredentialDecryptionError';
  }
}
