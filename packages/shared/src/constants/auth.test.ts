import { describe, expect, it } from 'vitest';
import {
  CAPABILITIES,
  ORG_ROLES,
  ORG_ROLE_DESCRIPTIONS,
  ORG_ROLE_LABELS,
  ORG_ROLE_VALUES,
  can,
  hasAtLeastRole,
  type Capability,
  type OrgRole,
} from './auth';

/**
 * The capability table is enforced twice — the API's guard and the UI's disabled states —
 * so it is the one place where a mistake produces a button that lies. These tests pin the
 * full matrix rather than spot-checking, because "editor can suddenly delete workflows"
 * is exactly the regression that would otherwise pass review.
 */

const ALL_CAPABILITIES = Object.keys(CAPABILITIES) as Capability[];

describe('hasAtLeastRole', () => {
  it('ranks owner above editor above viewer', () => {
    expect(hasAtLeastRole(ORG_ROLES.OWNER, ORG_ROLES.EDITOR)).toBe(true);
    expect(hasAtLeastRole(ORG_ROLES.OWNER, ORG_ROLES.VIEWER)).toBe(true);
    expect(hasAtLeastRole(ORG_ROLES.EDITOR, ORG_ROLES.VIEWER)).toBe(true);
  });

  it('does not promote downwards', () => {
    expect(hasAtLeastRole(ORG_ROLES.EDITOR, ORG_ROLES.OWNER)).toBe(false);
    expect(hasAtLeastRole(ORG_ROLES.VIEWER, ORG_ROLES.OWNER)).toBe(false);
    expect(hasAtLeastRole(ORG_ROLES.VIEWER, ORG_ROLES.EDITOR)).toBe(false);
  });

  it('is reflexive for every role', () => {
    for (const role of ORG_ROLE_VALUES) {
      expect(hasAtLeastRole(role, role), role).toBe(true);
    }
  });
});

describe('can', () => {
  const matrix: Record<Capability, OrgRole[]> = {
    VIEW: [ORG_ROLES.VIEWER, ORG_ROLES.EDITOR, ORG_ROLES.OWNER],
    EDIT_WORKFLOW: [ORG_ROLES.EDITOR, ORG_ROLES.OWNER],
    RUN_WORKFLOW: [ORG_ROLES.EDITOR, ORG_ROLES.OWNER],
    MANAGE_CREDENTIALS: [ORG_ROLES.EDITOR, ORG_ROLES.OWNER],
    IMPORT_WORKFLOW: [ORG_ROLES.EDITOR, ORG_ROLES.OWNER],
    DELETE_WORKFLOW: [ORG_ROLES.OWNER],
    MANAGE_MEMBERS: [ORG_ROLES.OWNER],
    MANAGE_ORGANIZATION: [ORG_ROLES.OWNER],
  };

  it('covers every declared capability', () => {
    // A new capability must be added to this test deliberately, not inherit a default.
    expect(Object.keys(matrix).sort()).toEqual(ALL_CAPABILITIES.sort());
  });

  it.each(ALL_CAPABILITIES)('grants %s to exactly the intended roles', (capability) => {
    const allowed = matrix[capability];

    for (const role of ORG_ROLE_VALUES) {
      expect(can(role, capability), `${role} -> ${capability}`).toBe(allowed.includes(role));
    }
  });

  it('denies everything to a signed-out or roleless caller', () => {
    for (const capability of ALL_CAPABILITIES) {
      expect(can(null, capability), capability).toBe(false);
      expect(can(undefined, capability), capability).toBe(false);
    }
  });

  it('lets a viewer read and nothing else', () => {
    const granted = ALL_CAPABILITIES.filter((capability) => can(ORG_ROLES.VIEWER, capability));
    expect(granted).toEqual(['VIEW']);
  });

  it('gives an owner every capability', () => {
    for (const capability of ALL_CAPABILITIES) {
      expect(can(ORG_ROLES.OWNER, capability), capability).toBe(true);
    }
  });
});

describe('role metadata', () => {
  it('labels and describes every role', () => {
    for (const role of ORG_ROLE_VALUES) {
      expect(ORG_ROLE_LABELS[role]).toBeTruthy();
      expect(ORG_ROLE_DESCRIPTIONS[role]).toBeTruthy();
    }
  });

  it('exposes exactly the three roles', () => {
    expect(ORG_ROLE_VALUES).toEqual(['owner', 'editor', 'viewer']);
  });
});
