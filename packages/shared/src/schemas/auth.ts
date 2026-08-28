import { z } from 'zod';
import { ORG_ROLE_VALUES } from '../constants/auth';

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .email('Enter a valid email address')
  .max(320);

/**
 * Length over composition rules: a 12-character passphrase beats "P@ssw0rd!" and users
 * actually comply. The maximum exists because scrypt hashes whatever it is given and an
 * unbounded input is a cheap denial-of-service.
 */
export const passwordSchema = z
  .string()
  .min(12, 'Use at least 12 characters')
  .max(200, 'That is too long');

export const displayNameSchema = z.string().trim().min(1, 'Name is required').max(120);

export const registerSchema = z.object({
  email: emailSchema,
  password: passwordSchema,
  name: displayNameSchema,
  /** Omitted -> a personal organization is created from the user's name. */
  organizationName: z.string().trim().min(1).max(120).optional(),
});

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, 'Password is required').max(200),
});

export const inviteMemberSchema = z.object({
  email: emailSchema,
  role: z.enum(ORG_ROLE_VALUES),
  /** Set when the invited email has no account yet. */
  name: displayNameSchema.optional(),
  password: passwordSchema.optional(),
});

export const updateMemberRoleSchema = z.object({
  role: z.enum(ORG_ROLE_VALUES),
});

export const updateOrganizationSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(120),
});

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type InviteMemberInput = z.infer<typeof inviteMemberSchema>;
export type UpdateMemberRoleInput = z.infer<typeof updateMemberRoleSchema>;
export type UpdateOrganizationInput = z.infer<typeof updateOrganizationSchema>;

/**
 * Claims carried by the session token.
 *
 * The web app signs this with Auth.js and the API verifies it with the same secret, so it
 * is a contract between two processes and gets parsed, never cast.
 */
export const jwtClaimsSchema = z.object({
  sub: z.string().min(1),
  email: z.string().min(1),
  name: z.string().default(''),
  orgId: z.string().min(1),
  orgName: z.string().default(''),
  role: z.enum(ORG_ROLE_VALUES),
  iat: z.number().optional(),
  exp: z.number().optional(),
});

export type JwtClaims = z.infer<typeof jwtClaimsSchema>;
