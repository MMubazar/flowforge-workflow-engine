import { BadRequestException } from '@nestjs/common';
import { cronExpressionSchema } from '@repo/shared';
import { describe, expect, it } from 'vitest';
import { CronService } from '../../src/modules/schedules/cron.service';

/**
 * The editor's "next runs" preview, graph validation and the BullMQ scheduler all read
 * this service. If it disagrees with the scheduler the product lies to the user about when
 * their workflow fires — so the timezone cases below are the point of the file, not padding.
 */

const cron = new CronService();

describe('validation', () => {
  it('accepts ordinary expressions', () => {
    for (const expression of [
      '* * * * *',
      '0 9 * * *',
      '*/15 * * * *',
      '0 0 1 * *',
      '30 6 * * 1-5',
      '0 9 * * MON',
      '0 0,12 * * *',
    ]) {
      expect(cron.isValid(expression, 'UTC'), expression).toBe(true);
    }
  });

  it('rejects nonsense', () => {
    for (const expression of [
      'not a cron',
      '99 * * * *',
      '0 25 * * *',
      '* * 32 * *',
      '* * * 13 *',
      '@nonsense',
    ]) {
      expect(cron.isValid(expression, 'UTC'), expression).toBe(false);
    }
  });

  it('leaves the field-count rule to the schema, which is where the user sees it', () => {
    /*
     * cron-parser is lenient: it pads a short expression with `*`, so "* * * *" parses as
     * "every minute" and "" parses as the same thing. Silently running every minute is not
     * an acceptable interpretation of a half-typed field, so the count is enforced by
     * `cronExpressionSchema` before anything reaches this service. Asserting both halves
     * here documents the division of labour — and fails loudly if the schema ever drops it.
     */
    expect(cron.isValid('* * * *', 'UTC')).toBe(true);
    expect(cronExpressionSchema.safeParse('* * * *').success).toBe(false);
    expect(cronExpressionSchema.safeParse('').success).toBe(false);
    expect(cronExpressionSchema.safeParse('0 9 * * *').success).toBe(true);
    expect(cronExpressionSchema.safeParse('*/30 0 9 * * *').success).toBe(true);
  });

  it('rejects an unknown timezone', () => {
    expect(cron.isValid('0 9 * * *', 'Mars/Olympus_Mons')).toBe(false);
  });

  it('accepts real IANA timezones', () => {
    for (const timezone of ['UTC', 'Europe/London', 'Asia/Karachi', 'America/New_York']) {
      expect(cron.isValid('0 9 * * *', timezone), timezone).toBe(true);
    }
  });

  it('throws a readable BadRequest, naming the expression and timezone', () => {
    expect(() => cron.assertValid('99 * * * *', 'UTC')).toThrow(BadRequestException);
    expect(() => cron.assertValid('99 * * * *', 'Europe/Berlin')).toThrow(
      /"99 \* \* \* \*" is not a valid cron expression for timezone "Europe\/Berlin"/,
    );
  });

  it('does not throw for a valid expression', () => {
    expect(() => cron.assertValid('*/5 * * * *', 'UTC')).not.toThrow();
  });
});

describe('nextRuns', () => {
  it('returns the requested number of ISO timestamps, in ascending order', () => {
    const runs = cron.nextRuns('0 * * * *', 'UTC', 5);

    expect(runs).toHaveLength(5);
    for (const run of runs) {
      expect(run).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    }
    expect([...runs].sort()).toEqual(runs);
  });

  it('lands on the minute the expression asks for', () => {
    for (const run of cron.nextRuns('30 * * * *', 'UTC', 3)) {
      expect(new Date(run).getUTCMinutes()).toBe(30);
    }
  });

  it('spaces hourly runs an hour apart', () => {
    const [first, second] = cron.nextRuns('0 * * * *', 'UTC', 2);
    const gap = new Date(second as string).getTime() - new Date(first as string).getTime();

    expect(gap).toBe(3_600_000);
  });

  it('interprets the hour in the given timezone', () => {
    // 09:00 in Karachi is 04:00 UTC (UTC+5, no DST). Getting this wrong is the classic
    // "my daily digest arrived at the wrong time" bug.
    const [run] = cron.nextRuns('0 9 * * *', 'Asia/Karachi', 1);

    expect(new Date(run as string).getUTCHours()).toBe(4);
  });

  it('produces different instants for the same expression in different zones', () => {
    const utc = cron.nextRuns('0 9 * * *', 'UTC', 1)[0];
    const karachi = cron.nextRuns('0 9 * * *', 'Asia/Karachi', 1)[0];

    expect(utc).not.toBe(karachi);
  });

  it('returns an empty list when asked for nothing', () => {
    expect(cron.nextRuns('0 9 * * *', 'UTC', 0)).toEqual([]);
  });

  it('refuses to preview an invalid expression', () => {
    expect(() => cron.nextRuns('nope', 'UTC', 3)).toThrow(BadRequestException);
  });

  it('only returns times in the future', () => {
    const before = Date.now();
    const [run] = cron.nextRuns('* * * * *', 'UTC', 1);

    expect(new Date(run as string).getTime()).toBeGreaterThan(before - 1_000);
  });
});
