import type { KeyValueRow } from '@repo/shared';
import type { ZodType } from 'zod';

/**
 * Lenient readers for node config in the editor.
 *
 * Why not just `schema.parse()` in the form? Because a config being edited is
 * frequently invalid (an empty URL, a half-typed number). Parsing would replace the
 * user's in-progress values with defaults. So forms *read* leniently and *validate*
 * with the real shared schema, showing errors without discarding input. The engine
 * still refuses to execute anything that does not satisfy the schema.
 */
function asRecord(source: unknown): Record<string, unknown> {
  return source !== null && typeof source === 'object' && !Array.isArray(source)
    ? (source as Record<string, unknown>)
    : {};
}

export function readString(source: unknown, key: string, fallback = ''): string {
  const value = asRecord(source)[key];
  return typeof value === 'string' ? value : fallback;
}

export function readBoolean(source: unknown, key: string, fallback = false): boolean {
  const value = asRecord(source)[key];
  return typeof value === 'boolean' ? value : fallback;
}

export function readNumber(source: unknown, key: string, fallback: number): number {
  const value = asRecord(source)[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

export function readEnum<T extends string>(
  source: unknown,
  key: string,
  allowed: readonly T[],
  fallback: T,
): T {
  const value = asRecord(source)[key];
  return typeof value === 'string' && (allowed as readonly string[]).includes(value)
    ? (value as T)
    : fallback;
}

export function readNullableString(source: unknown, key: string): string | null {
  const value = asRecord(source)[key];
  return typeof value === 'string' ? value : null;
}

export function readRows(source: unknown, key: string): KeyValueRow[] {
  const value = asRecord(source)[key];
  if (!Array.isArray(value)) return [];

  return value.flatMap((entry) => {
    const row = asRecord(entry);
    if (typeof row.key !== 'string' && typeof row.value !== 'string') return [];
    return [{ key: typeof row.key === 'string' ? row.key : '', value: typeof row.value === 'string' ? row.value : '' }];
  });
}

/** Field-level errors for the current (possibly invalid) config. */
export function fieldErrors(schema: ZodType<unknown>, config: unknown): Record<string, string> {
  const result = schema.safeParse(config);
  if (result.success) return {};

  const errors: Record<string, string> = {};
  for (const issue of result.error.issues) {
    const key = issue.path.length > 0 ? issue.path.join('.') : '_';
    if (!errors[key]) errors[key] = issue.message;
    // Also surface nested errors (e.g. headers.0.key) under the root field name.
    const root = String(issue.path[0] ?? '_');
    if (!errors[root]) errors[root] = issue.message;
  }
  return errors;
}
