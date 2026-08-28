'use client';

import { CREDENTIAL_TYPE_LABELS, type CredentialType } from '@repo/shared';
import { ExternalLink, KeyRound, Loader2, ShieldAlert } from 'lucide-react';
import Link from 'next/link';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useCredentialStatusQuery, useCredentialsQuery } from '@/hooks/use-credentials-queries';
import { Field } from './field';

const NONE_VALUE = '__none__';

interface CredentialPickerProps {
  label?: string;
  /** Credential types this node can actually use. */
  types: CredentialType[];
  value: string | null;
  onChange: (credentialId: string | null) => void;
  onBeginEdit?: () => void;
  required?: boolean;
  hint?: string;
}

/**
 * Selects a stored credential by id.
 *
 * The picker only ever handles ids and display labels — it has no way to read a secret,
 * because the API has no endpoint that returns one. Filtering by the node's accepted
 * types means a Google credential cannot be offered for header auth, which the server
 * also enforces at execution time.
 */
export function CredentialPicker({
  label = 'Credential',
  types,
  value,
  onChange,
  onBeginEdit,
  required = false,
  hint,
}: CredentialPickerProps) {
  // One request per accepted type keeps the cache keys simple; nodes accept one type.
  const primaryType = types[0];
  const { data, isPending, isError, error } = useCredentialsQuery(primaryType);
  const status = useCredentialStatusQuery();

  const credentials = (data ?? []).filter((credential) =>
    types.includes(credential.type as CredentialType),
  );

  const selectedMissing = value !== null && !credentials.some((c) => c.id === value);

  if (status.data && !status.data.encryptionConfigured) {
    return (
      <div className="flex gap-2.5 rounded-lg border border-warning/40 bg-warning/10 p-3">
        <ShieldAlert className="mt-px h-4 w-4 shrink-0 text-warning" />
        <p className="text-[11px] leading-relaxed text-muted-foreground">
          Credentials are disabled: the server has no{' '}
          <code className="font-mono">CREDENTIALS_ENCRYPTION_KEY</code>. Set one and
          restart the API to connect accounts.
        </p>
      </div>
    );
  }

  return (
    <Field
      label={label}
      error={
        required && value === null
          ? 'This node needs a credential to run'
          : selectedMissing
            ? 'The selected credential no longer exists'
            : isError
              ? error.message
              : undefined
      }
      hint={
        hint ??
        `Stored encrypted on the server. Only the reference is saved in this workflow.`
      }
    >
      <div className="space-y-2">
        <Select
          value={value ?? NONE_VALUE}
          onValueChange={(next) => {
            onBeginEdit?.();
            onChange(next === NONE_VALUE ? null : next);
          }}
        >
          <SelectTrigger aria-label={label}>
            {isPending ? (
              <span className="flex items-center gap-2 text-muted-foreground">
                <Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading…
              </span>
            ) : (
              <SelectValue />
            )}
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={NONE_VALUE}>No credential</SelectItem>
            {credentials.map((credential) => (
              <SelectItem key={credential.id} value={credential.id}>
                {credential.name}
                {credential.accountLabel ? ` — ${credential.accountLabel}` : ''}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        {credentials.length === 0 && !isPending && (
          <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
            <KeyRound className="h-3 w-3" />
            No {types.map((type) => CREDENTIAL_TYPE_LABELS[type]).join(' or ')} yet.
            <Link
              href="/credentials"
              className="inline-flex items-center gap-0.5 text-primary underline-offset-2 hover:underline"
            >
              Add one <ExternalLink className="h-3 w-3" />
            </Link>
          </p>
        )}
      </div>
    </Field>
  );
}
