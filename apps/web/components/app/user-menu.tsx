'use client';

import { ORG_ROLE_LABELS, type OrgRole } from '@repo/shared';
import { Building2, KeyRound, LayoutTemplate, LogOut, Settings, User } from 'lucide-react';
import { signOut, useSession } from 'next-auth/react';
import Link from 'next/link';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import { clearSessionToken } from '@/lib/api-client';
import { disconnectExecutionSocket } from '@/lib/socket-client';

/**
 * Identity, workspace and the links that used to be scattered across pages.
 *
 * Signing out tears down the in-memory token and the socket as well as the cookie —
 * otherwise the next user of the same browser tab would inherit a live connection
 * authenticated as the previous one.
 */
export function UserMenu({ compact = false }: { compact?: boolean }) {
  const { data: session } = useSession();
  const user = session?.user;

  const handleSignOut = async (): Promise<void> => {
    clearSessionToken();
    disconnectExecutionSocket();
    await signOut({ redirectTo: '/sign-in' });
  };

  if (!user) return null;

  if (compact) {
    return (
      <div className="flex items-center gap-1.5">
        <Badge variant="outline" title={`${user.organizationName} · ${roleLabel(user.role)}`}>
          <Building2 className="h-3 w-3" /> {user.organizationName}
        </Badge>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Sign out"
          onClick={() => void handleSignOut()}
          className="text-muted-foreground"
        >
          <LogOut />
        </Button>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-2">
      <div className="hidden items-center gap-2 sm:flex">
        <Button variant="ghost" size="sm" asChild className="text-muted-foreground">
          <Link href="/templates">
            <LayoutTemplate /> Templates
          </Link>
        </Button>
        <Button variant="ghost" size="sm" asChild className="text-muted-foreground">
          <Link href="/credentials">
            <KeyRound /> Credentials
          </Link>
        </Button>
        <Button variant="ghost" size="sm" asChild className="text-muted-foreground">
          <Link href="/settings">
            <Settings /> Settings
          </Link>
        </Button>
      </div>

      <Separator orientation="vertical" className="mx-1 hidden h-6 sm:block" />

      <div className="flex items-center gap-2 rounded-lg border border-border bg-surface-raised px-2.5 py-1.5">
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary/15 text-primary">
          <User className="h-3.5 w-3.5" />
        </span>
        <span className="min-w-0">
          <span className="block truncate text-xs font-medium leading-tight">{user.name}</span>
          <span className="block truncate text-[10px] leading-tight text-muted-foreground">
            {user.organizationName} · {roleLabel(user.role)}
          </span>
        </span>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Sign out"
          onClick={() => void handleSignOut()}
          className="shrink-0 text-muted-foreground"
        >
          <LogOut />
        </Button>
      </div>
    </div>
  );
}

function roleLabel(role: OrgRole): string {
  return ORG_ROLE_LABELS[role] ?? role;
}
