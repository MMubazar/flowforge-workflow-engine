'use client';

import type {
  CreateCredentialInput,
  CredentialSummaryDto,
  CredentialType,
  UpdateCredentialInput,
} from '@repo/shared';
import {
  useMutation,
  useQuery,
  useQueryClient,
  type UseMutationResult,
  type UseQueryResult,
} from '@tanstack/react-query';
import { api, type ApiError } from '@/lib/api-client';

export const credentialKeys = {
  all: ['credentials'] as const,
  byType: (type?: CredentialType) => ['credentials', type ?? 'all'] as const,
  status: ['credentials', 'status'] as const,
};

/**
 * Credentials are server state like anything else — but note that no query here can
 * ever hold a secret: the API only serves metadata.
 */
export function useCredentialsQuery(
  type?: CredentialType,
): UseQueryResult<CredentialSummaryDto[], ApiError> {
  return useQuery({
    queryKey: credentialKeys.byType(type),
    queryFn: () => api.listCredentials(type),
  });
}

/** Tells the UI whether credentials are usable at all, and why not. */
export function useCredentialStatusQuery(): UseQueryResult<
  { encryptionConfigured: boolean; googleConfigured: boolean },
  ApiError
> {
  return useQuery({
    queryKey: credentialKeys.status,
    queryFn: () => api.credentialStatus(),
    staleTime: 60_000,
  });
}

export function useCreateCredentialMutation(): UseMutationResult<
  CredentialSummaryDto,
  ApiError,
  CreateCredentialInput
> {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateCredentialInput) => api.createCredential(input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: credentialKeys.all });
    },
  });
}

export function useUpdateCredentialMutation(): UseMutationResult<
  CredentialSummaryDto,
  ApiError,
  { id: string; input: UpdateCredentialInput }
> {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: UpdateCredentialInput }) =>
      api.updateCredential(id, input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: credentialKeys.all });
    },
  });
}

export function useDeleteCredentialMutation(): UseMutationResult<void, ApiError, string> {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.deleteCredential(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: credentialKeys.all });
    },
  });
}

/**
 * Starts the Google flow. The browser is sent to Google with a server-generated URL;
 * it never sees a client secret or a token.
 */
export function useStartGoogleOAuthMutation(): UseMutationResult<
  { authorizeUrl: string },
  ApiError,
  string
> {
  return useMutation({
    mutationFn: (name: string) => api.startGoogleOAuth(name),
    onSuccess: ({ authorizeUrl }) => {
      window.location.assign(authorizeUrl);
    },
  });
}
