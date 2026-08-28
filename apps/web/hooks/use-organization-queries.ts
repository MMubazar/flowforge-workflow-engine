'use client';

import type {
  InviteMemberInput,
  MemberDto,
  OrganizationDto,
  OrgRole,
  UpdateOrganizationInput,
} from '@repo/shared';
import {
  useMutation,
  useQuery,
  useQueryClient,
  type UseMutationResult,
  type UseQueryResult,
} from '@tanstack/react-query';
import { api, type ApiError } from '@/lib/api-client';

export const organizationKeys = {
  organization: ['organization'] as const,
  members: ['organization', 'members'] as const,
};

export function useOrganizationQuery(): UseQueryResult<OrganizationDto, ApiError> {
  return useQuery({
    queryKey: organizationKeys.organization,
    queryFn: () => api.getOrganization(),
  });
}

export function useMembersQuery(): UseQueryResult<MemberDto[], ApiError> {
  return useQuery({
    queryKey: organizationKeys.members,
    queryFn: () => api.listMembers(),
  });
}

export function useUpdateOrganizationMutation(): UseMutationResult<
  OrganizationDto,
  ApiError,
  UpdateOrganizationInput
> {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: UpdateOrganizationInput) => api.updateOrganization(input),
    onSuccess: (organization) => {
      queryClient.setQueryData(organizationKeys.organization, organization);
    },
  });
}

export function useInviteMemberMutation(): UseMutationResult<
  MemberDto,
  ApiError,
  InviteMemberInput
> {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: InviteMemberInput) => api.inviteMember(input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: organizationKeys.members });
    },
  });
}

export function useUpdateMemberRoleMutation(): UseMutationResult<
  MemberDto,
  ApiError,
  { userId: string; role: OrgRole }
> {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ userId, role }: { userId: string; role: OrgRole }) =>
      api.updateMemberRole(userId, role),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: organizationKeys.members });
    },
  });
}

export function useRemoveMemberMutation(): UseMutationResult<void, ApiError, string> {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (userId: string) => api.removeMember(userId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: organizationKeys.members });
    },
  });
}
