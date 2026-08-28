import { Injectable } from '@nestjs/common';
import { randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(scryptCallback) as (
  password: string | Buffer,
  salt: string | Buffer,
  keylen: number,
  options: { N: number; r: number; p: number; maxmem: number },
) => Promise<Buffer>;

/**
 * Password hashing with scrypt.
 *
 * Why scrypt and not bcrypt/argon2: it is memory-hard (so GPU attacks are expensive) and
 * it ships in Node's standard library — no native build step, nothing to keep patched.
 * argon2id would be marginally better but costs a native dependency in every image.
 *
 * The parameters are stored *inside* the hash string, so raising the cost later does not
 * invalidate existing passwords: an old hash keeps verifying with its own parameters and
 * can be re-hashed on the next successful sign-in.
 *
 * Format: `scrypt$N$r$p$<salt-b64>$<hash-b64>`
 */
@Injectable()
export class PasswordService {
  // N=2^15 with r=8 -> ~32 MB per hash: painful to attack, unnoticeable on sign-in.
  private static readonly N = 32_768;
  private static readonly R = 8;
  private static readonly P = 1;
  private static readonly KEY_LENGTH = 64;
  private static readonly SALT_BYTES = 16;
  private static readonly MAX_MEM = 96 * 1024 * 1024;

  async hash(password: string): Promise<string> {
    const salt = randomBytes(PasswordService.SALT_BYTES);
    const derived = await scrypt(password, salt, PasswordService.KEY_LENGTH, {
      N: PasswordService.N,
      r: PasswordService.R,
      p: PasswordService.P,
      maxmem: PasswordService.MAX_MEM,
    });

    return [
      'scrypt',
      PasswordService.N,
      PasswordService.R,
      PasswordService.P,
      salt.toString('base64'),
      derived.toString('base64'),
    ].join('$');
  }

  /**
   * Constant-time verification. Returns false for a malformed stored hash rather than
   * throwing: a corrupt row must read as "wrong password", never as a server error that
   * distinguishes it from a valid account.
   */
  async verify(password: string, stored: string): Promise<boolean> {
    const parts = stored.split('$');
    if (parts.length !== 6 || parts[0] !== 'scrypt') return false;

    const N = Number(parts[1]);
    const r = Number(parts[2]);
    const p = Number(parts[3]);
    if (!Number.isInteger(N) || !Number.isInteger(r) || !Number.isInteger(p)) return false;

    let expected: Buffer;
    try {
      expected = Buffer.from(parts[5] as string, 'base64');
    } catch {
      return false;
    }

    try {
      const derived = await scrypt(password, Buffer.from(parts[4] as string, 'base64'), expected.length, {
        N,
        r,
        p,
        maxmem: PasswordService.MAX_MEM,
      });
      return derived.length === expected.length && timingSafeEqual(derived, expected);
    } catch {
      return false;
    }
  }

  /** True when a stored hash uses weaker parameters than the current policy. */
  needsRehash(stored: string): boolean {
    const parts = stored.split('$');
    if (parts.length !== 6 || parts[0] !== 'scrypt') return true;
    return Number(parts[1]) < PasswordService.N;
  }
}
