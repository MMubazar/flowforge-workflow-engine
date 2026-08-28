import { randomBytes, scrypt as scryptCallback } from 'node:crypto';
import { promisify } from 'node:util';
import { describe, expect, it } from 'vitest';
import type { AppConfigService } from '../../src/config/app-config.service';
import { REDACTED, isSensitiveKey, redactSecrets } from '../../src/common/utils/redact';
import { PasswordService } from '../../src/modules/auth/password.service';
import {
  CredentialDecryptionError,
  CredentialEncryptionService,
  CredentialEncryptionUnavailableError,
} from '../../src/modules/credentials/credential-encryption.service';
import {
  isBlockedHostname,
  isBlockedIpAddress,
} from '../../src/modules/execution-engine/http/ip-range.util';
import { SsrfGuardService } from '../../src/modules/execution-engine/http/ssrf-guard.service';
import { SsrfBlockedError } from '../../src/modules/execution-engine/errors/node-execution.error';

/**
 * The security primitives, tested as primitives.
 *
 * These are the pieces where a silent regression is invisible until it matters: a hash
 * that verifies anything, an envelope that decrypts under the wrong AAD, a redactor that
 * misses a key, a guard that lets 169.254.169.254 through. Nothing here is mocked —
 * real scrypt, real AES-GCM.
 */

const config = (key?: string): AppConfigService =>
  ({ credentialsEncryptionKey: key }) as AppConfigService;

const validKey = (): string => randomBytes(32).toString('base64');

/** Builds a hash the way an older release would have, to prove old rows still verify. */
const legacyScrypt = promisify(scryptCallback) as (
  password: string,
  salt: Buffer,
  keylen: number,
  options: { N: number; r: number; p: number },
) => Promise<Buffer>;

describe('PasswordService', () => {
  const passwords = new PasswordService();

  it('produces the documented hash format', async () => {
    const hash = await passwords.hash('correct horse battery staple');

    const parts = hash.split('$');
    expect(parts).toHaveLength(6);
    expect(parts[0]).toBe('scrypt');
    expect(Number(parts[1])).toBe(32_768);
    expect(hash).not.toContain('correct horse');
  });

  it('salts, so the same password hashes differently every time', async () => {
    const [a, b] = await Promise.all([passwords.hash('same'), passwords.hash('same')]);
    expect(a).not.toBe(b);
  });

  it('verifies the right password and rejects the wrong one', async () => {
    const hash = await passwords.hash('s3cret-passphrase');

    await expect(passwords.verify('s3cret-passphrase', hash)).resolves.toBe(true);
    await expect(passwords.verify('s3cret-passphras', hash)).resolves.toBe(false);
    await expect(passwords.verify('', hash)).resolves.toBe(false);
  });

  it('verifies a hash stored with weaker parameters, using its own parameters', async () => {
    // Cost lives inside the hash, so raising the policy must not lock anyone out. This is
    // what a row written by an older release looks like.
    const salt = randomBytes(16);
    const derived = await legacyScrypt('old-password', salt, 64, { N: 16_384, r: 8, p: 1 });
    const legacy = `scrypt$16384$8$1$${salt.toString('base64')}$${derived.toString('base64')}`;

    await expect(passwords.verify('old-password', legacy)).resolves.toBe(true);
    await expect(passwords.verify('wrong', legacy)).resolves.toBe(false);
    expect(passwords.needsRehash(legacy)).toBe(true);
    expect(passwords.needsRehash(await passwords.hash('x'))).toBe(false);
  });

  it('reads a malformed stored hash as a wrong password, not an error', async () => {
    for (const stored of ['', 'not-a-hash', 'bcrypt$2a$10$abc', 'scrypt$a$b$c$d$e', 'scrypt$1$2$3']) {
      await expect(passwords.verify('anything', stored)).resolves.toBe(false);
    }
  });

  it('flags an unrecognised algorithm for rehash', () => {
    expect(passwords.needsRehash('argon2id$v=19$m=65536,t=3,p=4$abc$def')).toBe(true);
  });
});

describe('CredentialEncryptionService', () => {
  it('round-trips a payload', () => {
    const service = new CredentialEncryptionService(config(validKey()));
    const plaintext = JSON.stringify({ apiKey: 'sk-live-abcdef', region: 'eu' });

    const envelope = service.encrypt(plaintext, 'cred-1:apiKey');

    expect(service.decrypt(envelope, 'cred-1:apiKey')).toBe(plaintext);
  });

  it('emits the versioned four-part envelope and no plaintext', () => {
    const service = new CredentialEncryptionService(config(validKey()));

    const envelope = service.encrypt('sk-live-abcdef', 'cred-1:apiKey');

    expect(envelope.split('.')).toHaveLength(4);
    expect(envelope.startsWith('v1.')).toBe(true);
    expect(envelope).not.toContain('sk-live');
  });

  it('uses a fresh IV, so the same plaintext never produces the same ciphertext', () => {
    const service = new CredentialEncryptionService(config(validKey()));

    const a = service.encrypt('same', 'cred-1:apiKey');
    const b = service.encrypt('same', 'cred-1:apiKey');

    expect(a).not.toBe(b);
  });

  it('refuses to decrypt under a different credential id (AAD binding)', () => {
    const service = new CredentialEncryptionService(config(validKey()));
    const envelope = service.encrypt('sk-live-abcdef', 'cred-1:apiKey');

    // Copying one row's ciphertext into another row must not work.
    expect(() => service.decrypt(envelope, 'cred-2:apiKey')).toThrow(CredentialDecryptionError);
  });

  it('refuses to decrypt under a different credential type (AAD binding)', () => {
    const service = new CredentialEncryptionService(config(validKey()));
    const envelope = service.encrypt('sk-live-abcdef', 'cred-1:apiKey');

    // Retyping a row to make a different node accept the secret must not work either.
    expect(() => service.decrypt(envelope, 'cred-1:googleOAuth2')).toThrow(
      CredentialDecryptionError,
    );
  });

  it('detects a tampered ciphertext', () => {
    const service = new CredentialEncryptionService(config(validKey()));
    const [version, iv, tag, ciphertext] = service
      .encrypt('sk-live-abcdef', 'cred-1:apiKey')
      .split('.');

    const flipped = Buffer.from(ciphertext as string, 'base64url');
    flipped[0] = (flipped[0] as number) ^ 0xff;

    expect(() =>
      service.decrypt([version, iv, tag, flipped.toString('base64url')].join('.'), 'cred-1:apiKey'),
    ).toThrow(CredentialDecryptionError);
  });

  it('detects a tampered auth tag and a tampered IV', () => {
    const service = new CredentialEncryptionService(config(validKey()));
    const [version, iv, tag, ciphertext] = service
      .encrypt('sk-live-abcdef', 'cred-1:apiKey')
      .split('.');

    const otherIv = randomBytes(12).toString('base64url');
    const otherTag = randomBytes(16).toString('base64url');

    expect(() =>
      service.decrypt([version, iv, otherTag, ciphertext].join('.'), 'cred-1:apiKey'),
    ).toThrow(CredentialDecryptionError);
    expect(() =>
      service.decrypt([version, otherIv, tag, ciphertext].join('.'), 'cred-1:apiKey'),
    ).toThrow(CredentialDecryptionError);
  });

  it('refuses to decrypt under a different key', () => {
    const written = new CredentialEncryptionService(config(validKey()));
    const rotated = new CredentialEncryptionService(config(validKey()));
    const envelope = written.encrypt('sk-live-abcdef', 'cred-1:apiKey');

    expect(() => rotated.decrypt(envelope, 'cred-1:apiKey')).toThrow(CredentialDecryptionError);
  });

  it('gives the same opaque message for every failure mode', () => {
    // GCM cannot tell wrong-key from wrong-AAD from tampering, and must not appear to.
    const service = new CredentialEncryptionService(config(validKey()));
    const envelope = service.encrypt('x', 'cred-1:apiKey');

    const messages = new Set<string>();
    for (const aad of ['cred-2:apiKey', 'cred-1:other']) {
      try {
        service.decrypt(envelope, aad);
      } catch (error) {
        messages.add((error as Error).message);
      }
    }

    expect(messages.size).toBe(1);
  });

  it('rejects a malformed or unknown-version envelope', () => {
    const service = new CredentialEncryptionService(config(validKey()));

    for (const envelope of ['', 'v1.a.b', 'v2.a.b.c', 'a.b.c.d', 'v1.a.b.c.d']) {
      expect(() => service.decrypt(envelope, 'cred-1:apiKey')).toThrow(CredentialDecryptionError);
    }
  });

  it('reports unavailability rather than encrypting with no key', () => {
    const service = new CredentialEncryptionService(config(undefined));

    expect(service.isConfigured).toBe(false);
    expect(() => service.encrypt('x', 'cred-1:apiKey')).toThrow(
      CredentialEncryptionUnavailableError,
    );
  });

  it('rejects a key of the wrong length with an actionable message', () => {
    const service = new CredentialEncryptionService(config(randomBytes(16).toString('base64')));

    expect(() => service.encrypt('x', 'cred-1:apiKey')).toThrow(/openssl rand -base64 32/);
  });

  it('compares shared secrets without leaking on content', () => {
    expect(CredentialEncryptionService.safeEquals('token-abc', 'token-abc')).toBe(true);
    expect(CredentialEncryptionService.safeEquals('token-abc', 'token-abd')).toBe(false);
    expect(CredentialEncryptionService.safeEquals('token-abc', 'token-abcd')).toBe(false);
    expect(CredentialEncryptionService.safeEquals('', '')).toBe(true);
  });
});

describe('redactSecrets', () => {
  it('redacts the obvious keys, whatever their casing or separator', () => {
    for (const key of [
      'authorization',
      'Authorization',
      'apiKey',
      'api_key',
      'API-KEY',
      'accessToken',
      'refresh_token',
      'idToken',
      'password',
      'clientSecret',
      'privateKey',
      'cookie',
      'set-cookie',
      'sessionId',
      'credentialId',
    ]) {
      expect(isSensitiveKey(key), key).toBe(true);
      expect(redactSecrets({ [key]: 'value' })).toEqual({ [key]: REDACTED });
    }
  });

  it('leaves ordinary keys alone', () => {
    const value = { email: 'a@b.com', count: 3, ok: true, nothing: null };
    expect(redactSecrets(value)).toEqual(value);
  });

  it('walks nested objects and arrays', () => {
    const redacted = redactSecrets({
      json: {
        headers: [{ authorization: 'Bearer abc' }, { 'content-type': 'application/json' }],
        user: { name: 'Ada', password: 'hunter2' },
      },
    });

    expect(JSON.stringify(redacted)).not.toContain('Bearer abc');
    expect(JSON.stringify(redacted)).not.toContain('hunter2');
    expect(redacted.json.headers[1]).toEqual({ 'content-type': 'application/json' });
  });

  it('redacts a whole subtree when the key itself is sensitive', () => {
    const redacted = redactSecrets({ credential: { id: 'c1', data: { apiKey: 'sk' } } });
    expect(redacted).toEqual({ credential: REDACTED });
  });

  it('returns a copy rather than mutating the input', () => {
    const input = { password: 'hunter2' };
    const redacted = redactSecrets(input);

    expect(input.password).toBe('hunter2');
    expect(redacted).not.toBe(input);
  });

  it('passes primitives through untouched', () => {
    expect(redactSecrets('plain string')).toBe('plain string');
    expect(redactSecrets(42)).toBe(42);
    expect(redactSecrets(null)).toBe(null);
    expect(redactSecrets(undefined)).toBe(undefined);
  });

  it('leaves exotic objects alone instead of flattening them', () => {
    const date = new Date('2026-01-01T00:00:00.000Z');
    expect(redactSecrets({ at: date }).at).toBe(date);
  });

  it('stops at a depth limit instead of recursing forever', () => {
    // A self-referential response body must not take the whole worker down.
    const cyclic: Record<string, unknown> = { name: 'root' };
    cyclic.self = cyclic;

    expect(() => redactSecrets(cyclic)).not.toThrow();
  });
});

describe('ip-range classification', () => {
  it('blocks loopback, private, link-local and CGNAT IPv4', () => {
    for (const address of [
      '127.0.0.1',
      '127.1.2.3',
      '0.0.0.0',
      '10.0.0.5',
      '172.16.31.9',
      '172.31.255.255',
      '192.168.1.1',
      '169.254.169.254', // AWS / GCP metadata
      '100.64.0.1',
      '224.0.0.1',
      '240.0.0.1',
      '255.255.255.255',
    ]) {
      expect(isBlockedIpAddress(address), address).toBe(true);
    }
  });

  it('allows public IPv4', () => {
    for (const address of ['1.1.1.1', '8.8.8.8', '93.184.216.34', '172.32.0.1', '11.0.0.1']) {
      expect(isBlockedIpAddress(address), address).toBe(false);
    }
  });

  it('blocks loopback, unique-local, link-local and multicast IPv6', () => {
    for (const address of [
      '::1',
      '::',
      'fc00::1',
      'fd12:3456::1',
      'fe80::1',
      'fe80::1%eth0',
      'ff02::1',
      '::ffff:127.0.0.1', // IPv4-mapped loopback
      '::ffff:169.254.169.254',
    ]) {
      expect(isBlockedIpAddress(address), address).toBe(true);
    }
  });

  it('allows public IPv6', () => {
    for (const address of ['2606:4700:4700::1111', '2001:4860:4860::8888']) {
      expect(isBlockedIpAddress(address), address).toBe(false);
    }
  });

  it('blocks anything that is not an IP literal', () => {
    // The guard resolves DNS itself; a bare name reaching this function is a bug,
    // and the safe answer to "is this address allowed" is no.
    for (const value of ['example.com', '', 'not an ip', '1.2.3', '999.1.1.1']) {
      expect(isBlockedIpAddress(value), value).toBe(true);
    }
  });

  it('blocks internal hostnames by name', () => {
    for (const host of [
      'localhost',
      'LOCALHOST',
      'localhost.',
      'ip6-localhost',
      'metadata',
      'metadata.google.internal',
      'instance-data',
      'api.localhost',
      'redis.internal',
    ]) {
      expect(isBlockedHostname(host), host).toBe(true);
    }
  });

  it('allows ordinary hostnames', () => {
    for (const host of ['example.com', 'api.stripe.com', 'localhost.example.com', 'internal.com']) {
      expect(isBlockedHostname(host), host).toBe(false);
    }
  });
});

describe('SsrfGuardService', () => {
  const guard = new SsrfGuardService();

  it('rejects a non-http protocol', async () => {
    for (const url of ['file:///etc/passwd', 'ftp://example.com', 'gopher://example.com/']) {
      await expect(guard.check(url, false)).rejects.toThrow(SsrfBlockedError);
    }
  });

  it('rejects a relative or malformed URL', async () => {
    for (const url of ['/api/internal', 'example.com', '']) {
      await expect(guard.check(url, false)).rejects.toThrow(/not a valid absolute URL/);
    }
  });

  it('rejects credentials embedded in the URL', async () => {
    await expect(guard.check('https://user:pass@example.com/', false)).rejects.toThrow(
      /must not be embedded in the URL/,
    );
  });

  it('rejects a deny-listed hostname without any DNS lookup', async () => {
    await expect(guard.check('http://localhost:5432/', false)).rejects.toThrow(
      /internal and loopback hosts/,
    );
    await expect(guard.check('http://metadata.google.internal/', false)).rejects.toThrow(
      SsrfBlockedError,
    );
  });

  it('rejects a private IP literal', async () => {
    for (const url of [
      'http://127.0.0.1:8080/',
      'http://169.254.169.254/latest/meta-data/',
      'http://10.0.0.1/',
      'http://[::1]:6379/',
    ]) {
      await expect(guard.check(url, false)).rejects.toThrow(
        /private, loopback or reserved range|internal and loopback hosts/,
      );
    }
  });

  it('accepts a public IP literal and reports it as the resolved address', async () => {
    const checked = await guard.check('https://1.1.1.1/dns-query', false);

    expect(checked.url.hostname).toBe('1.1.1.1');
    expect(checked.addresses).toEqual(['1.1.1.1']);
  });

  it('bypasses the address checks only when explicitly allowed', async () => {
    // HTTP_NODE_ALLOW_PRIVATE_NETWORK is an opt-in for self-hosted internal calls, and
    // it is the only path that may reach a private address.
    const checked = await guard.check('http://127.0.0.1:8080/hook', true);

    expect(checked.url.hostname).toBe('127.0.0.1');
    expect(checked.addresses).toEqual([]);
  });

  it('still enforces the protocol rule when private access is allowed', async () => {
    await expect(guard.check('file:///etc/passwd', true)).rejects.toThrow(SsrfBlockedError);
  });
});
