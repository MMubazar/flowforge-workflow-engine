import { CREDENTIAL_TYPES, NODE_TYPES } from '@repo/shared';
import { describe, expect, it, vi } from 'vitest';
import { AnthropicProviderService } from '../../src/modules/execution-engine/ai/anthropic-provider.service';
import { NodeExecutionError } from '../../src/modules/execution-engine/errors/node-execution.error';
import { GoogleApiService } from '../../src/modules/execution-engine/google/google-api.service';
import type { SafeHttpService } from '../../src/modules/execution-engine/http/safe-http.service';
import type { CodeRunner } from '../../src/modules/execution-engine/interfaces/code-runner.interface';
import { AiModelExecutor } from '../../src/modules/execution-engine/nodes/ai-model.executor';
import { CodeExecutor } from '../../src/modules/execution-engine/nodes/code.executor';
import { GmailSendExecutor } from '../../src/modules/execution-engine/nodes/gmail-send.executor';
import { GoogleSheetsAppendRowExecutor } from '../../src/modules/execution-engine/nodes/google-sheets-append.executor';
import { HttpRequestExecutor } from '../../src/modules/execution-engine/nodes/http-request.executor';
import { LogOutputExecutor } from '../../src/modules/execution-engine/nodes/log-output.executor';
import { ScheduleTriggerExecutor } from '../../src/modules/execution-engine/nodes/schedule-trigger.executor';
import { SetDataExecutor } from '../../src/modules/execution-engine/nodes/set-data.executor';
import { WebhookTriggerExecutor } from '../../src/modules/execution-engine/nodes/webhook-trigger.executor';
import { UnavailableCodeRunner } from '../../src/modules/execution-engine/sandbox/unavailable-code-runner';
import { buildNodeContext } from '../helpers/node-context';

/** Minimal AppConfigService stand-in: only the getters the executors read. */
const config = {
  codeNode: { maxMemoryMb: 128, maxTimeoutMs: 15_000 },
  aiNodeMaxTokensCeiling: 64_000,
  anthropicApiKey: undefined as string | undefined,
} as never;

describe('WebhookTriggerExecutor', () => {
  const executor = new WebhookTriggerExecutor();

  it('emits the runtime input as its output', async () => {
    const { context } = buildNodeContext({
      type: NODE_TYPES.WEBHOOK_TRIGGER,
      label: 'Webhook Trigger',
      config: {},
      input: { email: 'a@b.com', score: 3 },
    });

    const result = await executor.execute(context);
    expect(result.output.json).toEqual({ email: 'a@b.com', score: 3 });
  });

  it('copies rather than aliases the input, so downstream mutation cannot leak back', async () => {
    const { context } = buildNodeContext({
      type: NODE_TYPES.WEBHOOK_TRIGGER,
      config: {},
      input: { a: 1 },
    });

    const result = await executor.execute(context);
    expect(result.output.json).not.toBe(context.input.json);
  });

  it('logs the field names it received, never the values', async () => {
    const { context, logs } = buildNodeContext({
      type: NODE_TYPES.WEBHOOK_TRIGGER,
      config: {},
      input: { apiKey: 'super-secret' },
    });

    await executor.execute(context);
    expect(JSON.stringify(logs)).not.toContain('super-secret');
    expect(logs[0]?.meta).toEqual({ fields: ['apiKey'] });
  });
});

describe('ScheduleTriggerExecutor', () => {
  const executor = new ScheduleTriggerExecutor();

  it('passes the fire time through and reports the schedule', async () => {
    const firedAt = '2026-01-01T09:00:00.000Z';
    const { context } = buildNodeContext({
      type: NODE_TYPES.SCHEDULE_TRIGGER,
      label: 'Schedule Trigger',
      config: { cron: '0 9 * * *', timezone: 'UTC', active: true },
      input: { firedAt },
    });

    const result = await executor.execute(context);
    expect(result.output.json).toMatchObject({ firedAt, cron: '0 9 * * *', timezone: 'UTC' });
  });

  it('falls back to now when run manually (no firedAt supplied)', async () => {
    const { context } = buildNodeContext({
      type: NODE_TYPES.SCHEDULE_TRIGGER,
      config: { cron: '0 9 * * *', timezone: 'UTC', active: false },
      input: {},
    });

    const result = await executor.execute(context);
    expect(typeof result.output.json.firedAt).toBe('string');
    expect(Number.isNaN(Date.parse(result.output.json.firedAt as string))).toBe(false);
  });
});

describe('SetDataExecutor', () => {
  const executor = new SetDataExecutor();

  it('builds an object from key/value rows and resolves expressions', async () => {
    const { context } = buildNodeContext({
      type: NODE_TYPES.SET_DATA,
      config: {
        fields: [
          { key: 'email', value: '{{ $node["Webhook Trigger"].json.email }}' },
          { key: 'source', value: 'website' },
        ],
      },
      upstream: { 'Webhook Trigger': { email: 'lead@example.com' } },
    });

    const result = await executor.execute(context);
    expect(result.output.json).toEqual({ email: 'lead@example.com', source: 'website' });
  });

  it('drops the input by default', async () => {
    const { context } = buildNodeContext({
      type: NODE_TYPES.SET_DATA,
      config: { fields: [{ key: 'only', value: 'this' }] },
      input: { carried: 'no' },
    });

    const result = await executor.execute(context);
    expect(result.output.json).toEqual({ only: 'this' });
  });

  it('merges the input when keepInputData is on, with fields winning', async () => {
    const { context } = buildNodeContext({
      type: NODE_TYPES.SET_DATA,
      config: { keepInputData: true, fields: [{ key: 'a', value: 'new' }] },
      input: { a: 'old', b: 'kept' },
    });

    const result = await executor.execute(context);
    expect(result.output.json).toEqual({ a: 'new', b: 'kept' });
  });

  it('rejects duplicate keys instead of silently dropping one', async () => {
    const { context } = buildNodeContext({
      type: NODE_TYPES.SET_DATA,
      config: {
        fields: [
          { key: 'a', value: '1' },
          { key: 'a', value: '2' },
        ],
      },
    });

    await expect(executor.execute(context)).rejects.toThrow(/Duplicate field keys/);
  });

  it('produces an empty object for no fields', async () => {
    const { context } = buildNodeContext({ type: NODE_TYPES.SET_DATA, config: { fields: [] } });
    const result = await executor.execute(context);
    expect(result.output.json).toEqual({});
  });
});

describe('LogOutputExecutor', () => {
  const executor = new LogOutputExecutor();

  it('passes the input through so it stays inspectable', async () => {
    const { context } = buildNodeContext({
      type: NODE_TYPES.LOG_OUTPUT,
      config: {},
      input: { a: 1 },
    });

    const result = await executor.execute(context);
    expect(result.output.json).toEqual({ a: 1 });
  });

  it('logs at the configured level with the resolved message', async () => {
    const { context, logs } = buildNodeContext({
      type: NODE_TYPES.LOG_OUTPUT,
      config: { level: 'warn', message: 'Lead {{ $node["Set Data"].json.name }}' },
      upstream: { 'Set Data': { name: 'John' } },
    });

    await executor.execute(context);
    expect(logs[0]).toMatchObject({ level: 'warn', message: 'Lead John' });
  });
});

describe('HttpRequestExecutor', () => {
  function httpStub(response: Partial<Awaited<ReturnType<SafeHttpService['request']>>> = {}) {
    const request = vi.fn().mockResolvedValue({
      status: 200,
      statusText: 'OK',
      body: { ok: true },
      contentType: 'application/json',
      truncated: false,
      ...response,
    });
    return { service: { request } as unknown as SafeHttpService, request };
  }

  const baseConfig = {
    method: 'GET' as const,
    url: 'https://api.example.com/users',
    headers: [],
    body: '',
    contentType: 'none' as const,
    timeoutMs: 5_000,
    credentialId: null,
  };

  it('returns status and body in the data contract shape', async () => {
    const { service } = httpStub();
    const { context } = buildNodeContext({ type: NODE_TYPES.HTTP_REQUEST, config: baseConfig });

    const result = await new HttpRequestExecutor(service).execute(context);
    expect(result.output.json).toEqual({ status: 200, body: { ok: true } });
  });

  it('resolves expressions in the URL', async () => {
    const { service, request } = httpStub();
    const { context } = buildNodeContext({
      type: NODE_TYPES.HTTP_REQUEST,
      config: { ...baseConfig, url: 'https://api.example.com/u/{{ $node["T"].json.id }}' },
      upstream: { T: { id: '42' } },
    });

    await new HttpRequestExecutor(service).execute(context);
    expect(request.mock.calls[0]?.[0].url).toBe('https://api.example.com/u/42');
  });

  it('rejects a URL that resolves to nothing', async () => {
    const { service } = httpStub();
    const { context } = buildNodeContext({
      type: NODE_TYPES.HTTP_REQUEST,
      config: { ...baseConfig, url: '{{ $node["T"].json.blank }}' },
      upstream: { T: { blank: '' } },
    });

    await expect(new HttpRequestExecutor(service).execute(context)).rejects.toThrow(
      /URL is empty/,
    );
  });

  it('applies a header credential and lets it override a hand-typed header', async () => {
    const { service, request } = httpStub();
    const { context, credentialCalls } = buildNodeContext({
      type: NODE_TYPES.HTTP_REQUEST,
      config: {
        ...baseConfig,
        headers: [{ key: 'Authorization', value: 'typed-by-hand' }],
        credentialId: 'cred-1',
      },
      credentials: {
        'cred-1': { headerName: 'authorization', headerValue: 'Bearer from-credential' },
      },
    });

    await new HttpRequestExecutor(service).execute(context);

    expect(credentialCalls[0]).toEqual({
      id: 'cred-1',
      expectedTypes: [CREDENTIAL_TYPES.HTTP_HEADER_AUTH],
    });

    const headers = request.mock.calls[0]?.[0].headers as Record<string, string>;
    expect(headers.authorization).toBe('Bearer from-credential');
    expect(headers.Authorization).toBeUndefined();
  });

  it('never logs the credential value', async () => {
    const { service } = httpStub();
    const { context, logs } = buildNodeContext({
      type: NODE_TYPES.HTTP_REQUEST,
      config: { ...baseConfig, credentialId: 'cred-1' },
      credentials: { 'cred-1': { headerName: 'x-key', headerValue: 'super-secret' } },
    });

    await new HttpRequestExecutor(service).execute(context);
    expect(JSON.stringify(logs)).not.toContain('super-secret');
  });

  it('validates a JSON body after resolving expressions', async () => {
    const { service } = httpStub();
    const { context } = buildNodeContext({
      type: NODE_TYPES.HTTP_REQUEST,
      config: {
        ...baseConfig,
        method: 'POST',
        contentType: 'json',
        body: '{ "name": {{ $node["T"].json.name }} }',
      },
      upstream: { T: { name: 'unquoted' } },
    });

    await expect(new HttpRequestExecutor(service).execute(context)).rejects.toThrow(
      /not valid JSON/,
    );
  });

  it('sets a JSON content-type when one is not provided', async () => {
    const { service, request } = httpStub();
    const { context } = buildNodeContext({
      type: NODE_TYPES.HTTP_REQUEST,
      config: { ...baseConfig, method: 'POST', contentType: 'json', body: '{"a":1}' },
    });

    await new HttpRequestExecutor(service).execute(context);
    const call = request.mock.calls[0]?.[0];
    expect((call.headers as Record<string, string>)['content-type']).toBe('application/json');
    expect(call.body).toBe('{"a":1}');
  });

  it('never sends a body on GET', async () => {
    const { service, request } = httpStub();
    const { context } = buildNodeContext({
      type: NODE_TYPES.HTTP_REQUEST,
      config: { ...baseConfig, method: 'GET', contentType: 'json', body: '{"a":1}' },
    });

    await new HttpRequestExecutor(service).execute(context);
    expect(request.mock.calls[0]?.[0].body).toBeUndefined();
  });

  it('fails on 4xx and marks it non-retryable', async () => {
    const { service } = httpStub({ status: 404, statusText: 'Not Found' });
    const { context } = buildNodeContext({ type: NODE_TYPES.HTTP_REQUEST, config: baseConfig });

    await expect(new HttpRequestExecutor(service).execute(context)).rejects.toMatchObject({
      code: 'HTTP_STATUS_ERROR',
      retryable: false,
    });
  });

  it('fails on 5xx and marks it retryable', async () => {
    const { service } = httpStub({ status: 503, statusText: 'Unavailable' });
    const { context } = buildNodeContext({ type: NODE_TYPES.HTTP_REQUEST, config: baseConfig });

    await expect(new HttpRequestExecutor(service).execute(context)).rejects.toMatchObject({
      retryable: true,
    });
  });

  it('marks 429 retryable', async () => {
    const { service } = httpStub({ status: 429, statusText: 'Too Many Requests' });
    const { context } = buildNodeContext({ type: NODE_TYPES.HTTP_REQUEST, config: baseConfig });

    await expect(new HttpRequestExecutor(service).execute(context)).rejects.toMatchObject({
      retryable: true,
    });
  });

  it('caps the request timeout at the node deadline', async () => {
    const { service, request } = httpStub();
    const { context } = buildNodeContext({
      type: NODE_TYPES.HTTP_REQUEST,
      config: { ...baseConfig, timeoutMs: 60_000 },
      runtime: { timeoutMs: 2_000 },
    });

    await new HttpRequestExecutor(service).execute(context);
    expect(request.mock.calls[0]?.[0].timeoutMs).toBe(2_000);
  });
});

describe('CodeExecutor', () => {
  it('refuses to run in a process without a sandbox', async () => {
    const executor = new CodeExecutor(new UnavailableCodeRunner(), config);
    const { context } = buildNodeContext({
      type: NODE_TYPES.CODE,
      config: { code: 'return {};' },
    });

    await expect(executor.execute(context)).rejects.toThrow(/only run in the worker/);
  });

  it('passes the input to the runner and returns its object', async () => {
    const run = vi.fn().mockResolvedValue({ doubled: 4 });
    const runner: CodeRunner = { available: true, run };
    const { context } = buildNodeContext({
      type: NODE_TYPES.CODE,
      config: { code: 'return { doubled: input.n * 2 };', memoryLimitMb: 32 },
      input: { n: 2 },
    });

    const result = await new CodeExecutor(runner, config).execute(context);

    expect(run.mock.calls[0]?.[0]).toMatchObject({ input: { n: 2 }, memoryLimitMb: 32 });
    expect(result.output.json).toEqual({ doubled: 4 });
  });

  it('clamps memory and time to the server ceilings', async () => {
    const run = vi.fn().mockResolvedValue({});
    const tightConfig = {
      codeNode: { maxMemoryMb: 16, maxTimeoutMs: 1_000 },
    } as never;

    const { context } = buildNodeContext({
      type: NODE_TYPES.CODE,
      config: { code: 'return {};', memoryLimitMb: 256 },
      runtime: { timeoutMs: 300_000 },
    });

    await new CodeExecutor({ available: true, run }, tightConfig).execute(context);

    const params = run.mock.calls[0]?.[0];
    expect(params.memoryLimitMb).toBe(16);
    expect(params.timeoutMs).toBe(1_000);
  });

  it('gives the sandbox a deadline inside the node deadline, so it reports first', async () => {
    const run = vi.fn().mockResolvedValue({});
    const { context } = buildNodeContext({
      type: NODE_TYPES.CODE,
      config: { code: 'return {};' },
      runtime: { timeoutMs: 2_000 },
    });

    await new CodeExecutor({ available: true, run }, config).execute(context);
    expect(run.mock.calls[0]?.[0].timeoutMs).toBeLessThan(2_000);
  });

  it('rejects a non-object return', async () => {
    const run = vi.fn().mockResolvedValue(42 as unknown as Record<string, unknown>);
    const { context } = buildNodeContext({ type: NODE_TYPES.CODE, config: { code: 'return 42;' } });

    await expect(
      new CodeExecutor({ available: true, run }, config).execute(context),
    ).rejects.toThrow(/must return an object/);
  });
});

describe('AiModelExecutor', () => {
  it('fails clearly when no platform key is configured', async () => {
    const provider = new AnthropicProviderService(config);
    const { context } = buildNodeContext({
      type: NODE_TYPES.AI_MODEL,
      config: { prompt: 'Hello' },
    });

    await expect(new AiModelExecutor(provider).execute(context)).rejects.toMatchObject({
      code: 'AI_PROVIDER_NOT_CONFIGURED',
    });
  });

  it('resolves expressions in the prompt and system message', async () => {
    const complete = vi.fn().mockResolvedValue({
      text: 'drafted',
      model: 'claude-opus-5',
      stopReason: 'end_turn',
      usage: { inputTokens: 10, outputTokens: 20 },
    });
    const provider = { complete } as unknown as AnthropicProviderService;

    const { context } = buildNodeContext({
      type: NODE_TYPES.AI_MODEL,
      config: {
        prompt: 'Write to {{ $node["Lead"].json.name }}',
        system: 'You are terse.',
        effort: 'low',
        thinking: false,
      },
      upstream: { Lead: { name: 'John' } },
    });

    const result = await new AiModelExecutor(provider).execute(context);

    expect(complete.mock.calls[0]?.[0]).toMatchObject({
      prompt: 'Write to John',
      system: 'You are terse.',
      effort: 'low',
      thinking: false,
    });
    expect(result.output.json).toMatchObject({ text: 'drafted', model: 'claude-opus-5' });
  });

  it('rejects a prompt that resolves to nothing', async () => {
    const provider = { complete: vi.fn() } as unknown as AnthropicProviderService;
    const { context } = buildNodeContext({
      type: NODE_TYPES.AI_MODEL,
      config: { prompt: '{{ $node["T"].json.blank }}' },
      upstream: { T: { blank: '   ' } },
    });

    await expect(new AiModelExecutor(provider).execute(context)).rejects.toMatchObject({
      code: 'AI_PROMPT_EMPTY',
    });
  });

  it('parses a JSON reply, including one wrapped in a code fence', async () => {
    const provider = {
      complete: vi.fn().mockResolvedValue({
        text: '```json\n{"intent":"interested"}\n```',
        model: 'claude-opus-5',
        stopReason: 'end_turn',
        usage: { inputTokens: 1, outputTokens: 1 },
      }),
    } as unknown as AnthropicProviderService;

    const { context } = buildNodeContext({
      type: NODE_TYPES.AI_MODEL,
      config: { prompt: 'classify', parseJsonResponse: true },
    });

    const result = await new AiModelExecutor(provider).execute(context);
    expect(result.output.json.data).toEqual({ intent: 'interested' });
  });

  it('fails readably when JSON was requested but not returned', async () => {
    const provider = {
      complete: vi.fn().mockResolvedValue({
        text: 'sorry, prose',
        model: 'claude-opus-5',
        stopReason: 'end_turn',
        usage: { inputTokens: 1, outputTokens: 1 },
      }),
    } as unknown as AnthropicProviderService;

    const { context } = buildNodeContext({
      type: NODE_TYPES.AI_MODEL,
      config: { prompt: 'classify', parseJsonResponse: true },
    });

    await expect(new AiModelExecutor(provider).execute(context)).rejects.toMatchObject({
      code: 'AI_RESPONSE_NOT_JSON',
    });
  });
});

describe('GmailSendExecutor', () => {
  const baseConfig = {
    credentialId: 'google-1',
    to: 'lead@example.com',
    cc: '',
    bcc: '',
    subject: 'Hello',
    body: 'Body text',
    bodyType: 'text' as const,
    threadId: '',
    replyToMessageId: '',
  };

  function googleStub(response: unknown = { id: 'msg-1', threadId: 'thread-1' }) {
    const request = vi.fn().mockResolvedValue(response);
    const service = new GoogleApiService({} as never);
    service.request = request as never;
    return { service, request };
  }

  it('requires a credential', async () => {
    const { service } = googleStub();
    const { context } = buildNodeContext({
      type: NODE_TYPES.GMAIL_SEND_MESSAGE,
      config: { ...baseConfig, credentialId: null },
    });

    await expect(new GmailSendExecutor(service).execute(context)).rejects.toMatchObject({
      code: 'CREDENTIAL_REQUIRED',
    });
  });

  it('asks for a Google credential specifically', async () => {
    const { service } = googleStub();
    const { context, credentialCalls } = buildNodeContext({
      type: NODE_TYPES.GMAIL_SEND_MESSAGE,
      config: baseConfig,
      credentials: { 'google-1': { accessToken: 'token-1' } },
    });

    await new GmailSendExecutor(service).execute(context);
    expect(credentialCalls[0]?.expectedTypes).toEqual([CREDENTIAL_TYPES.GOOGLE_OAUTH2]);
  });

  it('builds a base64url RFC 5322 message with the resolved fields', async () => {
    const { service, request } = googleStub();
    const { context } = buildNodeContext({
      type: NODE_TYPES.GMAIL_SEND_MESSAGE,
      config: {
        ...baseConfig,
        to: '{{ $node["Lead"].json.email }}',
        subject: 'Hi {{ $node["Lead"].json.name }}',
      },
      upstream: { Lead: { email: 'john@example.com', name: 'John' } },
      credentials: { 'google-1': { accessToken: 'token-1' } },
    });

    await new GmailSendExecutor(service).execute(context);

    const raw = (request.mock.calls[0]?.[0].body as { raw: string }).raw;
    const decoded = Buffer.from(raw, 'base64url').toString('utf8');

    expect(decoded).toContain('To: john@example.com');
    expect(decoded).toContain('Subject: Hi John');
    expect(decoded).toContain('Content-Type: text/plain; charset="UTF-8"');
    expect(decoded.endsWith('Body text')).toBe(true);
  });

  it('encodes a non-ASCII subject per RFC 2047', async () => {
    const { service, request } = googleStub();
    const { context } = buildNodeContext({
      type: NODE_TYPES.GMAIL_SEND_MESSAGE,
      config: { ...baseConfig, subject: 'Grüße' },
      credentials: { 'google-1': { accessToken: 'token-1' } },
    });

    await new GmailSendExecutor(service).execute(context);

    const raw = (request.mock.calls[0]?.[0].body as { raw: string }).raw;
    const decoded = Buffer.from(raw, 'base64url').toString('utf8');
    expect(decoded).toContain('Subject: =?UTF-8?B?');
    expect(decoded).not.toContain('Subject: Grüße');
  });

  it('adds threading headers when replying', async () => {
    const { service, request } = googleStub();
    const { context } = buildNodeContext({
      type: NODE_TYPES.GMAIL_SEND_MESSAGE,
      config: { ...baseConfig, threadId: 'thread-9', replyToMessageId: '<abc@mail>' },
      credentials: { 'google-1': { accessToken: 'token-1' } },
    });

    await new GmailSendExecutor(service).execute(context);

    const body = request.mock.calls[0]?.[0].body as { raw: string; threadId?: string };
    const decoded = Buffer.from(body.raw, 'base64url').toString('utf8');

    expect(body.threadId).toBe('thread-9');
    expect(decoded).toContain('In-Reply-To: <abc@mail>');
    expect(decoded).toContain('References: <abc@mail>');
  });

  it('reports the sent message ids', async () => {
    const { service } = googleStub({ id: 'msg-7', threadId: 'thr-7' });
    const { context } = buildNodeContext({
      type: NODE_TYPES.GMAIL_SEND_MESSAGE,
      config: baseConfig,
      credentials: { 'google-1': { accessToken: 'token-1' } },
    });

    const result = await new GmailSendExecutor(service).execute(context);
    expect(result.output.json).toEqual({
      messageId: 'msg-7',
      threadId: 'thr-7',
      to: 'lead@example.com',
    });
  });

  it('never logs the message body', async () => {
    const { service } = googleStub();
    const { context, logs } = buildNodeContext({
      type: NODE_TYPES.GMAIL_SEND_MESSAGE,
      config: { ...baseConfig, body: 'CONFIDENTIAL CONTENT' },
      credentials: { 'google-1': { accessToken: 'token-1' } },
    });

    await new GmailSendExecutor(service).execute(context);
    expect(JSON.stringify(logs)).not.toContain('CONFIDENTIAL');
  });
});

describe('GoogleSheetsAppendRowExecutor', () => {
  const baseConfig = {
    credentialId: 'google-1',
    spreadsheetId: 'sheet-1',
    sheetName: 'Leads',
    valueInputOption: 'USER_ENTERED' as const,
    values: [
      { key: 'Email', value: '{{ $node["Lead"].json.email }}' },
      { key: 'Source', value: 'website' },
    ],
  };

  function googleStub(response: unknown = { updates: { updatedRange: 'Leads!A2:B2', updatedRows: 1 } }) {
    const request = vi.fn().mockResolvedValue(response);
    const service = new GoogleApiService({} as never);
    service.request = request as never;
    return { service, request };
  }

  it('sends the row in configured order', async () => {
    const { service, request } = googleStub();
    const { context } = buildNodeContext({
      type: NODE_TYPES.GOOGLE_SHEETS_APPEND_ROW,
      config: baseConfig,
      upstream: { Lead: { email: 'john@example.com' } },
      credentials: { 'google-1': { accessToken: 'token-1' } },
    });

    const result = await new GoogleSheetsAppendRowExecutor(service).execute(context);

    expect(request.mock.calls[0]?.[0].body).toEqual({
      values: [['john@example.com', 'website']],
    });
    expect(result.output.json).toMatchObject({ updatedRows: 1, updatedRange: 'Leads!A2:B2' });
  });

  it('quotes a sheet name that needs it, so it is not read as a range', async () => {
    const { service, request } = googleStub();
    const { context } = buildNodeContext({
      type: NODE_TYPES.GOOGLE_SHEETS_APPEND_ROW,
      config: { ...baseConfig, sheetName: "Bob's Leads" },
      upstream: { Lead: { email: 'a@b.com' } },
      credentials: { 'google-1': { accessToken: 'token-1' } },
    });

    await new GoogleSheetsAppendRowExecutor(service).execute(context);

    const url = request.mock.calls[0]?.[0].url as string;
    // Single quotes doubled, then URL-encoded.
    expect(decodeURIComponent(url)).toContain("'Bob''s Leads'!A1");
  });

  it('requires at least one column', async () => {
    const { service } = googleStub();
    const { context } = buildNodeContext({
      type: NODE_TYPES.GOOGLE_SHEETS_APPEND_ROW,
      config: { ...baseConfig, values: [] },
      credentials: { 'google-1': { accessToken: 'token-1' } },
    });

    await expect(
      new GoogleSheetsAppendRowExecutor(service).execute(context),
    ).rejects.toMatchObject({ code: 'SHEETS_NO_VALUES' });
  });

  it('propagates a Google error as a node failure', async () => {
    const service = new GoogleApiService({} as never);
    service.request = vi
      .fn()
      .mockRejectedValue(
        new NodeExecutionError('Google API error 403: insufficient permissions', {
          code: 'GOOGLE_API_403',
        }),
      ) as never;

    const { context } = buildNodeContext({
      type: NODE_TYPES.GOOGLE_SHEETS_APPEND_ROW,
      config: baseConfig,
      upstream: { Lead: { email: 'a@b.com' } },
      credentials: { 'google-1': { accessToken: 'token-1' } },
    });

    await expect(
      new GoogleSheetsAppendRowExecutor(service).execute(context),
    ).rejects.toMatchObject({ code: 'GOOGLE_API_403' });
  });
});
