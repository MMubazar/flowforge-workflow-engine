import type { Prisma } from '@prisma/client';

export function toIso(date: Date): string {
  return date.toISOString();
}

export function toIsoOrNull(date: Date | null | undefined): string | null {
  return date ? date.toISOString() : null;
}

/**
 * Prisma's Json columns are typed as JsonValue. Domain objects are structurally
 * JSON-compatible but TypeScript cannot prove it, so casts are centralized here
 * instead of being scattered through the services.
 */
export function toPrismaJson(value: unknown): Prisma.InputJsonValue {
  return value as Prisma.InputJsonValue;
}

/** Reads an unknown Json column value as an array without trusting its contents. */
export function asJsonArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

/** Reads an unknown Json column value as an object without trusting its contents. */
export function asJsonObject(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}
