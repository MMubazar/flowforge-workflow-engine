'use client';

import { CREDENTIAL_TYPES, gmailSendMessageConfigSchema } from '@repo/shared';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { ExpressionInput, ExpressionTextarea } from '../expression-input';
import { CredentialPicker } from '../credential-picker';
import { ExpressionHint, Field } from '../field';
import { fieldErrors, readEnum, readNullableString, readString } from '../read-config';
import { useConfigForm } from './use-config-form';
import type { NodeConfigFormProps } from './registry';

const BODY_TYPES = ['text', 'html'] as const;

export function GmailSendForm({ node }: NodeConfigFormProps) {
  const { patch, beginEdit } = useConfigForm(node);
  const errors = fieldErrors(gmailSendMessageConfigSchema, node.data.config);

  const to = readString(node.data.config, 'to');
  const cc = readString(node.data.config, 'cc');
  const bcc = readString(node.data.config, 'bcc');
  const subject = readString(node.data.config, 'subject');
  const body = readString(node.data.config, 'body');
  const bodyType = readEnum(node.data.config, 'bodyType', BODY_TYPES, 'text');
  const threadId = readString(node.data.config, 'threadId');
  const replyToMessageId = readString(node.data.config, 'replyToMessageId');
  const credentialId = readNullableString(node.data.config, 'credentialId');

  return (
    <div className="space-y-5">
      <CredentialPicker
        label="Google account"
        types={[CREDENTIAL_TYPES.GOOGLE_OAUTH2]}
        value={credentialId}
        onChange={(next) => patch({ credentialId: next })}
        onBeginEdit={beginEdit}
        required
        hint="Sends as the connected account. The access token is refreshed automatically."
      />

      <Field
        label="To"
        htmlFor="gmail-to"
        error={errors.to}
        hint={<ExpressionHint>Comma-separate multiple recipients.</ExpressionHint>}
      >
        <ExpressionInput
          id="gmail-to"
          fieldLabel="Gmail · To"
          value={to}
          onValueChange={(value) => patch({ to: value })}
          onBeginEdit={beginEdit}
          placeholder={'{{ $node["Set Data"].json.email }}'}
          invalid={Boolean(errors.to)}
          className="font-mono text-xs"
        />
      </Field>

      <div className="grid grid-cols-2 gap-2">
        <Field label="Cc" htmlFor="gmail-cc" error={errors.cc}>
          <Input
            id="gmail-cc"
            value={cc}
            onFocus={beginEdit}
            onChange={(event) => patch({ cc: event.target.value })}
            className="font-mono text-xs"
          />
        </Field>
        <Field label="Bcc" htmlFor="gmail-bcc" error={errors.bcc}>
          <Input
            id="gmail-bcc"
            value={bcc}
            onFocus={beginEdit}
            onChange={(event) => patch({ bcc: event.target.value })}
            className="font-mono text-xs"
          />
        </Field>
      </div>

      <Field label="Subject" htmlFor="gmail-subject" error={errors.subject}>
        <ExpressionInput
          id="gmail-subject"
          fieldLabel="Gmail · Subject"
          value={subject}
          onValueChange={(value) => patch({ subject: value })}
          onBeginEdit={beginEdit}
          placeholder="Following up"
        />
      </Field>

      <Field label="Body format" error={errors.bodyType}>
        <Select
          value={bodyType}
          onValueChange={(value) => {
            beginEdit();
            patch({ bodyType: value });
          }}
        >
          <SelectTrigger aria-label="Body format">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="text">Plain text</SelectItem>
            <SelectItem value="html">HTML</SelectItem>
          </SelectContent>
        </Select>
      </Field>

      <Field
        label="Body"
        htmlFor="gmail-body"
        error={errors.body}
        hint={<ExpressionHint>Typically the AI Model node's output.</ExpressionHint>}
      >
        <ExpressionTextarea
          id="gmail-body"
          fieldLabel="Gmail · Body"
          value={body}
          onValueChange={(value) => patch({ body: value })}
          onBeginEdit={beginEdit}
          placeholder={'{{ $node["AI Model"].json.text }}'}
          rows={8}
          className="font-mono text-xs"
        />
      </Field>

      <div className="grid grid-cols-2 gap-2">
        <Field
          label="Thread ID"
          htmlFor="gmail-thread"
          error={errors.threadId}
          hint="Set both fields to reply in a thread."
        >
          <Input
            id="gmail-thread"
            value={threadId}
            onFocus={beginEdit}
            onChange={(event) => patch({ threadId: event.target.value })}
            className="font-mono text-xs"
          />
        </Field>
        <Field
          label="In-Reply-To"
          htmlFor="gmail-reply-to"
          error={errors.replyToMessageId}
          hint="Message-ID being replied to."
        >
          <Input
            id="gmail-reply-to"
            value={replyToMessageId}
            onFocus={beginEdit}
            onChange={(event) => patch({ replyToMessageId: event.target.value })}
            className="font-mono text-xs"
          />
        </Field>
      </div>
    </div>
  );
}
