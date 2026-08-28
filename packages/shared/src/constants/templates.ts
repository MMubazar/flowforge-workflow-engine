import { DEFAULT_PORT_ID, ERROR_PORT_ID, NODE_TYPES } from './node-types';
import type { WorkflowEdge } from '../types/edge';
import type { WorkflowNode } from '../types/node';

/**
 * Built-in workflow templates (Phase 4).
 *
 * They live in the shared package as plain data rather than in the database because they
 * are part of the product, not user content: they ship with a release, they are typed
 * against the same node schemas the validator enforces, and instantiating one is a normal
 * workflow create.
 *
 * Every template is deliberately runnable *after* the user fills in the obvious blanks
 * (a credential, a spreadsheet id), and every credential reference starts as null — a
 * template must never carry a secret or point at someone else's account.
 */
export interface WorkflowTemplate {
  id: string;
  name: string;
  description: string;
  category: 'email' | 'data' | 'ai' | 'basics';
  /** Lucide icon name, resolved by the web app. */
  icon: string;
  /** What the user still has to provide. Shown before they clone it. */
  requires: string[];
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
}

const edge = (id: string, source: string, target: string, sourceHandle?: string): WorkflowEdge => ({
  id,
  source,
  target,
  sourceHandle: sourceHandle ?? DEFAULT_PORT_ID,
  targetHandle: DEFAULT_PORT_ID,
});

export const WORKFLOW_TEMPLATES: WorkflowTemplate[] = [
  {
    id: 'lead-capture-to-sheet',
    name: 'Lead capture → Google Sheet',
    description:
      'Receive a lead from a form or website webhook, normalise the fields, and append a row to a spreadsheet.',
    category: 'data',
    icon: 'table',
    requires: ['A Google credential', 'A spreadsheet id'],
    nodes: [
      {
        id: 'trigger',
        type: NODE_TYPES.WEBHOOK_TRIGGER,
        position: { x: 80, y: 200 },
        data: {
          label: 'Webhook Trigger',
          config: {
            description: 'Lead submitted on the website',
            httpMethod: 'POST',
            validationMode: 'fields',
            fields: [
              { name: 'name', type: 'string', required: true },
              { name: 'email', type: 'string', required: true },
              { name: 'company', type: 'string', required: false },
            ],
            secretCredentialId: null,
          },
        },
      },
      {
        id: 'normalise',
        type: NODE_TYPES.SET_DATA,
        position: { x: 420, y: 200 },
        data: {
          label: 'Normalise Lead',
          config: {
            keepInputData: false,
            fields: [
              { key: 'name', value: '{{ $node["Webhook Trigger"].json.name }}' },
              { key: 'email', value: '{{ $node["Webhook Trigger"].json.email }}' },
              { key: 'company', value: '{{ $node["Webhook Trigger"].json.company }}' },
              { key: 'source', value: 'website' },
            ],
          },
        },
      },
      {
        id: 'append',
        type: NODE_TYPES.GOOGLE_SHEETS_APPEND_ROW,
        position: { x: 760, y: 200 },
        data: {
          label: 'Append To Sheet',
          config: {
            credentialId: null,
            spreadsheetId: '',
            sheetName: 'Leads',
            valueInputOption: 'USER_ENTERED',
            values: [
              { key: 'Name', value: '{{ $node["Normalise Lead"].json.name }}' },
              { key: 'Email', value: '{{ $node["Normalise Lead"].json.email }}' },
              { key: 'Company', value: '{{ $node["Normalise Lead"].json.company }}' },
              { key: 'Source', value: '{{ $node["Normalise Lead"].json.source }}' },
            ],
          },
        },
      },
      {
        id: 'log',
        type: NODE_TYPES.LOG_OUTPUT,
        position: { x: 1100, y: 200 },
        data: { label: 'Log Output', config: { level: 'info', message: 'Lead stored' } },
      },
    ],
    edges: [
      edge('e1', 'trigger', 'normalise'),
      edge('e2', 'normalise', 'append'),
      edge('e3', 'append', 'log'),
    ],
  },

  {
    id: 'ai-outreach-email',
    name: 'AI outreach email',
    description:
      'Take a lead, have Claude draft a short personalised email, and send it through Gmail. The first building block of the email automation suite.',
    category: 'email',
    icon: 'mail',
    requires: ['ANTHROPIC_API_KEY on the server', 'A Google credential'],
    nodes: [
      {
        id: 'trigger',
        type: NODE_TYPES.WEBHOOK_TRIGGER,
        position: { x: 80, y: 200 },
        data: {
          label: 'Webhook Trigger',
          config: {
            description: 'A lead to reach out to',
            httpMethod: 'POST',
            validationMode: 'fields',
            fields: [
              { name: 'name', type: 'string', required: true },
              { name: 'email', type: 'string', required: true },
              { name: 'company', type: 'string', required: false },
            ],
            secretCredentialId: null,
          },
        },
      },
      {
        id: 'writer',
        type: NODE_TYPES.AI_MODEL,
        position: { x: 420, y: 200 },
        data: {
          label: 'AI Email Writer',
          config: {
            model: 'claude-opus-5',
            system:
              'You write short, specific B2B outreach emails. No pleasantries, no buzzwords, ' +
              'no more than 90 words. Return only the email body.',
            prompt:
              'Write an outreach email to {{ $node["Webhook Trigger"].json.name }} at ' +
              '{{ $node["Webhook Trigger"].json.company }}. Mention one concrete reason ' +
              'workflow automation would help a company like theirs.',
            maxTokens: 1024,
            effort: 'medium',
            thinking: true,
            parseJsonResponse: false,
          },
        },
      },
      {
        id: 'send',
        type: NODE_TYPES.GMAIL_SEND_MESSAGE,
        position: { x: 760, y: 200 },
        data: {
          label: 'Gmail Send Message',
          config: {
            credentialId: null,
            to: '{{ $node["Webhook Trigger"].json.email }}',
            cc: '',
            bcc: '',
            subject: 'Quick idea for {{ $node["Webhook Trigger"].json.company }}',
            body: '{{ $node["AI Email Writer"].json.text }}',
            bodyType: 'text',
            threadId: '',
            replyToMessageId: '',
          },
          runtime: { timeoutMs: 30_000, maxAttempts: 3, backoffMs: 2_000, onError: 'errorBranch' },
        },
      },
      {
        id: 'failed',
        type: NODE_TYPES.LOG_OUTPUT,
        position: { x: 1100, y: 330 },
        data: { label: 'Send Failed', config: { level: 'warn', message: 'Could not send' } },
      },
      {
        id: 'sent',
        type: NODE_TYPES.LOG_OUTPUT,
        position: { x: 1100, y: 140 },
        data: { label: 'Sent', config: { level: 'info', message: 'Outreach sent' } },
      },
    ],
    edges: [
      edge('e1', 'trigger', 'writer'),
      edge('e2', 'writer', 'send'),
      edge('e3', 'send', 'sent'),
      edge('e4', 'send', 'failed', ERROR_PORT_ID),
    ],
  },

  {
    id: 'daily-ai-digest',
    name: 'Daily AI digest',
    description:
      'Every weekday morning, fetch data from an API, have Claude summarise it, and email the digest to yourself.',
    category: 'ai',
    icon: 'clock',
    requires: ['ANTHROPIC_API_KEY on the server', 'A Google credential', 'An API URL'],
    nodes: [
      {
        id: 'schedule',
        type: NODE_TYPES.SCHEDULE_TRIGGER,
        position: { x: 80, y: 200 },
        data: {
          label: 'Schedule Trigger',
          config: { cron: '0 8 * * 1-5', timezone: 'UTC', active: false },
        },
      },
      {
        id: 'fetch',
        type: NODE_TYPES.HTTP_REQUEST,
        position: { x: 420, y: 200 },
        data: {
          label: 'Fetch Data',
          config: {
            method: 'GET',
            url: 'https://api.example.com/reports/today',
            headers: [],
            body: '',
            contentType: 'none',
            timeoutMs: 15_000,
            credentialId: null,
          },
          runtime: { timeoutMs: 30_000, maxAttempts: 3, backoffMs: 2_000, onError: 'stop' },
        },
      },
      {
        id: 'summarise',
        type: NODE_TYPES.AI_MODEL,
        position: { x: 760, y: 200 },
        data: {
          label: 'Summarise',
          config: {
            model: 'claude-opus-5',
            system: 'You write terse daily digests. Lead with what changed. Use short bullets.',
            prompt:
              'Summarise this payload for a morning digest:\n\n' +
              '{{ $node["Fetch Data"].json.body }}',
            maxTokens: 1500,
            effort: 'medium',
            thinking: true,
            parseJsonResponse: false,
          },
        },
      },
      {
        id: 'email',
        type: NODE_TYPES.GMAIL_SEND_MESSAGE,
        position: { x: 1100, y: 200 },
        data: {
          label: 'Email Digest',
          config: {
            credentialId: null,
            to: '',
            cc: '',
            bcc: '',
            subject: 'Daily digest — {{ $node["Schedule Trigger"].json.firedAt }}',
            body: '{{ $node["Summarise"].json.text }}',
            bodyType: 'text',
            threadId: '',
            replyToMessageId: '',
          },
        },
      },
    ],
    edges: [
      edge('e1', 'schedule', 'fetch'),
      edge('e2', 'fetch', 'summarise'),
      edge('e3', 'summarise', 'email'),
    ],
  },

  {
    id: 'reply-classifier',
    name: 'AI reply classifier',
    description:
      'Classify an incoming email reply as interested, question or negative, then branch on the result with a Code node.',
    category: 'email',
    icon: 'sparkles',
    requires: ['ANTHROPIC_API_KEY on the server'],
    nodes: [
      {
        id: 'trigger',
        type: NODE_TYPES.WEBHOOK_TRIGGER,
        position: { x: 80, y: 200 },
        data: {
          label: 'Webhook Trigger',
          config: {
            description: 'An email reply to classify',
            httpMethod: 'POST',
            validationMode: 'fields',
            fields: [
              { name: 'from', type: 'string', required: true },
              { name: 'body', type: 'string', required: true },
            ],
            secretCredentialId: null,
          },
        },
      },
      {
        id: 'classify',
        type: NODE_TYPES.AI_MODEL,
        position: { x: 420, y: 200 },
        data: {
          label: 'AI Reply Classifier',
          config: {
            model: 'claude-opus-5',
            system:
              'Classify sales email replies. Respond with JSON only: ' +
              '{"intent":"interested|question|negative|other","confidence":0-1,"reason":"..."}',
            prompt: 'Reply to classify:\n\n{{ $node["Webhook Trigger"].json.body }}',
            maxTokens: 512,
            effort: 'low',
            thinking: false,
            parseJsonResponse: true,
          },
        },
      },
      {
        id: 'route',
        type: NODE_TYPES.CODE,
        position: { x: 760, y: 200 },
        data: {
          label: 'Route Reply',
          config: {
            code: [
              '// `input` is the classifier output. Decide what happens next.',
              'const intent = input.data && input.data.intent;',
              'const nextStep = intent === "interested"',
              '  ? "book_a_call"',
              '  : intent === "question"',
              '    ? "draft_an_answer"',
              '    : "stop";',
              '',
              'return { intent: intent || "other", nextStep, from: input.from || null };',
            ].join('\n'),
            memoryLimitMb: 32,
          },
        },
      },
      {
        id: 'log',
        type: NODE_TYPES.LOG_OUTPUT,
        position: { x: 1100, y: 200 },
        data: { label: 'Log Output', config: { level: 'info', message: 'Reply routed' } },
      },
    ],
    edges: [
      edge('e1', 'trigger', 'classify'),
      edge('e2', 'classify', 'route'),
      edge('e3', 'route', 'log'),
    ],
  },
];

export const TEMPLATE_CATEGORY_LABELS: Record<WorkflowTemplate['category'], string> = {
  basics: 'Basics',
  data: 'Data',
  email: 'Email',
  ai: 'AI',
};

export function findTemplate(id: string): WorkflowTemplate | undefined {
  return WORKFLOW_TEMPLATES.find((template) => template.id === id);
}
