'use client';

import { can, type Capability, type OrgRole } from '@repo/shared';
import { useSession } from 'next-auth/react';

/**
 * The UI's half of the permission model.
 *
 * It reads the *same* capability table the API's guard enforces, so a disabled button and
 * a 403 can never disagree. Note the direction of trust: this exists to avoid showing
 * someone a control that will fail, not to enforce anything — the server is what decides.
 */
export function usePermissions(): {
  role: OrgRole | null;
  can: (capability: Capability) => boolean;
  isViewer: boolean;
} {
  const { data: session } = useSession();
  const role = (session?.user?.role as OrgRole | undefined) ?? null;

  return {
    role,
    can: (capability: Capability) => can(role, capability),
    isViewer: role === 'viewer',
  };
}
