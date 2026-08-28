import { z } from 'zod';
import { HTTP_METHODS } from '../constants/execution';
import { NODE_TYPES, type NodeType } from '../constants/node-types';
import { keyValueRowSchema } from './primitives';

/**
 * One Zod schema per node type. This is the *only* place a node's configuration
 * shape is defined: the config panel, the API DTO validation and the engine's
 * pre-execution config check all read from here.
 */

export const WEBHOOK_HTTP_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const;
export type WebhookHttpMethod = (typeof WEBHOOK_HTTP_METHODS)[number];

export const WEBHOOK_FIELD_TYPES = ['string', 'number', 'boolean', 'object', 'array'] as const;
export type WebhookFieldType = (typeof WEBHOOK_FIELD_TYPES)[number];

export const webhookFieldSchema = z.object({
  name: z.string().min(1, 'Field name is required').max(200),
  type: z.enum(WEBHOOK_FIELD_TYPES).default('string'),
  required: z.boolean().default(true),
});

export type WebhookField = z.infer<typeof webhookFieldSchema>;

export const webhookTriggerConfigSchema = z.object({
  description: z.string().max(500).default(''),
  /** The method the public endpoint accepts. Anything else gets 405. */
  httpMethod: z.enum(WEBHOOK_HTTP_METHODS).default('POST'),
  /**
   * When 'fields', the incoming payload is validated with a Zod schema built from
   * `fields` before an execution is created — so a malformed call is a 400 to the
   * caller, not a failed run to debug.
   */
  validationMode: z.enum(['none', 'fields']).default('none'),
  fields: z.array(webhookFieldSchema).max(50).default([]),
  /**
   * Optional shared-secret check. References an httpHeaderAuth credential: the
   * request must carry that header with that value. The secret is never in this
   * config — only the credential id is.
   */
  secretCredentialId: z.string().nullable().default(null),
});

export const cronExpressionSchema = z
  .string()
  .trim()
  .min(1, 'A cron expression is required')
  .max(200)
  .refine(
    (value) => {
      const fields = value.split(/\s+/);
      return fields.length === 5 || fields.length === 6;
    },
    { message: 'Expected 5 fields (minute hour day month weekday), or 6 with seconds' },
  );

export const scheduleTriggerConfigSchema = z.object({
  cron: cronExpressionSchema.default('0 9 * * 1-5'),
  /** IANA timezone. Cron fires in this zone, not the server's. */
  timezone: z.string().min(1).max(100).default('UTC'),
  /**
   * Schedules are inactive until switched on, so saving a draft workflow never
   * starts firing jobs behind the user's back.
   */
  active: z.boolean().default(false),
});

export const httpRequestConfigSchema = z.object({
  method: z.enum(HTTP_METHODS).default('GET'),
  url: z.string().min(1, 'URL is required').max(2_048),
  headers: z.array(keyValueRowSchema).max(50).default([]),
  /**
   * Raw request body template. Expressions are resolved first, then the result is
   * parsed as JSON when `contentType` is json. Keeping it a string (rather than a
   * nested object) is what lets `{{ ... }}` appear at any depth in Phase 1.
   */
  body: z.string().max(100_000).default(''),
  contentType: z.enum(['json', 'text', 'none']).default('json'),
  timeoutMs: z.number().int().min(100).max(60_000).default(15_000),
  /** Phase 3: references a Credential row. Never holds a secret value. */
  credentialId: z.string().nullable().default(null),
});

export const setDataConfigSchema = z.object({
  fields: z.array(keyValueRowSchema).max(100).default([]),
  /** When true the upstream JSON is spread in before the configured fields. */
  keepInputData: z.boolean().default(false),
});

export const logOutputConfigSchema = z.object({
  level: z.enum(['debug', 'info', 'warn']).default('info'),
  message: z.string().max(500).default(''),
});

/* -------------------------------------------------------------------------- */
/* Phase 2 nodes                                                              */
/* -------------------------------------------------------------------------- */

/**
 * Models are restricted to the ones whose request surface this node actually
 * sends: adaptive thinking + `output_config.effort`, and NO sampling parameters
 * (temperature/top_p are rejected with a 400 on these models, which is why the
 * config deliberately has no temperature field).
 */
export const AI_MODELS = ['claude-opus-5', 'claude-sonnet-5'] as const;
export type AiModelId = (typeof AI_MODELS)[number];

export const AI_EFFORT_LEVELS = ['low', 'medium', 'high', 'xhigh', 'max'] as const;

export const aiModelConfigSchema = z.object({
  model: z.enum(AI_MODELS).default('claude-opus-5'),
  system: z.string().max(20_000).default(''),
  prompt: z.string().min(1, 'Prompt is required').max(100_000),
  maxTokens: z.number().int().min(1).max(64_000).default(4_096),
  effort: z.enum(AI_EFFORT_LEVELS).default('medium'),
  /** Adaptive thinking. Off trades quality for latency on simple prompts. */
  thinking: z.boolean().default(true),
  /** Parse the model's reply as JSON and emit it as `json.data`. */
  parseJsonResponse: z.boolean().default(false),
});

export const codeConfigSchema = z.object({
  /**
   * Body of a function that receives `input` (the upstream `json` object) and must
   * return an object. Runs in an isolated-vm sandbox: no require, no network, no
   * timers, no host globals.
   */
  code: z.string().min(1, 'Code is required').max(50_000),
  memoryLimitMb: z.number().int().min(8).max(256).default(64),
});

export const gmailSendMessageConfigSchema = z.object({
  /** Phase 3 credential reference. The node cannot send without it. */
  credentialId: z.string().nullable().default(null),
  to: z.string().min(1, 'At least one recipient is required').max(2_000),
  cc: z.string().max(2_000).default(''),
  bcc: z.string().max(2_000).default(''),
  subject: z.string().max(500).default(''),
  body: z.string().max(200_000).default(''),
  bodyType: z.enum(['text', 'html']).default('text'),
  /** Set both to reply inside an existing thread (used by the follow-up agents). */
  threadId: z.string().max(200).default(''),
  replyToMessageId: z.string().max(200).default(''),
});

export const googleSheetsAppendRowConfigSchema = z.object({
  credentialId: z.string().nullable().default(null),
  spreadsheetId: z.string().min(1, 'Spreadsheet ID is required').max(200),
  sheetName: z.string().min(1).max(200).default('Sheet1'),
  /**
   * One row. Order defines the columns; the row `key` is only a human label shown
   * in the editor (the Sheets API is positional).
   */
  values: z.array(keyValueRowSchema).max(50).default([]),
  valueInputOption: z.enum(['RAW', 'USER_ENTERED']).default('USER_ENTERED'),
});

export type WebhookTriggerConfig = z.infer<typeof webhookTriggerConfigSchema>;
export type ScheduleTriggerConfig = z.infer<typeof scheduleTriggerConfigSchema>;
export type AiModelConfig = z.infer<typeof aiModelConfigSchema>;
export type CodeConfig = z.infer<typeof codeConfigSchema>;
export type GmailSendMessageConfig = z.infer<typeof gmailSendMessageConfigSchema>;
export type GoogleSheetsAppendRowConfig = z.infer<typeof googleSheetsAppendRowConfigSchema>;
export type HttpRequestConfig = z.infer<typeof httpRequestConfigSchema>;
export type SetDataConfig = z.infer<typeof setDataConfigSchema>;
export type LogOutputConfig = z.infer<typeof logOutputConfigSchema>;

/** Compile-time map from node type to its parsed config type. */
export interface NodeConfigMap {
  [NODE_TYPES.WEBHOOK_TRIGGER]: WebhookTriggerConfig;
  [NODE_TYPES.HTTP_REQUEST]: HttpRequestConfig;
  [NODE_TYPES.SET_DATA]: SetDataConfig;
  [NODE_TYPES.LOG_OUTPUT]: LogOutputConfig;
  [NODE_TYPES.AI_MODEL]: AiModelConfig;
  [NODE_TYPES.CODE]: CodeConfig;
  [NODE_TYPES.GMAIL_SEND_MESSAGE]: GmailSendMessageConfig;
  [NODE_TYPES.GOOGLE_SHEETS_APPEND_ROW]: GoogleSheetsAppendRowConfig;
  [NODE_TYPES.SCHEDULE_TRIGGER]: ScheduleTriggerConfig;
}

/**
 * Input is `unknown` on purpose: these schemas parse untrusted/incomplete config
 * (a request body, a draft in the editor) and apply defaults on the way out.
 */
export type NodeConfigSchema<T> = z.ZodType<T, z.ZodTypeDef, unknown>;

export const NODE_CONFIG_SCHEMAS: { [K in NodeType]: NodeConfigSchema<NodeConfigMap[K]> } = {
  [NODE_TYPES.WEBHOOK_TRIGGER]: webhookTriggerConfigSchema,
  [NODE_TYPES.HTTP_REQUEST]: httpRequestConfigSchema,
  [NODE_TYPES.SET_DATA]: setDataConfigSchema,
  [NODE_TYPES.LOG_OUTPUT]: logOutputConfigSchema,
  [NODE_TYPES.AI_MODEL]: aiModelConfigSchema,
  [NODE_TYPES.CODE]: codeConfigSchema,
  [NODE_TYPES.GMAIL_SEND_MESSAGE]: gmailSendMessageConfigSchema,
  [NODE_TYPES.GOOGLE_SHEETS_APPEND_ROW]: googleSheetsAppendRowConfigSchema,
  [NODE_TYPES.SCHEDULE_TRIGGER]: scheduleTriggerConfigSchema,
};

/** Config a freshly dropped node starts with. */
export const DEFAULT_NODE_CONFIGS: { [K in NodeType]: NodeConfigMap[K] } = {
  [NODE_TYPES.WEBHOOK_TRIGGER]: {
    description: '',
    httpMethod: 'POST',
    validationMode: 'none',
    fields: [],
    secretCredentialId: null,
  },
  [NODE_TYPES.HTTP_REQUEST]: {
    method: 'GET',
    url: '',
    headers: [],
    body: '',
    contentType: 'json',
    timeoutMs: 15_000,
    credentialId: null,
  },
  [NODE_TYPES.SET_DATA]: { fields: [], keepInputData: false },
  [NODE_TYPES.LOG_OUTPUT]: { level: 'info', message: '' },
  [NODE_TYPES.AI_MODEL]: {
    model: 'claude-opus-5',
    system: '',
    prompt: '',
    maxTokens: 4_096,
    effort: 'medium',
    thinking: true,
    parseJsonResponse: false,
  },
  [NODE_TYPES.CODE]: {
    code: '// `input` is the upstream json object. Return an object.\nreturn { ...input };',
    memoryLimitMb: 64,
  },
  [NODE_TYPES.GMAIL_SEND_MESSAGE]: {
    credentialId: null,
    to: '',
    cc: '',
    bcc: '',
    subject: '',
    body: '',
    bodyType: 'text',
    threadId: '',
    replyToMessageId: '',
  },
  [NODE_TYPES.GOOGLE_SHEETS_APPEND_ROW]: {
    credentialId: null,
    spreadsheetId: '',
    sheetName: 'Sheet1',
    values: [],
    valueInputOption: 'USER_ENTERED',
  },
  [NODE_TYPES.SCHEDULE_TRIGGER]: {
    cron: '0 9 * * 1-5',
    timezone: 'UTC',
    active: false,
  },
};

export function getNodeConfigSchema<T extends NodeType>(type: T): NodeConfigSchema<NodeConfigMap[T]> {
  return NODE_CONFIG_SCHEMAS[type];
}

export function getDefaultNodeConfig<T extends NodeType>(type: T): NodeConfigMap[T] {
  // Deep copy so callers cannot mutate the shared default objects. The configs are
  // plain JSON, so a JSON round-trip is sufficient and dependency-free.
  return JSON.parse(JSON.stringify(DEFAULT_NODE_CONFIGS[type])) as NodeConfigMap[T];
}
