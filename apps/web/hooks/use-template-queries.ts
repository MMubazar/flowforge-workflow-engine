'use client';

import type { WorkflowDto, WorkflowTemplate } from '@repo/shared';
import {
  useMutation,
  useQuery,
  useQueryClient,
  type UseMutationResult,
  type UseQueryResult,
} from '@tanstack/react-query';
import { api, type ApiError } from '@/lib/api-client';
import { queryKeys } from './use-workflow-queries';

export const templateKeys = { all: ['templates'] as const };

export function useTemplatesQuery(): UseQueryResult<WorkflowTemplate[], ApiError> {
  return useQuery({
    queryKey: templateKeys.all,
    queryFn: () => api.listTemplates(),
    // The catalogue ships with the release, so it cannot change while the tab is open.
    staleTime: Number.POSITIVE_INFINITY,
  });
}

export function useInstantiateTemplateMutation(): UseMutationResult<
  WorkflowDto,
  ApiError,
  { id: string; name?: string }
> {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ id, name }: { id: string; name?: string }) =>
      api.instantiateTemplate(id, name),
    onSuccess: (workflow) => {
      queryClient.setQueryData(queryKeys.workflow(workflow.id), workflow);
      void queryClient.invalidateQueries({ queryKey: queryKeys.workflows });
    },
  });
}
