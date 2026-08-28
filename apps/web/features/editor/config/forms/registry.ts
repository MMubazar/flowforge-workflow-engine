import { NODE_TYPES, type NodeType } from '@repo/shared';
import type { ComponentType } from 'react';
import type { EditorNode } from '@/types/editor';
import { AiModelForm } from './ai-model-form';
import { CodeForm } from './code-form';
import { GmailSendForm } from './gmail-send-form';
import { GoogleSheetsAppendForm } from './google-sheets-append-form';
import { HttpRequestForm } from './http-request-form';
import { ScheduleTriggerForm } from './schedule-trigger-form';
import { LogOutputForm } from './log-output-form';
import { SetDataForm } from './set-data-form';
import { WebhookTriggerForm } from './webhook-trigger-form';

export interface NodeConfigFormProps {
  node: EditorNode;
}

/**
 * type -> config form. The UI mirror of the backend NodeRegistry: the config panel
 * looks the form up here instead of branching on node type, so adding a node type
 * means adding one entry.
 */
export const NODE_CONFIG_FORMS: Record<NodeType, ComponentType<NodeConfigFormProps>> = {
  [NODE_TYPES.WEBHOOK_TRIGGER]: WebhookTriggerForm,
  [NODE_TYPES.SCHEDULE_TRIGGER]: ScheduleTriggerForm,
  [NODE_TYPES.HTTP_REQUEST]: HttpRequestForm,
  [NODE_TYPES.SET_DATA]: SetDataForm,
  [NODE_TYPES.LOG_OUTPUT]: LogOutputForm,
  [NODE_TYPES.AI_MODEL]: AiModelForm,
  [NODE_TYPES.CODE]: CodeForm,
  [NODE_TYPES.GMAIL_SEND_MESSAGE]: GmailSendForm,
  [NODE_TYPES.GOOGLE_SHEETS_APPEND_ROW]: GoogleSheetsAppendForm,
};
