'use client';

import { Check, Copy } from 'lucide-react';
import { useState } from 'react';
import { cn } from '@/lib/utils';

interface JsonViewerProps {
  value: unknown;
  emptyLabel?: string;
  className?: string;
}

/**
 * Pretty-printed, syntax-highlighted JSON. Deliberately a formatter rather than an
 * interactive tree: the values shown here are execution results, and a plain,
 * copyable block is what people actually want when debugging a run.
 */
export function JsonViewer({ value, emptyLabel = 'No data', className }: JsonViewerProps) {
  const [copied, setCopied] = useState(false);

  if (value === null || value === undefined) {
    return (
      <p className="rounded-md border border-dashed border-border px-3 py-4 text-center text-xs text-muted-foreground">
        {emptyLabel}
      </p>
    );
  }

  const text = stringify(value);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1_500);
    } catch {
      // Clipboard access can be denied; the text is selectable either way.
    }
  };

  return (
    <div className={cn('group relative', className)}>
      <button
        type="button"
        onClick={() => void handleCopy()}
        aria-label="Copy JSON"
        className="absolute right-2 top-2 z-10 rounded-md border border-border bg-surface-raised p-1.5 text-muted-foreground opacity-0 transition-opacity hover:text-foreground focus-visible:opacity-100 group-hover:opacity-100"
      >
        {copied ? <Check className="h-3.5 w-3.5 text-success" /> : <Copy className="h-3.5 w-3.5" />}
      </button>
      <pre className="max-h-[320px] overflow-auto rounded-md border border-border bg-surface-sunken p-3 font-mono text-[11px] leading-relaxed">
        <code>{highlight(text)}</code>
      </pre>
    </div>
  );
}

function stringify(value: unknown): string {
  try {
    return JSON.stringify(value, null, 2) ?? String(value);
  } catch {
    return String(value);
  }
}

/**
 * Minimal tokenizer for JSON colouring — no dependency, and safe because it only
 * ever renders React text nodes (never HTML).
 */
function highlight(text: string): React.ReactNode[] {
  const tokenPattern =
    /("(?:\\.|[^"\\])*"\s*:)|("(?:\\.|[^"\\])*")|(\b-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?\b)|(\btrue\b|\bfalse\b)|(\bnull\b)/g;

  const parts: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let key = 0;

  while ((match = tokenPattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }

    const [token, propertyKey, string, number, boolean, nullish] = match;
    const className = propertyKey
      ? 'text-primary'
      : string
        ? 'text-success'
        : number
          ? 'text-warning'
          : boolean || nullish
            ? 'text-muted-foreground'
            : undefined;

    parts.push(
      <span key={`t-${key}`} className={className}>
        {token}
      </span>,
    );
    key += 1;
    lastIndex = match.index + token.length;
  }

  if (lastIndex < text.length) parts.push(text.slice(lastIndex));
  return parts;
}
