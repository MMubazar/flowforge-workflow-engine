'use client';

import { setDataConfigSchema } from '@repo/shared';
import { Switch } from '@/components/ui/switch';
import { Label } from '@/components/ui/label';
import { ExpressionHint, Field } from '../field';
import { KeyValueEditor } from '../key-value-editor';
import { fieldErrors, readBoolean, readRows } from '../read-config';
import { useConfigForm } from './use-config-form';
import type { NodeConfigFormProps } from './registry';

export function SetDataForm({ node }: NodeConfigFormProps) {
  const { patch, beginEdit } = useConfigForm(node);
  const errors = fieldErrors(setDataConfigSchema, node.data.config);

  const fields = readRows(node.data.config, 'fields');
  const keepInputData = readBoolean(node.data.config, 'keepInputData');

  return (
    <div className="space-y-5">
      <Field
        label="Fields"
        error={errors.fields}
        hint={<ExpressionHint>Each value is resolved at runtime.</ExpressionHint>}
      >
        <KeyValueEditor
          rows={fields}
          onChange={(rows) => patch({ fields: rows })}
          onFocusField={beginEdit}
          fieldLabelPrefix="Set Data · field"
          keyPlaceholder="email"
          valuePlaceholder='{{ $node["Webhook Trigger"].json.email }}'
          addLabel="Add field"
          emptyLabel="No fields yet. Add one to build the output object."
        />
      </Field>

      <div className="flex items-start justify-between gap-4 rounded-lg border border-border bg-surface-sunken p-3">
        <div className="space-y-0.5">
          <Label htmlFor="keep-input-data" className="normal-case tracking-normal text-foreground">
            Keep incoming data
          </Label>
          <p className="text-[11px] leading-relaxed text-muted-foreground">
            Merge the upstream JSON into the output before applying the fields above.
          </p>
        </div>
        <Switch
          id="keep-input-data"
          checked={keepInputData}
          onCheckedChange={(checked) => {
            beginEdit();
            patch({ keepInputData: checked });
          }}
        />
      </div>
    </div>
  );
}
