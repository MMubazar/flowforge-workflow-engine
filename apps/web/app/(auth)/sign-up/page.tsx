'use client';

import { registerSchema } from '@repo/shared';
import { AlertCircle, Loader2, UserPlus } from 'lucide-react';
import { signIn } from 'next-auth/react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Field } from '@/features/editor/config/field';
import { api, clearSessionToken, type ApiError } from '@/lib/api-client';

/**
 * Sign-up creates the account via the API, then signs in through Auth.js so the session
 * cookie is issued by exactly one place. Registration also creates the user's
 * organization — there is no "user without a workspace" state to handle later.
 */
export default function SignUpPage() {
  const router = useRouter();

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [organizationName, setOrganizationName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const submit = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    setError(null);

    const parsed = registerSchema.safeParse({
      name: name.trim(),
      email: email.trim(),
      password,
      ...(organizationName.trim() ? { organizationName: organizationName.trim() } : {}),
    });

    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Check the form');
      return;
    }

    setPending(true);
    try {
      await api.register(parsed.data);
    } catch (requestError) {
      setError((requestError as ApiError).message);
      setPending(false);
      return;
    }

    const result = await signIn('credentials', {
      email: parsed.data.email,
      password: parsed.data.password,
      redirect: false,
    });

    if (result?.error) {
      setError('Account created, but sign-in failed. Try signing in.');
      setPending(false);
      return;
    }

    clearSessionToken();
    router.push('/');
    router.refresh();
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Create your workspace</CardTitle>
        <CardDescription>You will be its owner.</CardDescription>
      </CardHeader>

      <CardContent>
        <form onSubmit={(event) => void submit(event)} className="space-y-4">
          <Field label="Your name" htmlFor="name">
            <Input
              id="name"
              autoComplete="name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              required
            />
          </Field>

          <Field label="Email" htmlFor="email">
            <Input
              id="email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              required
            />
          </Field>

          <Field label="Password" htmlFor="password" hint="At least 12 characters.">
            <Input
              id="password"
              type="password"
              autoComplete="new-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
            />
          </Field>

          <Field
            label="Workspace name"
            htmlFor="organizationName"
            hint="Optional — defaults to your name."
          >
            <Input
              id="organizationName"
              value={organizationName}
              onChange={(event) => setOrganizationName(event.target.value)}
              placeholder="Acme Automations"
            />
          </Field>

          {error && (
            <p className="flex items-start gap-1.5 text-xs text-destructive">
              <AlertCircle className="mt-px h-3.5 w-3.5 shrink-0" /> {error}
            </p>
          )}

          <Button type="submit" className="w-full" disabled={pending}>
            {pending ? <Loader2 className="animate-spin" /> : <UserPlus />} Create account
          </Button>

          <p className="text-center text-xs text-muted-foreground">
            Already have an account?{' '}
            <Link href="/sign-in" className="text-primary underline-offset-2 hover:underline">
              Sign in
            </Link>
          </p>
        </form>
      </CardContent>
    </Card>
  );
}
