import { Injectable } from '@nestjs/common';
import {
  ExpressionResolutionError,
  resolveExpression,
  resolveExpressionRows,
  resolveExpressionToString,
  type ExpressionScope,
  type KeyValueRow,
} from '@repo/shared';
import { ExpressionError } from '../errors/node-execution.error';

/**
 * Nest wrapper around the shared expression engine.
 *
 * The parser itself lives in @repo/shared (Phase 4) so the editor's live preview and the
 * server's execution use one implementation. All this class adds is dependency injection
 * and the translation from the shared error into the engine's error model — which is what
 * marks an expression failure as non-retryable.
 */
@Injectable()
export class ExpressionResolverService {
  resolve(value: unknown, scope: ExpressionScope): unknown {
    return this.wrap(() => resolveExpression(value, scope));
  }

  resolveString(value: string, scope: ExpressionScope): string {
    return this.wrap(() => resolveExpressionToString(value, scope));
  }

  resolveRows(rows: KeyValueRow[], scope: ExpressionScope): Record<string, unknown> {
    return this.wrap(() => resolveExpressionRows(rows, scope));
  }

  private wrap<T>(work: () => T): T {
    try {
      return work();
    } catch (error) {
      if (error instanceof ExpressionResolutionError) {
        throw new ExpressionError(error.message);
      }
      throw error;
    }
  }
}
