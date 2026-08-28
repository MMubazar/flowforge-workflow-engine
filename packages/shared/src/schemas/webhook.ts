import { z } from 'zod';
import type { WebhookField, WebhookTriggerConfig } from './node-configs';
import { jsonRecordSchema } from './primitives';

/**
 * Builds a Zod schema for an incoming webhook payload from the node's configured
 * field list (§Phase 3 "validate webhook input with Zod where a configured schema
 * exists").
 *
 * Two decisions worth stating:
 *  - unknown keys are allowed through (`passthrough`): a caller adding a field must
 *    not break an existing workflow;
 *  - with `validationMode: 'none'` the payload only has to be a JSON object, which is
 *    the Phase 1/2 behaviour.
 *
 * It lives in the shared package so the editor can validate a sample payload against
 * exactly what the endpoint will enforce.
 */
export function buildWebhookPayloadSchema(
  config: Pick<WebhookTriggerConfig, 'validationMode' | 'fields'>,
): z.ZodType<Record<string, unknown>> {
  if (config.validationMode === 'none' || config.fields.length === 0) {
    return jsonRecordSchema;
  }

  const shape: Record<string, z.ZodTypeAny> = {};
  for (const field of config.fields) {
    const base = fieldSchema(field);
    shape[field.name] = field.required ? base : base.optional();
  }

  return z.object(shape).passthrough() as unknown as z.ZodType<Record<string, unknown>>;
}

function fieldSchema(field: WebhookField): z.ZodTypeAny {
  switch (field.type) {
    case 'number':
      return z.number({ invalid_type_error: `"${field.name}" must be a number` });
    case 'boolean':
      return z.boolean({ invalid_type_error: `"${field.name}" must be a boolean` });
    case 'object':
      return z.record(z.unknown());
    case 'array':
      return z.array(z.unknown());
    case 'string':
    default:
      return z.string({ invalid_type_error: `"${field.name}" must be a string` });
  }
}

export const WEBHOOK_MODES = { PRODUCTION: 'production', TEST: 'test' } as const;
export type WebhookMode = (typeof WEBHOOK_MODES)[keyof typeof WEBHOOK_MODES];

/**
 * Canonical webhook paths. Shared so the editor shows exactly the URL the API serves
 * — a copy-pasteable URL that is wrong is worse than no URL at all.
 */
export function webhookPath(workflowId: string, nodeId: string, mode: WebhookMode): string {
  const prefix = mode === WEBHOOK_MODES.TEST ? '/webhook-test' : '/webhook';
  return `${prefix}/${encodeURIComponent(workflowId)}/${encodeURIComponent(nodeId)}`;
}

export function webhookUrl(
  apiBaseUrl: string,
  workflowId: string,
  nodeId: string,
  mode: WebhookMode,
): string {
  return `${apiBaseUrl.replace(/\/$/, '')}${webhookPath(workflowId, nodeId, mode)}`;
}
