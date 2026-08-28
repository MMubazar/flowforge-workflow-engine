'use client';

import {
  CREDENTIAL_TYPES,
  WEBHOOK_FIELD_TYPES,
  WEBHOOK_HTTP_METHODS,
  WEBHOOK_MODES,
  webhookTriggerConfigSchema,
  webhookUrl,
  type WebhookField,
} from '@repo/shared';
import { Check, Copy, Loader2, Plus, Radio, Trash2, X } from 'lucide-react';
import { useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { useWebhookTest } from '@/hooks/use-webhook-test';
import { API_URL } from '@/lib/api-client';
import { useWorkflowEditorStore } from '@/stores/workflow-editor-store';
import { JsonViewer } from '../../execution/json-viewer';
import { CredentialPicker } from '../credential-picker';
import { Field } from '../field';
import { fieldErrors, readEnum, readNullableString, readString } from '../read-config';
import { useConfigForm } from './use-config-form';
import type { NodeConfigFormProps } from './registry';

const VALIDATION_MODES = ['none', 'fields'] as const;

export function WebhookTriggerForm({ node }: NodeConfigFormProps) {
  const { patch, beginEdit } = useConfigForm(node);
  const errors = fieldErrors(webhookTriggerConfigSchema, node.data.config);

  const workflowId = useWorkflowEditorStore((state) => state.workflowId);
  const dirty = useWorkflowEditorStore((state) => state.dirty);

  const description = readString(node.data.config, 'description');
  const httpMethod = readEnum(node.data.config, 'httpMethod', WEBHOOK_HTTP_METHODS, 'POST');
  const validationMode = readEnum(
    node.data.config,
    'validationMode',
    VALIDATION_MODES,
    'none',
  );
  const fields = readFields(node.data.config);
  const secretCredentialId = readNullableString(node.data.config, 'secretCredentialId');

  return (
    <div className="space-y-5">
      {workflowId ? (
        <WebhookUrls workflowId={workflowId} nodeId={node.id} unsaved={dirty} />
      ) : (
        <p className="rounded-lg border border-dashed border-border p-3 text-[11px] text-muted-foreground">
          Save the workflow to get its webhook URLs.
        </p>
      )}

      <Field
        label="Method"
        error={errors.httpMethod}
        hint="Requests using any other method get 405."
      >
        <Select
          value={httpMethod}
          onValueChange={(value) => {
            beginEdit();
            patch({ httpMethod: value });
          }}
        >
          <SelectTrigger aria-label="HTTP method">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {WEBHOOK_HTTP_METHODS.map((method) => (
              <SelectItem key={method} value={method}>
                {method}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>

      <Field
        label="Description"
        htmlFor="webhook-description"
        error={errors.description}
        hint="Optional note about what this trigger receives."
      >
        <Textarea
          id="webhook-description"
          value={description}
          onFocus={beginEdit}
          onChange={(event) => patch({ description: event.target.value })}
          placeholder="Receives a captured lead from the marketing site"
          rows={2}
        />
      </Field>

      <div className="flex items-start justify-between gap-4 rounded-lg border border-border bg-surface-sunken p-3">
        <div className="space-y-0.5">
          <Label htmlFor="webhook-validate" className="normal-case tracking-normal text-foreground">
            Validate the payload
          </Label>
          <p className="text-[11px] leading-relaxed text-muted-foreground">
            Check required fields and types before a run starts, so a malformed call is
            rejected with a 400 instead of failing mid-workflow.
          </p>
        </div>
        <Switch
          id="webhook-validate"
          checked={validationMode === 'fields'}
          onCheckedChange={(checked) => {
            beginEdit();
            patch({ validationMode: checked ? 'fields' : 'none' });
          }}
        />
      </div>

      {validationMode === 'fields' && (
        <Field label="Expected fields" error={errors.fields}>
          <FieldsEditor
            fields={fields}
            onChange={(next) => patch({ fields: next })}
            onBeginEdit={beginEdit}
          />
        </Field>
      )}

      <CredentialPicker
        label="Shared secret (optional)"
        types={[CREDENTIAL_TYPES.HTTP_HEADER_AUTH]}
        value={secretCredentialId}
        onChange={(credentialId) => patch({ secretCredentialId: credentialId })}
        onBeginEdit={beginEdit}
        hint="Callers must send this header with this value, compared in constant time."
      />
    </div>
  );
}

/** Production and test URLs, plus the test-mode listening flow. */
function WebhookUrls({
  workflowId,
  nodeId,
  unsaved,
}: {
  workflowId: string;
  nodeId: string;
  unsaved: boolean;
}) {
  const test = useWebhookTest(workflowId, nodeId);

  const productionUrl = webhookUrl(API_URL, workflowId, nodeId, WEBHOOK_MODES.PRODUCTION);
  const testUrl = webhookUrl(API_URL, workflowId, nodeId, WEBHOOK_MODES.TEST);

  return (
    <div className="space-y-3 rounded-lg border border-border bg-surface-sunken p-3">
      <UrlRow label="Production URL" url={productionUrl} />
      <UrlRow label="Test URL" url={testUrl} />

      {unsaved && (
        <p className="text-[11px] leading-relaxed text-warning">
          Unsaved changes — the endpoint uses the last saved configuration.
        </p>
      )}

      {test.state === 'idle' && (
        <Button size="sm" variant="outline" className="w-full" onClick={test.arm}>
          <Radio /> Listen for test event
        </Button>
      )}

      {test.state === 'waiting' && (
        <div className="space-y-2 rounded-md border border-primary/40 bg-primary/5 p-2.5">
          <p className="flex items-center gap-2 text-xs font-medium">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
            Waiting for you to call the Test URL…
          </p>
          <p className="text-[11px] leading-relaxed text-muted-foreground">
            Send a {`request`} to the test URL above. Expires in {test.secondsLeft}s.
          </p>
          <Button size="sm" variant="ghost" className="w-full" onClick={test.cancel}>
            <X /> Stop listening
          </Button>
        </div>
      )}

      {test.state === 'captured' && test.capture && (
        <div className="space-y-2 rounded-md border border-success/40 bg-success/5 p-2.5">
          <p className="flex items-center gap-2 text-xs font-medium">
            <Check className="h-3.5 w-3.5 text-success" /> Test event received
            {test.capture.executionId && (
              <Badge variant="success" className="ml-auto">
                run started
              </Badge>
            )}
          </p>
          <JsonViewer value={test.capture.payload} emptyLabel="Empty payload" />
          <Button size="sm" variant="ghost" className="w-full" onClick={test.reset}>
            Listen again
          </Button>
        </div>
      )}

      {test.error && <p className="text-[11px] text-destructive">{test.error}</p>}
    </div>
  );
}

function UrlRow({ label, url }: { label: string; url: string }) {
  const [copied, setCopied] = useState(false);

  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1_500);
    } catch {
      // Clipboard can be denied; the text is selectable either way.
    }
  };

  return (
    <div className="space-y-1">
      <Label>{label}</Label>
      <div className="flex items-center gap-1.5">
        <code className="min-w-0 flex-1 truncate rounded-md border border-border bg-surface px-2 py-1.5 font-mono text-[10px]">
          {url}
        </code>
        <Button
          variant="outline"
          size="icon-sm"
          aria-label={`Copy ${label}`}
          onClick={() => void copy()}
          className="shrink-0"
        >
          {copied ? <Check className="text-success" /> : <Copy />}
        </Button>
      </div>
    </div>
  );
}

function FieldsEditor({
  fields,
  onChange,
  onBeginEdit,
}: {
  fields: WebhookField[];
  onChange: (fields: WebhookField[]) => void;
  onBeginEdit: () => void;
}) {
  const update = (index: number, patch: Partial<WebhookField>): void => {
    onChange(fields.map((field, i) => (i === index ? { ...field, ...patch } : field)));
  };

  return (
    <div className="space-y-2">
      {fields.length === 0 && (
        <p className="rounded-md border border-dashed border-border px-3 py-3 text-center text-[11px] text-muted-foreground">
          No fields yet. Add the ones the caller must send.
        </p>
      )}

      {fields.map((field, index) => (
        <div key={index} className="flex items-center gap-1.5">
          <Input
            value={field.name}
            onFocus={onBeginEdit}
            onChange={(event) => update(index, { name: event.target.value })}
            placeholder="email"
            aria-label={`Field ${index + 1} name`}
            className="h-8 flex-1 font-mono text-xs"
          />
          <Select
            value={field.type}
            onValueChange={(value) => {
              onBeginEdit();
              update(index, { type: value as WebhookField['type'] });
            }}
          >
            <SelectTrigger aria-label={`Field ${index + 1} type`} className="h-8 w-[100px] text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {WEBHOOK_FIELD_TYPES.map((type) => (
                <SelectItem key={type} value={type}>
                  {type}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <button
            type="button"
            onClick={() => {
              onBeginEdit();
              update(index, { required: !field.required });
            }}
            title={field.required ? 'Required' : 'Optional'}
            className={`h-8 shrink-0 rounded-md border px-2 text-[10px] font-medium uppercase transition-colors ${
              field.required
                ? 'border-primary/50 bg-primary/10 text-primary'
                : 'border-border text-muted-foreground'
            }`}
          >
            {field.required ? 'req' : 'opt'}
          </button>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={`Remove field ${index + 1}`}
            onClick={() => {
              onBeginEdit();
              onChange(fields.filter((_, i) => i !== index));
            }}
            className="shrink-0 text-muted-foreground hover:text-destructive"
          >
            <Trash2 />
          </Button>
        </div>
      ))}

      <Button
        variant="outline"
        size="sm"
        className="w-full"
        onClick={() => {
          onBeginEdit();
          onChange([...fields, { name: '', type: 'string', required: true }]);
        }}
      >
        <Plus /> Add field
      </Button>
    </div>
  );
}

/** Lenient read: a field list being edited is frequently incomplete. */
function readFields(config: unknown): WebhookField[] {
  const source =
    config !== null && typeof config === 'object' ? (config as Record<string, unknown>) : {};
  const value = source.fields;
  if (!Array.isArray(value)) return [];

  return value.map((entry) => {
    const row = entry !== null && typeof entry === 'object' ? (entry as Record<string, unknown>) : {};
    const type = WEBHOOK_FIELD_TYPES.includes(row.type as WebhookField['type'])
      ? (row.type as WebhookField['type'])
      : 'string';

    return {
      name: typeof row.name === 'string' ? row.name : '',
      type,
      required: typeof row.required === 'boolean' ? row.required : true,
    };
  });
}
