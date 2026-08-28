'use client';

import {
  CREDENTIAL_TYPES,
  CREDENTIAL_TYPE_DESCRIPTIONS,
  CREDENTIAL_TYPE_LABELS,
  type CredentialSummaryDto,
} from '@repo/shared';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  KeyRound,
  Loader2,
  Lock,
  Plus,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Field } from '@/features/editor/config/field';
import {
  useCreateCredentialMutation,
  useCredentialStatusQuery,
  useCredentialsQuery,
  useDeleteCredentialMutation,
  useStartGoogleOAuthMutation,
} from '@/hooks/use-credentials-queries';
import { formatRelativeTime } from '@/lib/utils';

export default function CredentialsPage() {
  return (
    <Suspense fallback={<div className="p-12 text-sm text-muted-foreground">Loading…</div>}>
      <CredentialsView />
    </Suspense>
  );
}

/**
 * Credential management.
 *
 * The page never displays a secret because it never receives one — every response is
 * metadata plus a non-secret label. Editing a secret means replacing it, which is the
 * only honest option when the value is write-only.
 */
function CredentialsView() {
  const searchParams = useSearchParams();
  const googleResult = searchParams.get('google');

  const { data, isPending, isError, error, refetch } = useCredentialsQuery();
  const status = useCredentialStatusQuery();
  const deleteMutation = useDeleteCredentialMutation();

  const [headerDialogOpen, setHeaderDialogOpen] = useState(false);
  const [googleName, setGoogleName] = useState('');
  const googleMutation = useStartGoogleOAuthMutation();

  const encryptionReady = status.data?.encryptionConfigured ?? false;
  const googleReady = status.data?.googleConfigured ?? false;

  return (
    <div className="mx-auto max-w-4xl px-6 py-12">
      <header className="mb-8">
        <Button variant="ghost" size="sm" asChild className="mb-4 -ml-2 text-muted-foreground">
          <Link href="/">
            <ArrowLeft /> Workflows
          </Link>
        </Button>

        <h1 className="text-2xl font-semibold tracking-tight">Credentials</h1>
        <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-muted-foreground">
          Secrets are encrypted with AES-256-GCM before they are stored, decrypted only in
          memory while a node runs, and never sent back to this page. Workflows reference a
          credential by id — never by value.
        </p>
      </header>

      {googleResult && <GoogleResultBanner result={googleResult} reason={searchParams.get('reason')} />}

      {status.data && !encryptionReady && (
        <Card className="mb-6 border-warning/40 bg-warning/5">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-warning">
              <ShieldAlert className="h-4 w-4" /> Credential storage is disabled
            </CardTitle>
            <CardDescription>
              Set <code className="font-mono">CREDENTIALS_ENCRYPTION_KEY</code> on the API
              (generate one with <code className="font-mono">openssl rand -base64 32</code>)
              and restart it.
            </CardDescription>
          </CardHeader>
        </Card>
      )}

      <div className="mb-8 grid gap-3 sm:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">{CREDENTIAL_TYPE_LABELS.googleOAuth2}</CardTitle>
            <CardDescription className="text-xs">
              {CREDENTIAL_TYPE_DESCRIPTIONS.googleOAuth2}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {!googleReady && (
              <p className="text-[11px] leading-relaxed text-muted-foreground">
                Set <code className="font-mono">GOOGLE_CLIENT_ID</code>,{' '}
                <code className="font-mono">GOOGLE_CLIENT_SECRET</code> and{' '}
                <code className="font-mono">GOOGLE_REDIRECT_URI</code> to enable this.
              </p>
            )}
            <Input
              value={googleName}
              onChange={(event) => setGoogleName(event.target.value)}
              placeholder="Name, e.g. Sales inbox"
              disabled={!googleReady || !encryptionReady}
              className="h-8 text-xs"
            />
            <Button
              size="sm"
              className="w-full"
              disabled={
                !googleReady ||
                !encryptionReady ||
                googleName.trim().length === 0 ||
                googleMutation.isPending
              }
              onClick={() => googleMutation.mutate(googleName.trim())}
            >
              {googleMutation.isPending ? <Loader2 className="animate-spin" /> : <Lock />}
              Connect Google account
            </Button>
            {googleMutation.isError && (
              <p className="text-[11px] text-destructive">{googleMutation.error.message}</p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-sm">{CREDENTIAL_TYPE_LABELS.httpHeaderAuth}</CardTitle>
            <CardDescription className="text-xs">
              {CREDENTIAL_TYPE_DESCRIPTIONS.httpHeaderAuth}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Button
              size="sm"
              variant="outline"
              className="w-full"
              disabled={!encryptionReady}
              onClick={() => setHeaderDialogOpen(true)}
            >
              <Plus /> Add header credential
            </Button>
          </CardContent>
        </Card>
      </div>

      <h2 className="mb-3 text-sm font-semibold">Stored credentials</h2>

      {isPending && (
        <div className="space-y-2">
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-16 w-full" />
        </div>
      )}

      {isError && (
        <Card className="border-destructive/40 bg-destructive/5">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-destructive">
              <AlertCircle className="h-4 w-4" /> Could not load credentials
            </CardTitle>
            <CardDescription>{error.message}</CardDescription>
          </CardHeader>
          <CardContent>
            <Button variant="outline" size="sm" onClick={() => void refetch()}>
              Try again
            </Button>
          </CardContent>
        </Card>
      )}

      {data && data.length === 0 && (
        <Card className="border-dashed">
          <CardContent className="flex flex-col items-center py-12 text-center">
            <KeyRound className="mb-3 h-5 w-5 text-muted-foreground" />
            <CardTitle className="text-sm">No credentials yet</CardTitle>
            <CardDescription className="mt-1.5 max-w-sm text-xs">
              Connect a Google account to use the Gmail and Sheets nodes, or add a header
              credential for authenticated HTTP requests.
            </CardDescription>
          </CardContent>
        </Card>
      )}

      {data && data.length > 0 && (
        <div className="space-y-2">
          {data.map((credential) => (
            <CredentialRow
              key={credential.id}
              credential={credential}
              deleting={deleteMutation.isPending && deleteMutation.variables === credential.id}
              onDelete={() => deleteMutation.mutate(credential.id)}
            />
          ))}
        </div>
      )}

      {deleteMutation.isError && (
        <p className="mt-3 text-xs text-destructive">{deleteMutation.error.message}</p>
      )}

      <HeaderCredentialDialog open={headerDialogOpen} onOpenChange={setHeaderDialogOpen} />
    </div>
  );
}

function CredentialRow({
  credential,
  deleting,
  onDelete,
}: {
  credential: CredentialSummaryDto;
  deleting: boolean;
  onDelete: () => void;
}) {
  return (
    <div className="flex items-center gap-3 rounded-lg border border-border bg-surface-raised p-3">
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-secondary text-muted-foreground">
        <KeyRound className="h-4 w-4" />
      </span>

      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="truncate text-sm font-medium">{credential.name}</span>
          <Badge variant="outline" className="shrink-0">
            {CREDENTIAL_TYPE_LABELS[credential.type as keyof typeof CREDENTIAL_TYPE_LABELS] ??
              credential.type}
          </Badge>
        </div>
        <p className="truncate text-[11px] text-muted-foreground">
          {credential.accountLabel ? `${credential.accountLabel} · ` : ''}
          added {formatRelativeTime(credential.createdAt)}
        </p>
      </div>

      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={`Delete ${credential.name}`}
        disabled={deleting}
        onClick={onDelete}
        className="shrink-0 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
      >
        {deleting ? <Loader2 className="animate-spin" /> : <Trash2 />}
      </Button>
    </div>
  );
}

function HeaderCredentialDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [name, setName] = useState('');
  const [headerName, setHeaderName] = useState('Authorization');
  const [headerValue, setHeaderValue] = useState('');
  const mutation = useCreateCredentialMutation();

  const submit = (): void => {
    mutation.mutate(
      {
        name: name.trim(),
        type: CREDENTIAL_TYPES.HTTP_HEADER_AUTH,
        data: { headerName: headerName.trim(), headerValue },
      },
      {
        onSuccess: () => {
          setName('');
          setHeaderValue('');
          onOpenChange(false);
        },
      },
    );
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add header credential</DialogTitle>
          <DialogDescription>
            The value is encrypted immediately and cannot be read back — only replaced.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <Field label="Name" htmlFor="cred-name">
            <Input
              id="cred-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Stripe API"
            />
          </Field>

          <Field label="Header name" htmlFor="cred-header">
            <Input
              id="cred-header"
              value={headerName}
              onChange={(event) => setHeaderName(event.target.value)}
              placeholder="Authorization"
              className="font-mono text-xs"
            />
          </Field>

          <Field
            label="Header value"
            htmlFor="cred-value"
            hint="For a bearer token, include the prefix: Bearer sk_live_…"
          >
            <Input
              id="cred-value"
              type="password"
              value={headerValue}
              onChange={(event) => setHeaderValue(event.target.value)}
              autoComplete="off"
              className="font-mono text-xs"
            />
          </Field>

          {mutation.isError && (
            <p className="text-xs text-destructive">{mutation.error.message}</p>
          )}
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            onClick={submit}
            disabled={
              mutation.isPending ||
              name.trim().length === 0 ||
              headerName.trim().length === 0 ||
              headerValue.length === 0
            }
          >
            {mutation.isPending ? <Loader2 className="animate-spin" /> : <Plus />} Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function GoogleResultBanner({ result, reason }: { result: string; reason: string | null }) {
  if (result === 'connected') {
    return (
      <div className="mb-6 flex items-center gap-2 rounded-lg border border-success/40 bg-success/10 p-3 text-sm">
        <CheckCircle2 className="h-4 w-4 text-success" />
        <span>Google account connected.</span>
      </div>
    );
  }

  const message =
    result === 'denied'
      ? 'The Google sign-in was cancelled.'
      : result === 'invalid'
        ? 'The sign-in link was incomplete. Please try again.'
        : (reason ?? 'The Google connection failed.');

  return (
    <div className="mb-6 flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm">
      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
      <span className="text-muted-foreground">{message}</span>
    </div>
  );
}
