'use client';

import { AlertCircle } from 'lucide-react';
import type { ReactNode } from 'react';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';

interface FieldProps {
  label: string;
  htmlFor?: string;
  hint?: ReactNode;
  error?: string;
  children: ReactNode;
  className?: string;
}

export function Field({ label, htmlFor, hint, error, children, className }: FieldProps) {
  return (
    <div className={cn('space-y-1.5', className)}>
      <Label htmlFor={htmlFor}>{label}</Label>
      {children}
      {error ? (
        <p className="flex items-start gap-1.5 text-[11px] text-destructive">
          <AlertCircle className="mt-px h-3 w-3 shrink-0" />
          <span>{error}</span>
        </p>
      ) : (
        hint && <p className="text-[11px] leading-relaxed text-muted-foreground">{hint}</p>
      )}
    </div>
  );
}

/** Shown under any field that accepts `{{ ... }}` expressions. */
export function ExpressionHint({ children }: { children?: ReactNode }) {
  return (
    <span>
      {children}
      {children ? ' ' : ''}Supports expressions:{' '}
      <code className="rounded bg-secondary px-1 py-0.5 font-mono text-[10px]">
        {'{{ $node["Webhook Trigger"].json.email }}'}
      </code>
    </span>
  );
}
