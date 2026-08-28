'use client';

import { CREDENTIAL_TYPES, googleSheetsAppendRowConfigSchema } from '@repo/shared';
import { Input } from '@/components/ui/input';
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
import { fieldErrors, readEnum, readNullableString, readRows, readString } from '../read-config';
import { useConfigForm } from './use-config-form';
import type { NodeConfigFormProps } from './registry';

const INPUT_OPTIONS = ['USER_ENTERED', 'RAW'] as const;

export function GoogleSheetsAppendForm({ node }: NodeConfigFormProps) {
  const { patch, beginEdit } = useConfigForm(node);
  const errors = fieldErrors(googleSheetsAppendRowConfigSchema, node.data.config);

  const spreadsheetId = readString(node.data.config, 'spreadsheetId');
  const sheetName = readString(node.data.config, 'sheetName') || 'Sheet1';
  const values = readRows(node.data.config, 'values');
  const credentialId = readNullableString(node.data.config, 'credentialId');
  const valueInputOption = readEnum(
    node.data.config,
    'valueInputOption',
    INPUT_OPTIONS,
    'USER_ENTERED',
  );

  return (
    <div className="space-y-5">
      <CredentialPicker
        label="Google account"
        types={[CREDENTIAL_TYPES.GOOGLE_OAUTH2]}
        value={credentialId}
        onChange={(next) => patch({ credentialId: next })}
        onBeginEdit={beginEdit}
        required
        hint="The spreadsheet must be shared with the connected account."
      />

      <Field
        label="Spreadsheet ID"
        htmlFor="sheets-id"
        error={errors.spreadsheetId}
        hint="The long id from the sheet's URL, between /d/ and /edit."
      >
        <Input
          id="sheets-id"
          value={spreadsheetId}
          onFocus={beginEdit}
          onChange={(event) => patch({ spreadsheetId: event.target.value })}
          placeholder="1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms"
          invalid={Boolean(errors.spreadsheetId)}
          className="font-mono text-xs"
        />
      </Field>

      <Field label="Sheet name" htmlFor="sheets-name" error={errors.sheetName}>
        <Input
          id="sheets-name"
          value={sheetName}
          onFocus={beginEdit}
          onChange={(event) => patch({ sheetName: event.target.value })}
          placeholder="Sheet1"
        />
      </Field>

      <Field
        label="Row values"
        error={errors.values}
        hint={
          <ExpressionHint>
            Order defines the columns; the label on the left is only for you.
          </ExpressionHint>
        }
      >
        <KeyValueEditor
          rows={values}
          onChange={(rows) => patch({ values: rows })}
          onFocusField={beginEdit}
          fieldLabelPrefix="Sheets · column"
          keyPlaceholder="Column A"
          valuePlaceholder={'{{ $node["Set Data"].json.email }}'}
          addLabel="Add column"
          emptyLabel="No columns yet. Add one per cell in the row."
        />
      </Field>

      <Field
        label="Value input option"
        error={errors.valueInputOption}
        hint="USER_ENTERED lets Sheets parse dates and formulas; RAW stores text verbatim."
      >
        <Select
          value={valueInputOption}
          onValueChange={(value) => {
            beginEdit();
            patch({ valueInputOption: value });
          }}
        >
          <SelectTrigger aria-label="Value input option">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="USER_ENTERED">USER_ENTERED</SelectItem>
            <SelectItem value="RAW">RAW</SelectItem>
          </SelectContent>
        </Select>
      </Field>
    </div>
  );
}
