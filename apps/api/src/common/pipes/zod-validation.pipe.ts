import { Injectable, type ArgumentMetadata, type PipeTransform } from '@nestjs/common';
import type { ZodType } from 'zod';
import { RequestValidationException } from '../exceptions/request-validation.exception';

/**
 * The single entry point for request validation (§26). Every controller handler
 * pipes its body/params through a Zod schema from @repo/shared, so nothing is ever
 * cast from `unknown` without being parsed first.
 *
 * `safeParse` rather than `parse` inside a try/catch, deliberately: `instanceof ZodError`
 * depends on the schema and the check having been loaded from the *same* copy of zod. Two
 * copies — a duplicate install, a bundler resolving ESM here and CJS in @repo/shared — turn
 * every 400 into a 500, and the symptom looks nothing like the cause. The result object
 * carries the error without relying on class identity.
 */
@Injectable()
export class ZodValidationPipe<TOutput> implements PipeTransform<unknown, TOutput> {
  constructor(private readonly schema: ZodType<TOutput>) {}

  transform(value: unknown, _metadata: ArgumentMetadata): TOutput {
    const result = this.schema.safeParse(value);
    if (!result.success) {
      throw RequestValidationException.fromZodError(result.error);
    }
    return result.data;
  }
}

/** Convenience factory: `@Body(zodBody(createWorkflowSchema))`. */
export function zodBody<T>(schema: ZodType<T>): ZodValidationPipe<T> {
  return new ZodValidationPipe(schema);
}
