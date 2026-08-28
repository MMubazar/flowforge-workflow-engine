import { z } from 'zod';
import { CREDENTIAL_TYPES, type CredentialType } from '../constants/credentials';

/**
 * The decrypted shape of each credential type.
 *
 * These schemas run on the way IN (before encryption) and on the way OUT (after
 * decryption), so a corrupt or half-written credential fails loudly instead of
 * producing a confusing 401 from a third party.
 */
export const googleOAuth2DataSchema = z.object({
  accessToken: z.string().min(1),
  /** Google only returns this on the first consent; it is what makes refresh possible. */
  refreshToken: z.string().min(1),
  /** ISO timestamp. Refreshed slightly before this. */
  expiresAt: z.string().min(1),
  scope: z.string().default(''),
  tokenType: z.string().default('Bearer'),
  /** Shown in the UI so a user can tell two Google credentials apart. */
  accountEmail: z.string().default(''),
});

export const httpHeaderAuthDataSchema = z.object({
  headerName: z.string().min(1, 'Header name is required').max(200),
  headerValue: z.string().min(1, 'Header value is required').max(8_000),
});

export type GoogleOAuth2Data = z.infer<typeof googleOAuth2DataSchema>;
export type HttpHeaderAuthData = z.infer<typeof httpHeaderAuthDataSchema>;

export interface CredentialDataMap {
  [CREDENTIAL_TYPES.GOOGLE_OAUTH2]: GoogleOAuth2Data;
  [CREDENTIAL_TYPES.HTTP_HEADER_AUTH]: HttpHeaderAuthData;
}

export const CREDENTIAL_DATA_SCHEMAS: {
  [K in CredentialType]: z.ZodType<CredentialDataMap[K], z.ZodTypeDef, unknown>;
} = {
  [CREDENTIAL_TYPES.GOOGLE_OAUTH2]: googleOAuth2DataSchema,
  [CREDENTIAL_TYPES.HTTP_HEADER_AUTH]: httpHeaderAuthDataSchema,
};

export const credentialNameSchema = z.string().trim().min(1, 'Name is required').max(120);

/**
 * Creating a credential by hand. Google credentials are NOT created this way — they
 * come from the OAuth callback, because the platform should never ask a user to paste
 * a refresh token.
 */
export const createCredentialSchema = z.object({
  name: credentialNameSchema,
  type: z.enum([CREDENTIAL_TYPES.HTTP_HEADER_AUTH]),
  data: z.unknown(),
});

export const updateCredentialSchema = z.object({
  name: credentialNameSchema.optional(),
  /** Replaces the stored secret. Omit to keep the existing one. */
  data: z.unknown().optional(),
});

export const credentialIdParamSchema = z.object({ id: z.string().min(1).max(128) });

export type CreateCredentialInput = z.infer<typeof createCredentialSchema>;
export type UpdateCredentialInput = z.infer<typeof updateCredentialSchema>;

export const startGoogleOAuthSchema = z.object({
  name: credentialNameSchema,
});

export type StartGoogleOAuthInput = z.infer<typeof startGoogleOAuthSchema>;
