/**
 * Organization roles (Phase 4).
 *
 * Deliberately three, deliberately ordered. Rank comparison (`hasAtLeastRole`) is what
 * every guard uses, so adding a role later means inserting it in the rank table rather
 * than editing every check.
 */
export const ORG_ROLES = {
  OWNER: 'owner',
  EDITOR: 'editor',
  VIEWER: 'viewer',
} as const;

export type OrgRole = (typeof ORG_ROLES)[keyof typeof ORG_ROLES];

export const ORG_ROLE_VALUES = Object.values(ORG_ROLES) as [OrgRole, ...OrgRole[]];

export const ORG_ROLE_LABELS: Record<OrgRole, string> = {
  [ORG_ROLES.OWNER]: 'Owner',
  [ORG_ROLES.EDITOR]: 'Editor',
  [ORG_ROLES.VIEWER]: 'Viewer',
};

export const ORG_ROLE_DESCRIPTIONS: Record<OrgRole, string> = {
  [ORG_ROLES.OWNER]: 'Full access, including members, credentials and deleting workflows.',
  [ORG_ROLES.EDITOR]: 'Build and run workflows, manage credentials.',
  [ORG_ROLES.VIEWER]: 'Read workflows and inspect executions. Cannot edit or run.',
};

/** Higher rank includes every capability of the ranks below it. */
const ORG_ROLE_RANK: Record<OrgRole, number> = {
  [ORG_ROLES.VIEWER]: 0,
  [ORG_ROLES.EDITOR]: 1,
  [ORG_ROLES.OWNER]: 2,
};

export function hasAtLeastRole(role: OrgRole, required: OrgRole): boolean {
  return ORG_ROLE_RANK[role] >= ORG_ROLE_RANK[required];
}

/**
 * What each capability requires. The UI reads this to disable controls, and the API's
 * guards enforce the same table — so a disabled button and a 403 always agree.
 */
export const CAPABILITIES = {
  VIEW: ORG_ROLES.VIEWER,
  EDIT_WORKFLOW: ORG_ROLES.EDITOR,
  RUN_WORKFLOW: ORG_ROLES.EDITOR,
  MANAGE_CREDENTIALS: ORG_ROLES.EDITOR,
  IMPORT_WORKFLOW: ORG_ROLES.EDITOR,
  DELETE_WORKFLOW: ORG_ROLES.OWNER,
  MANAGE_MEMBERS: ORG_ROLES.OWNER,
  MANAGE_ORGANIZATION: ORG_ROLES.OWNER,
} as const;

export type Capability = keyof typeof CAPABILITIES;

export function can(role: OrgRole | null | undefined, capability: Capability): boolean {
  if (!role) return false;
  return hasAtLeastRole(role, CAPABILITIES[capability]);
}

/** Header the web app uses to send the signed session token to the API. */
export const AUTH_HEADER = 'authorization';
export const AUTH_SCHEME = 'Bearer';
