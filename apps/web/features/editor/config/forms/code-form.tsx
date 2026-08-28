'use client';

import { codeConfigSchema } from '@repo/shared';
import { ShieldCheck } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Field } from '../field';
import { fieldErrors, readNumber, readString } from '../read-config';
import { useConfigForm } from './use-config-form';
import type { NodeConfigFormProps } from './registry';

export function CodeForm({ node }: NodeConfigFormProps) {
  const { patch, beginEdit } = useConfigForm(node);
  const errors = fieldErrors(codeConfigSchema, node.data.config);

  const code = readString(node.data.config, 'code');
  const memoryLimitMb = readNumber(node.data.config, 'memoryLimitMb', 64);

  return (
    <div className="space-y-5">
      <Field
        label="JavaScript"
        htmlFor="code-body"
        error={errors.code}
        hint={
          <span>
            Receives <code className="rounded bg-secondary px-1 font-mono text-[10px]">input</code>{' '}
            (the upstream JSON) and must <code className="font-mono">return</code> an object.
            Expressions are not used here — the data arrives as <code className="font-mono">input</code>.
          </span>
        }
      >
        <Textarea
          id="code-body"
          value={code}
          onFocus={beginEdit}
          onChange={(value) => patch({ code: value })}
          invalid={Boolean(errors.code)}
        />
      </Field>

      <Field
        label="Memory limit (MB)"
        htmlFor="code-memory"
        error={errors.memoryLimitMb}
        hint="Capped by the server's own ceiling."
      >
        <Input
          id="code-memory"
          type="number"
          min={8}
          max={256}
          step={8}
          value={memoryLimitMb}
          onFocus={beginEdit}
          onChange={(event) => patch({ memoryLimitMb: Number(event.target.value) })}
          invalid={Boolean(errors.memoryLimitMb)}
        />
      </Field>

      <div className="flex gap-2.5 rounded-lg border border-border bg-surface-sunken p-3">
        <ShieldCheck className="mt-px h-4 w-4 shrink-0 text-success" />
        <p className="text-[11px] leading-relaxed text-muted-foreground">
          Runs in an isolated V8 sandbox in the worker process, with a memory cap and the
          node's timeout. There is no <code className="font-mono">require</code>, no network
          access and no timers — so the code is synchronous by design.
        </p>
      </div>
    </div>
  );
}

/**
 * A dedicated code area rather than the shared Textarea: it needs tab handling and a
 * larger monospace surface, and it must not spell-check or auto-capitalise.
 */
function Textarea({
  id,
  value,
  onChange,
  onFocus,
  invalid,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  onFocus: () => void;
  invalid: boolean;
}) {
  return (
    <textarea
      id={id}
      value={value}
      onFocus={onFocus}
      onChange={(event) => onChange(event.target.value)}
      onKeyDown={(event) => {
        if (event.key !== 'Tab') return;
        // Tab should indent, not move focus out of the editor.
        event.preventDefault();
        const target = event.currentTarget;
        const { selectionStart, selectionEnd } = target;
        const next = `${value.slice(0, selectionStart)}  ${value.slice(selectionEnd)}`;
        onChange(next);
        requestAnimationFrame(() => {
          target.selectionStart = selectionStart + 2;
          target.selectionEnd = selectionStart + 2;
        });
      }}
      spellCheck={false}
      autoCapitalize="off"
      autoCorrect="off"
      rows={14}
      aria-invalid={invalid || undefined}
      className={`w-full rounded-md border bg-surface-sunken p-3 font-mono text-[11px] leading-relaxed shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
        invalid ? 'border-destructive' : 'border-input'
      }`}
    />
  );
}
