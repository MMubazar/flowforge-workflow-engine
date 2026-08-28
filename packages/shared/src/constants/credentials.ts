import { NODE_TYPES, type NodeType } from './node-types';

/**
 * Credential types the platform can store.
 *
 * A credential is always referenced by id from a node's config — the secret itself
 * lives encrypted in the database and is only ever decrypted in memory, inside the
 * process that is about to make the outbound call.
 */
export const CREDENTIAL_TYPES = {
  GOOGLE_OAUTH2: 'googleOAuth2',
  HTTP_HEADER_AUTH: 'httpHeaderAuth',
} as const;

export type CredentialType = (typeof CREDENTIAL_TYPES)[keyof typeof CREDENTIAL_TYPES];

export const CREDENTIAL_TYPE_VALUES = Object.values(CREDENTIAL_TYPES) as [
  CredentialType,
  ...CredentialType[],
];

export const CREDENTIAL_TYPE_LABELS: Record<CredentialType, string> = {
  [CREDENTIAL_TYPES.GOOGLE_OAUTH2]: 'Google account',
  [CREDENTIAL_TYPES.HTTP_HEADER_AUTH]: 'HTTP header auth',
};

export const CREDENTIAL_TYPE_DESCRIPTIONS: Record<CredentialType, string> = {
  [CREDENTIAL_TYPES.GOOGLE_OAUTH2]:
    'Connected through Google sign-in. Used by the Gmail and Google Sheets nodes.',
  [CREDENTIAL_TYPES.HTTP_HEADER_AUTH]:
    'A fixed header (for example Authorization) added to HTTP requests.',
};

/**
 * Which credential types each node accepts. The editor uses this to filter the
 * credential picker, and the engine uses it to reject a mismatched reference before
 * any outbound call is attempted.
 */
export const NODE_CREDENTIAL_TYPES: Partial<Record<NodeType, CredentialType[]>> = {
  [NODE_TYPES.HTTP_REQUEST]: [CREDENTIAL_TYPES.HTTP_HEADER_AUTH],
  [NODE_TYPES.GMAIL_SEND_MESSAGE]: [CREDENTIAL_TYPES.GOOGLE_OAUTH2],
  [NODE_TYPES.GOOGLE_SHEETS_APPEND_ROW]: [CREDENTIAL_TYPES.GOOGLE_OAUTH2],
  [NODE_TYPES.WEBHOOK_TRIGGER]: [CREDENTIAL_TYPES.HTTP_HEADER_AUTH],
};

export function credentialTypesForNode(type: NodeType): CredentialType[] {
  return NODE_CREDENTIAL_TYPES[type] ?? [];
}

/**
 * OAuth scopes requested for a Google credential. Kept minimal on purpose:
 * `gmail.send` cannot read a mailbox, and `spreadsheets` is scoped to sheets the
 * user shares with the connected account.
 */
export const GOOGLE_OAUTH_SCOPES = [
  'https://www.googleapis.com/auth/gmail.send',
  'https://www.googleapis.com/auth/spreadsheets',
  'https://www.googleapis.com/auth/userinfo.email',
] as const;
