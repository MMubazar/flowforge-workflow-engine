/**
 * Security requirement (§32): secrets must never reach logs or persisted node
 * results. Node outputs can legitimately contain third-party response bodies, so
 * everything that leaves the engine towards storage or the logger passes through
 * here first.
 *
 * This is defence in depth, not a substitute for the real rule: credential values
 * are only ever held in memory inside an executor.
 */
const SENSITIVE_KEY_PATTERN =
  /(authorization|api[-_ ]?key|access[-_ ]?token|refresh[-_ ]?token|id[-_ ]?token|bearer|password|passwd|secret|credential|private[-_ ]?key|client[-_ ]?secret|session|cookie|set-cookie)/i;

export const REDACTED = '[REDACTED]';

const MAX_DEPTH = 12;

export function isSensitiveKey(key: string): boolean {
  return SENSITIVE_KEY_PATTERN.test(key);
}

export function redactSecrets<T>(value: T, depth = 0): T {
  if (depth > MAX_DEPTH) return value;

  if (Array.isArray(value)) {
    return value.map((item) => redactSecrets(item, depth + 1)) as unknown as T;
  }

  if (value !== null && typeof value === 'object') {
    // Dates, Buffers and other exotic objects are passed through untouched.
    if (!isPlainObject(value)) return value;

    const output: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) {
      output[key] = isSensitiveKey(key) ? REDACTED : redactSecrets(item, depth + 1);
    }
    return output as unknown as T;
  }

  return value;
}

function isPlainObject(value: object): value is Record<string, unknown> {
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}
