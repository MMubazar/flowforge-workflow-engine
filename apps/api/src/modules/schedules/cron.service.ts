import { BadRequestException, Injectable } from '@nestjs/common';
import { parseExpression } from 'cron-parser';

/**
 * Cron parsing and preview.
 *
 * One parser, one place: the editor's preview, the graph-level validation and the
 * BullMQ scheduler all go through this service, so a preview can never disagree with
 * when the job actually fires. `cron-parser` is also what BullMQ itself uses to compute
 * the next occurrence, which is why it is the right dependency here rather than a
 * hand-rolled matcher.
 */
@Injectable()
export class CronService {
  /** Throws a readable BadRequest for an invalid expression or timezone. */
  assertValid(cron: string, timezone: string): void {
    try {
      parseExpression(cron, { tz: timezone, currentDate: new Date() });
    } catch (error) {
      throw new BadRequestException(
        `"${cron}" is not a valid cron expression for timezone "${timezone}": ${
          error instanceof Error ? error.message : 'parse error'
        }`,
      );
    }
  }

  isValid(cron: string, timezone: string): boolean {
    try {
      parseExpression(cron, { tz: timezone, currentDate: new Date() });
      return true;
    } catch {
      return false;
    }
  }

  /** Next `count` fire times as ISO strings, computed in `timezone`. */
  nextRuns(cron: string, timezone: string, count: number): string[] {
    this.assertValid(cron, timezone);

    const iterator = parseExpression(cron, { tz: timezone, currentDate: new Date() });
    const runs: string[] = [];

    for (let index = 0; index < count; index += 1) {
      runs.push(iterator.next().toDate().toISOString());
    }

    return runs;
  }
}
