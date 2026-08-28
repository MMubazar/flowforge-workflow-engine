'use client';

import { logOutputConfigSchema } from '@repo/shared';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { ExpressionHint, Field } from '../field';
import { fieldErrors, readEnum, readString } from '../read-config';
import { useConfigForm } from './use-config-form';
import type { NodeConfigFormProps } from './registry';

const LEVELS = ['debug', 'info', 'warn'] as const;

export function LogOutputForm({ node }: NodeConfigFormProps) {
  const { patch, beginEdit } = useConfigForm(node);
  const errors = fieldErrors(logOutputConfigSchema, node.data.config);

  const level = readEnum(node.data.config, 'level', LEVELS, 'info');
  const message = readString(node.data.config, 'message');

  return (
    <div className="space-y-5">
      <Field label="Log level" error={errors.level} hint="Severity used for the server-side log line.">
        <Select
          value={level}
          onValueChange={(value) => {
            beginEdit();
            patch({ level: value });
          }}
        >
          <SelectTrigger aria-label="Log level">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {LEVELS.map((option) => (
              <SelectItem key={option} value={option}>
                {option}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>

      <Field
        label="Message"
        htmlFor="log-message"
        error={errors.message}
        hint={<ExpressionHint>Optional label for this log line.</ExpressionHint>}
      >
        <Input
          id="log-message"
          value={message}
          onFocus={beginEdit}
          onChange={(event) => patch({ message: event.target.value })}
          placeholder="Lead captured"
        />
      </Field>

      <p className="rounded-lg border border-border bg-surface-sunken p-3 text-[11px] leading-relaxed text-muted-foreground">
        The data that reaches this node is shown in the{' '}
        <span className="font-medium text-foreground">Result</span> tab after a run. Sensitive
        keys (tokens, passwords, authorization headers) are redacted before anything is logged
        or stored.
      </p>
    </div>
  );
}
