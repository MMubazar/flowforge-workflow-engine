'use client';

import type { KeyValueRow } from '@repo/shared';
import { Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ExpressionInput } from './expression-input';

interface KeyValueEditorProps {
  rows: KeyValueRow[];
  onChange: (rows: KeyValueRow[]) => void;
  onFocusField?: () => void;
  /** Names the field in the data panel, e.g. "Set Data · field · email". */
  fieldLabelPrefix?: string;
  keyPlaceholder?: string;
  valuePlaceholder?: string;
  addLabel?: string;
  emptyLabel?: string;
}

/** Dynamic key/value rows used by Set Data (fields) and HTTP Request (headers). */
export function KeyValueEditor({
  rows,
  onChange,
  onFocusField,
  fieldLabelPrefix = 'Value',
  keyPlaceholder = 'key',
  valuePlaceholder = 'value',
  addLabel = 'Add row',
  emptyLabel = 'No rows yet.',
}: KeyValueEditorProps) {
  const update = (index: number, patch: Partial<KeyValueRow>) => {
    onChange(rows.map((row, rowIndex) => (rowIndex === index ? { ...row, ...patch } : row)));
  };

  const duplicateKeys = new Set(
    rows
      .map((row) => row.key.trim())
      .filter((key, index, all) => key.length > 0 && all.indexOf(key) !== index),
  );

  return (
    <div className="space-y-2">
      {rows.length === 0 && (
        <p className="rounded-md border border-dashed border-border px-3 py-3 text-center text-[11px] text-muted-foreground">
          {emptyLabel}
        </p>
      )}

      {rows.map((row, index) => {
        const isDuplicate = row.key.trim().length > 0 && duplicateKeys.has(row.key.trim());
        return (
          <div key={index} className="flex items-start gap-1.5">
            <Input
              value={row.key}
              onChange={(event) => update(index, { key: event.target.value })}
              onFocus={onFocusField}
              placeholder={keyPlaceholder}
              invalid={isDuplicate}
              aria-label={`Row ${index + 1} key`}
              className="h-8 w-[38%] font-mono text-xs"
            />
            <ExpressionInput
              fieldLabel={`${fieldLabelPrefix} · ${row.key || `row ${index + 1}`}`}
              value={row.value}
              onValueChange={(value) => update(index, { value })}
              onBeginEdit={onFocusField}
              placeholder={valuePlaceholder}
              aria-label={`Row ${index + 1} value`}
              className="h-8 flex-1 font-mono text-xs"
            />
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={`Remove row ${index + 1}`}
              onClick={() => onChange(rows.filter((_, rowIndex) => rowIndex !== index))}
              className="shrink-0 text-muted-foreground hover:text-destructive"
            >
              <Trash2 />
            </Button>
          </div>
        );
      })}

      {duplicateKeys.size > 0 && (
        <p className="text-[11px] text-destructive">
          Duplicate keys: {[...duplicateKeys].join(', ')}
        </p>
      )}

      <Button
        variant="outline"
        size="sm"
        onClick={() => {
          onFocusField?.();
          onChange([...rows, { key: '', value: '' }]);
        }}
        className="w-full"
      >
        <Plus /> {addLabel}
      </Button>
    </div>
  );
}
