import { describe, expect, it } from 'vitest';
import { WEBHOOK_MODES, buildWebhookPayloadSchema, webhookPath, webhookUrl } from './webhook';

describe('buildWebhookPayloadSchema', () => {
  it('accepts any object when validation is off', () => {
    const schema = buildWebhookPayloadSchema({ validationMode: 'none', fields: [] });

    expect(schema.safeParse({ anything: 1 }).success).toBe(true);
    expect(schema.safeParse({}).success).toBe(true);
  });

  it('rejects a non-object payload', () => {
    const schema = buildWebhookPayloadSchema({ validationMode: 'none', fields: [] });
    expect(schema.safeParse('a string').success).toBe(false);
    expect(schema.safeParse([1, 2]).success).toBe(false);
  });

  it('falls back to any object when fields are configured but empty', () => {
    const schema = buildWebhookPayloadSchema({ validationMode: 'fields', fields: [] });
    expect(schema.safeParse({ a: 1 }).success).toBe(true);
  });

  it('requires the declared required fields', () => {
    const schema = buildWebhookPayloadSchema({
      validationMode: 'fields',
      fields: [
        { name: 'email', type: 'string', required: true },
        { name: 'score', type: 'number', required: false },
      ],
    });

    expect(schema.safeParse({ email: 'a@b.com' }).success).toBe(true);
    expect(schema.safeParse({ score: 1 }).success).toBe(false);
  });

  it('enforces types and names the field in the message', () => {
    const schema = buildWebhookPayloadSchema({
      validationMode: 'fields',
      fields: [{ name: 'score', type: 'number', required: true }],
    });

    const result = schema.safeParse({ score: 'not a number' });
    expect(result.success).toBe(false);
    expect(result.success === false && result.error.issues[0]?.message).toContain('score');
  });

  it('supports every field type', () => {
    const schema = buildWebhookPayloadSchema({
      validationMode: 'fields',
      fields: [
        { name: 's', type: 'string', required: true },
        { name: 'n', type: 'number', required: true },
        { name: 'b', type: 'boolean', required: true },
        { name: 'o', type: 'object', required: true },
        { name: 'a', type: 'array', required: true },
      ],
    });

    expect(schema.safeParse({ s: 'x', n: 1, b: true, o: {}, a: [] }).success).toBe(true);
    expect(schema.safeParse({ s: 'x', n: 1, b: true, o: [], a: [] }).success).toBe(false);
  });

  it('passes unknown fields through, so adding one cannot break a workflow', () => {
    const schema = buildWebhookPayloadSchema({
      validationMode: 'fields',
      fields: [{ name: 'email', type: 'string', required: true }],
    });

    const result = schema.safeParse({ email: 'a@b.com', extra: 'kept' });
    expect(result.success).toBe(true);
    expect(result.success && result.data.extra).toBe('kept');
  });
});

describe('webhook paths', () => {
  it('builds production and test paths', () => {
    expect(webhookPath('wf', 'node', WEBHOOK_MODES.PRODUCTION)).toBe('/webhook/wf/node');
    expect(webhookPath('wf', 'node', WEBHOOK_MODES.TEST)).toBe('/webhook-test/wf/node');
  });

  it('url-encodes the ids', () => {
    expect(webhookPath('a/b', 'c d', WEBHOOK_MODES.PRODUCTION)).toBe('/webhook/a%2Fb/c%20d');
  });

  it('does not double the slash when the base url has a trailing one', () => {
    expect(webhookUrl('http://x.test/', 'wf', 'n', WEBHOOK_MODES.PRODUCTION)).toBe(
      'http://x.test/webhook/wf/n',
    );
  });
});
