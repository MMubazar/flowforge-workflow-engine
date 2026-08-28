'use client';

import { CREDENTIAL_TYPES, HTTP_METHODS, httpRequestConfigSchema } from '@repo/shared';
import { Input } from '@/components/ui/input';
import { ExpressionInput, ExpressionTextarea } from '../expression-input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { CredentialPicker } from '../credential-picker';
import { ExpressionHint, Field } from '../field';
import { KeyValueEditor } from '../key-value-editor';
import {
  fieldErrors,
  readEnum,
  readNullableString,
  readNumber,
  readRows,
  readString,
} from '../read-config';
import { useConfigForm } from './use-config-form';
import type { NodeConfigFormProps } from './registry';

const CONTENT_TYPES = ['json', 'text', 'none'] as const;
const BODYLESS_METHODS = new Set(['GET', 'DELETE']);

export function HttpRequestForm({ node }: NodeConfigFormProps) {
  const { patch, beginEdit } = useConfigForm(node);
  const errors = fieldErrors(httpRequestConfigSchema, node.data.config);

  const method = readEnum(node.data.config, 'method', HTTP_METHODS, 'GET');
  const url = readString(node.data.config, 'url');
  const headers = readRows(node.data.config, 'headers');
  const body = readString(node.data.config, 'body');
  const contentType = readEnum(node.data.config, 'contentType', CONTENT_TYPES, 'json');
  const timeoutMs = readNumber(node.data.config, 'timeoutMs', 15_000);
  const credentialId = readNullableString(node.data.config, 'credentialId');

  const showBody = !BODYLESS_METHODS.has(method) && contentType !== 'none';

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-[110px_1fr] gap-2">
        <Field label="Method" error={errors.method}>
          <Select
            value={method}
            onValueChange={(value) => {
              beginEdit();
              patch({ method: value });
            }}
          >
            <SelectTrigger aria-label="HTTP method">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {HTTP_METHODS.map((option) => (
                <SelectItem key={option} value={option}>
                  {option}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>

        <Field label="URL" htmlFor="http-url" error={errors.url}>
          <ExpressionInput
            id="http-url"
            fieldLabel="HTTP Request · URL"
            value={url}
            onValueChange={(value) => patch({ url: value })}
            onBeginEdit={beginEdit}
            placeholder="https://api.example.com/users"
            invalid={Boolean(errors.url)}
            className="font-mono text-xs"
          />
        </Field>
      </div>

      <p className="text-[11px] leading-relaxed text-muted-foreground">
        <ExpressionHint />
      </p>

      <CredentialPicker
        types={[CREDENTIAL_TYPES.HTTP_HEADER_AUTH]}
        value={credentialId}
        onChange={(next) => patch({ credentialId: next })}
        onBeginEdit={beginEdit}
        hint="Adds a header to every request. It overrides a header of the same name below."
      />

      <Field label="Headers" error={errors.headers}>
        <KeyValueEditor
          rows={headers}
          onChange={(rows) => patch({ headers: rows })}
          onFocusField={beginEdit}
          fieldLabelPrefix="HTTP Request · header"
          keyPlaceholder="x-custom-header"
          valuePlaceholder="value"
          addLabel="Add header"
          emptyLabel="No headers."
        />
      </Field>

      <Field
        label="Body type"
        error={errors.contentType}
        hint="JSON bodies are validated after expressions are resolved."
      >
        <Select
          value={contentType}
          onValueChange={(value) => {
            beginEdit();
            patch({ contentType: value });
          }}
        >
          <SelectTrigger aria-label="Body type">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="json">JSON</SelectItem>
            <SelectItem value="text">Text</SelectItem>
            <SelectItem value="none">No body</SelectItem>
          </SelectContent>
        </Select>
      </Field>

      {showBody && (
        <Field
          label="Body"
          htmlFor="http-body"
          error={errors.body}
          hint={
            <ExpressionHint>
              {contentType === 'json'
                ? 'Must resolve to valid JSON.'
                : 'Sent as plain text.'}
            </ExpressionHint>
          }
        >
          <ExpressionTextarea
            id="http-body"
            fieldLabel="HTTP Request · Body"
            value={body}
            onValueChange={(value) => patch({ body: value })}
            onBeginEdit={beginEdit}
            placeholder={'{\n  "email": "{{ $node[\\"Webhook Trigger\\"].json.email }}"\n}'}
            rows={7}
            className="font-mono text-xs"
          />
        </Field>
      )}

      <Field
        label="Timeout (ms)"
        htmlFor="http-timeout"
        error={errors.timeoutMs}
        hint="Between 100 and 60000."
      >
        <Input
          id="http-timeout"
          type="number"
          min={100}
          max={60_000}
          step={100}
          value={timeoutMs}
          onFocus={beginEdit}
          onChange={(event) => patch({ timeoutMs: Number(event.target.value) })}
          invalid={Boolean(errors.timeoutMs)}
        />
      </Field>

      <p className="rounded-lg border border-border bg-surface-sunken p-3 text-[11px] leading-relaxed text-muted-foreground">
        Requests to loopback, private and cloud-metadata addresses are blocked by the
        server-side SSRF guard, including via redirects. Use a credential rather than
        typing a token into a header — a credential is encrypted at rest and never
        stored in this workflow.
      </p>
    </div>
  );
}
