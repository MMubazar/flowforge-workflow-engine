'use client';

import { AI_EFFORT_LEVELS, AI_MODELS, aiModelConfigSchema } from '@repo/shared';
import { Info } from 'lucide-react';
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
import { ExpressionTextarea } from '../expression-input';
import { ExpressionHint, Field } from '../field';
import { fieldErrors, readBoolean, readEnum, readNumber, readString } from '../read-config';
import { useConfigForm } from './use-config-form';
import type { NodeConfigFormProps } from './registry';

const MODEL_LABELS: Record<string, string> = {
  'claude-opus-5': 'Claude Opus 5 — most capable',
  'claude-sonnet-5': 'Claude Sonnet 5 — faster, cheaper',
};

export function AiModelForm({ node }: NodeConfigFormProps) {
  const { patch, beginEdit } = useConfigForm(node);
  const errors = fieldErrors(aiModelConfigSchema, node.data.config);

  const model = readEnum(node.data.config, 'model', AI_MODELS, 'claude-opus-5');
  const system = readString(node.data.config, 'system');
  const prompt = readString(node.data.config, 'prompt');
  const maxTokens = readNumber(node.data.config, 'maxTokens', 4_096);
  const effort = readEnum(node.data.config, 'effort', AI_EFFORT_LEVELS, 'medium');
  const thinking = readBoolean(node.data.config, 'thinking', true);
  const parseJson = readBoolean(node.data.config, 'parseJsonResponse', false);

  return (
    <div className="space-y-5">
      <Field label="Model" error={errors.model}>
        <Select
          value={model}
          onValueChange={(value) => {
            beginEdit();
            patch({ model: value });
          }}
        >
          <SelectTrigger aria-label="Model">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {AI_MODELS.map((option) => (
              <SelectItem key={option} value={option}>
                {MODEL_LABELS[option] ?? option}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>

      <Field
        label="System prompt"
        htmlFor="ai-system"
        error={errors.system}
        hint={<ExpressionHint>Sets the model's role and rules.</ExpressionHint>}
      >
        <ExpressionTextarea
          id="ai-system"
          fieldLabel="AI Model · System prompt"
          value={system}
          onValueChange={(value) => patch({ system: value })}
          onBeginEdit={beginEdit}
          placeholder="You write concise, friendly sales emails."
          rows={3}
        />
      </Field>

      <Field
        label="Prompt"
        htmlFor="ai-prompt"
        error={errors.prompt}
        hint={<ExpressionHint>This is where upstream data goes.</ExpressionHint>}
      >
        <ExpressionTextarea
          id="ai-prompt"
          fieldLabel="AI Model · Prompt"
          value={prompt}
          onValueChange={(value) => patch({ prompt: value })}
          onBeginEdit={beginEdit}
          placeholder={'Write a follow-up email to {{ $node["Set Data"].json.name }}.'}
          rows={7}
          invalid={Boolean(errors.prompt)}
        />
      </Field>

      <div className="grid grid-cols-2 gap-2">
        <Field label="Effort" error={errors.effort} hint="Higher = more reasoning, slower.">
          <Select
            value={effort}
            onValueChange={(value) => {
              beginEdit();
              patch({ effort: value });
            }}
          >
            <SelectTrigger aria-label="Effort">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {AI_EFFORT_LEVELS.map((option) => (
                <SelectItem key={option} value={option}>
                  {option}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>

        <Field label="Max tokens" htmlFor="ai-max-tokens" error={errors.maxTokens}>
          <Input
            id="ai-max-tokens"
            type="number"
            min={1}
            max={64_000}
            step={256}
            value={maxTokens}
            onFocus={beginEdit}
            onChange={(event) => patch({ maxTokens: Number(event.target.value) })}
            invalid={Boolean(errors.maxTokens)}
          />
        </Field>
      </div>

      <ToggleRow
        id="ai-thinking"
        label="Extended thinking"
        description="Let the model reason before answering. Turn off for simple, latency-sensitive prompts."
        checked={thinking}
        onChange={(checked) => {
          beginEdit();
          patch({ thinking: checked });
        }}
      />

      <ToggleRow
        id="ai-parse-json"
        label="Parse JSON response"
        description="Parse the reply as JSON and expose it as json.data. Ask for JSON in the prompt."
        checked={parseJson}
        onChange={(checked) => {
          beginEdit();
          patch({ parseJsonResponse: checked });
        }}
      />

      <div className="flex gap-2.5 rounded-lg border border-border bg-surface-sunken p-3">
        <Info className="mt-px h-4 w-4 shrink-0 text-primary" />
        <p className="text-[11px] leading-relaxed text-muted-foreground">
          Output: <code className="font-mono">json.text</code>,{' '}
          <code className="font-mono">json.model</code>,{' '}
          <code className="font-mono">json.usage</code>. The API key is configured on the
          server and never stored in this workflow.
        </p>
      </div>
    </div>
  );
}

function ToggleRow({
  id,
  label,
  description,
  checked,
  onChange,
}: {
  id: string;
  label: string;
  description: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <div className="flex items-start justify-between gap-4 rounded-lg border border-border bg-surface-sunken p-3">
      <div className="space-y-0.5">
        <Label htmlFor={id} className="normal-case tracking-normal text-foreground">
          {label}
        </Label>
        <p className="text-[11px] leading-relaxed text-muted-foreground">{description}</p>
      </div>
      <Switch id={id} checked={checked} onCheckedChange={onChange} />
    </div>
  );
}
