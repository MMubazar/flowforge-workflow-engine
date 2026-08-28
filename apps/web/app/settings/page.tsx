'use client';

import {
  ORG_ROLES,
  ORG_ROLE_DESCRIPTIONS,
  ORG_ROLE_LABELS,
  ORG_ROLE_VALUES,
  type MemberDto,
  type OrgRole,
} from '@repo/shared';
import { AlertCircle, ArrowLeft, Building2, Loader2, Save, UserPlus, X } from 'lucide-react';
import { useSession } from 'next-auth/react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';
import { Skeleton } from '@/components/ui/skeleton';
import { Field } from '@/features/editor/config/field';
import {
  useInviteMemberMutation,
  useMembersQuery,
  useOrganizationQuery,
  useRemoveMemberMutation,
  useUpdateMemberRoleMutation,
  useUpdateOrganizationMutation,
} from '@/hooks/use-organization-queries';
import { usePermissions } from '@/hooks/use-permissions';
import { formatRelativeTime } from '@/lib/utils';

/**
 * Workspace settings and members.
 *
 * Controls are disabled for roles that cannot use them — read from the same capability
 * table the API's guard enforces, so a disabled button and a 403 always agree.
 */
export default function SettingsPage() {
  const { data: session } = useSession();
  const { can } = usePermissions();
  const canManageOrg = can('MANAGE_ORGANIZATION');
  const canManageMembers = can('MANAGE_MEMBERS');

  const organization = useOrganizationQuery();
  const members = useMembersQuery();
  const updateOrganization = useUpdateOrganizationMutation();

  const [name, setName] = useState('');
  useEffect(() => {
    if (organization.data) setName(organization.data.name);
  }, [organization.data]);

  return (
    <div className="mx-auto max-w-3xl px-6 py-12">
      <header className="mb-8">
        <Button variant="ghost" size="sm" asChild className="mb-4 -ml-2 text-muted-foreground">
          <Link href="/">
            <ArrowLeft /> Workflows
          </Link>
        </Button>

        <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>
        <p className="mt-1.5 text-sm text-muted-foreground">
          Your workspace and who can access it.
        </p>
      </header>

      {/* ------------------------------ workspace ------------------------------ */}
      <Card className="mb-6">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-sm">
            <Building2 className="h-4 w-4" /> Workspace
          </CardTitle>
          <CardDescription className="text-xs">
            Everything — workflows, credentials and executions — belongs to this workspace.
          </CardDescription>
        </CardHeader>

        <CardContent className="space-y-3">
          {organization.isPending && <Skeleton className="h-9 w-full" />}

          {organization.data && (
            <>
              <Field label="Name" htmlFor="org-name">
                <Input
                  id="org-name"
                  value={name}
                  disabled={!canManageOrg}
                  onChange={(event) => setName(event.target.value)}
                />
              </Field>

              <p className="text-[11px] text-muted-foreground">
                Slug <code className="font-mono">{organization.data.slug}</code> · created{' '}
                {formatRelativeTime(organization.data.createdAt)}
              </p>

              {canManageOrg && (
                <Button
                  size="sm"
                  disabled={
                    updateOrganization.isPending ||
                    name.trim().length === 0 ||
                    name.trim() === organization.data.name
                  }
                  onClick={() => updateOrganization.mutate({ name: name.trim() })}
                >
                  {updateOrganization.isPending ? (
                    <Loader2 className="animate-spin" />
                  ) : (
                    <Save />
                  )}
                  Save
                </Button>
              )}

              {updateOrganization.isError && (
                <p className="text-xs text-destructive">{updateOrganization.error.message}</p>
              )}
            </>
          )}
        </CardContent>
      </Card>

      {/* ------------------------------- members ------------------------------- */}
      <Card>
        <CardHeader>
          <CardTitle className="text-sm">Members</CardTitle>
          <CardDescription className="text-xs">
            {ORG_ROLE_VALUES.map((role) => `${ORG_ROLE_LABELS[role]} — ${ORG_ROLE_DESCRIPTIONS[role]}`).join(' ')}
          </CardDescription>
        </CardHeader>

        <CardContent className="space-y-4">
          {members.isPending && (
            <div className="space-y-2">
              <Skeleton className="h-14 w-full" />
              <Skeleton className="h-14 w-full" />
            </div>
          )}

          {members.isError && (
            <p className="flex items-center gap-1.5 text-xs text-destructive">
              <AlertCircle className="h-3.5 w-3.5" /> {members.error.message}
            </p>
          )}

          {members.data?.map((member) => (
            <MemberRow
              key={member.userId}
              member={member}
              isSelf={member.userId === session?.user?.id}
              canManage={canManageMembers}
            />
          ))}

          {canManageMembers && (
            <>
              <Separator />
              <InviteForm />
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function MemberRow({
  member,
  isSelf,
  canManage,
}: {
  member: MemberDto;
  isSelf: boolean;
  canManage: boolean;
}) {
  const updateRole = useUpdateMemberRoleMutation();
  const remove = useRemoveMemberMutation();

  return (
    <div className="flex items-center gap-3 rounded-lg border border-border bg-surface-raised p-3">
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-2 text-sm font-medium">
          <span className="truncate">{member.name}</span>
          {isSelf && <Badge variant="outline">you</Badge>}
        </p>
        <p className="truncate text-[11px] text-muted-foreground">
          {member.email} · joined {formatRelativeTime(member.joinedAt)}
        </p>
      </div>

      {canManage ? (
        <Select
          value={member.role}
          onValueChange={(role) =>
            updateRole.mutate({ userId: member.userId, role: role as OrgRole })
          }
        >
          <SelectTrigger aria-label={`Role for ${member.name}`} className="h-8 w-[110px] text-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {ORG_ROLE_VALUES.map((role) => (
              <SelectItem key={role} value={role}>
                {ORG_ROLE_LABELS[role]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : (
        <Badge variant="outline">{ORG_ROLE_LABELS[member.role]}</Badge>
      )}

      {canManage && (
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={`Remove ${member.name}`}
          disabled={remove.isPending}
          onClick={() => {
            if (window.confirm(`Remove ${member.name} from this workspace?`)) {
              remove.mutate(member.userId);
            }
          }}
          className="shrink-0 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
        >
          {remove.isPending ? <Loader2 className="animate-spin" /> : <X />}
        </Button>
      )}

      {(updateRole.isError || remove.isError) && (
        <p className="text-[11px] text-destructive">
          {(updateRole.error ?? remove.error)?.message}
        </p>
      )}
    </div>
  );
}

/**
 * Adds a member.
 *
 * There is no email delivery yet, so this is honest about what it does: it either adds an
 * existing account or creates one with a password you set and pass on yourself.
 */
function InviteForm() {
  const invite = useInviteMemberMutation();

  const [email, setEmail] = useState('');
  const [role, setRole] = useState<OrgRole>(ORG_ROLES.EDITOR);
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [showNewUserFields, setShowNewUserFields] = useState(false);

  const submit = (): void => {
    invite.mutate(
      {
        email: email.trim(),
        role,
        ...(showNewUserFields && name.trim() ? { name: name.trim() } : {}),
        ...(showNewUserFields && password ? { password } : {}),
      },
      {
        onSuccess: () => {
          setEmail('');
          setName('');
          setPassword('');
          setShowNewUserFields(false);
        },
        onError: (error) => {
          // The API tells us when the account has to be created first.
          if (error.message.includes('Provide a name and an initial password')) {
            setShowNewUserFields(true);
          }
        },
      },
    );
  };

  return (
    <div className="space-y-3">
      <h4 className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
        Add a member
      </h4>

      <div className="flex items-end gap-2">
        <Field label="Email" htmlFor="invite-email" className="flex-1">
          <Input
            id="invite-email"
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="teammate@example.com"
          />
        </Field>

        <Field label="Role">
          <Select value={role} onValueChange={(value) => setRole(value as OrgRole)}>
            <SelectTrigger aria-label="Role" className="w-[110px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {ORG_ROLE_VALUES.map((value) => (
                <SelectItem key={value} value={value}>
                  {ORG_ROLE_LABELS[value]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>

        <Button size="sm" onClick={submit} disabled={invite.isPending || email.trim().length === 0}>
          {invite.isPending ? <Loader2 className="animate-spin" /> : <UserPlus />} Add
        </Button>
      </div>

      {showNewUserFields && (
        <div className="space-y-3 rounded-lg border border-warning/40 bg-warning/10 p-3">
          <p className="text-[11px] leading-relaxed text-muted-foreground">
            No account exists for that email. Set a name and an initial password, then pass
            them on yourself — there is no invitation email yet.
          </p>

          <div className="flex gap-2">
            <Field label="Name" htmlFor="invite-name" className="flex-1">
              <Input
                id="invite-name"
                value={name}
                onChange={(event) => setName(event.target.value)}
              />
            </Field>
            <Field
              label="Initial password"
              htmlFor="invite-password"
              className="flex-1"
              hint="At least 12 characters."
            >
              <Input
                id="invite-password"
                type="text"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                className="font-mono text-xs"
              />
            </Field>
          </div>
        </div>
      )}

      {invite.isError && !showNewUserFields && (
        <p className="text-xs text-destructive">{invite.error.message}</p>
      )}
    </div>
  );
}
