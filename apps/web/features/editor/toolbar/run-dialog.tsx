'use client';

import { EXPRESSION_SYNTAX_HINT, parseRuntimeInputJson } from '@repo/shared';
import { Play } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { Field } from '../config/field';

interface RunDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onRun: (input: Record<string, unknown>) => void;
  isRunning: boolean;
}

const DEFAULT_INPUT = `{
  "name": "John",
  "email": "john@example.com"
}`;

/**
 * Runtime input for the trigger node (§22). Validated client-side with the same
 * helper the API uses, so an obvious typo never becomes a round trip.
 */
export function RunDialog({ open, onOpenChange, onRun, isRunning }: RunDialogProps) {
  const [raw, setRaw] = useState(DEFAULT_INPUT);
  const [error, setError] = useState<string | null>(null);

  const handleRun = () => {
    const parsed = parseRuntimeInputJson(raw);
    if (!parsed.ok) {
      setError(parsed.error);
      return;
    }
    setError(null);
    onRun(parsed.value);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Run workflow</DialogTitle>
          <DialogDescription>
            This JSON is handed to the trigger node as runtime input. {EXPRESSION_SYNTAX_HINT}
          </DialogDescription>
        </DialogHeader>

        <Field
          label="Runtime input (JSON object)"
          htmlFor="runtime-input"
          error={error ?? undefined}
          hint="Leave empty to run with no input."
        >
          <Textarea
            id="runtime-input"
            value={raw}
            onChange={(event) => {
              setRaw(event.target.value);
              setError(null);
            }}
            rows={9}
            spellCheck={false}
            className="font-mono text-xs"
          />
        </Field>

        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={handleRun} disabled={isRunning}>
            <Play /> {isRunning ? 'Running…' : 'Run workflow'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
