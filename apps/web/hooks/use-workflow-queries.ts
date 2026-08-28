'use client';

import type {
  CreateWorkflowInput,
  CronPreviewDto,
  ExecutionDto,
  ExecutionSummaryDto,
  PaginatedDto,
  ScheduleStatusDto,
  UpdateWorkflowInput,
  WebhookEndpointDto,
  WorkflowDto,
  WorkflowSummaryDto,
} from '@repo/shared';
import {
  useMutation,
  useQuery,
  useQueryClient,
  type UseMutationResult,
  type UseQueryResult,
} from '@tanstack/react-query';
import { api, type ApiError } from '@/lib/api-client';

/**
 * SERVER STATE ONLY (§24). Every read/write of persisted data goes through these
 * hooks so caching and invalidation live in one place.
 */
export const queryKeys = {
  workflows: ['workflows'] as const,
  workflow: (id: string) => ['workflows', id] as const,
  workflowExecutions: (id: string) => ['workflows', id, 'executions'] as const,
  workflowSchedules: (id: string) => ['workflows', id, 'schedules'] as const,
  workflowWebhooks: (id: string) => ['workflows', id, 'webhooks'] as const,
  execution: (id: string) => ['executions', id] as const,
  cronPreview: (cron: string, timezone: string) => ['cron-preview', cron, timezone] as const,
};

export function useWorkflowsQuery(): UseQueryResult<WorkflowSummaryDto[], ApiError> {
  return useQuery({
    queryKey: queryKeys.workflows,
    queryFn: () => api.listWorkflows(),
  });
}

export function useWorkflowQuery(id: string | null): UseQueryResult<WorkflowDto, ApiError> {
  return useQuery({
    queryKey: queryKeys.workflow(id ?? 'none'),
    queryFn: () => api.getWorkflow(id as string),
    enabled: Boolean(id),
    // The editor holds the working copy; refetching under the user would clobber it.
    refetchOnWindowFocus: false,
    staleTime: 30_000,
  });
}

export function useCreateWorkflowMutation(): UseMutationResult<
  WorkflowDto,
  ApiError,
  CreateWorkflowInput
> {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (input: CreateWorkflowInput) => api.createWorkflow(input),
    onSuccess: (workflow) => {
      queryClient.setQueryData(queryKeys.workflow(workflow.id), workflow);
      void queryClient.invalidateQueries({ queryKey: queryKeys.workflows });
    },
  });
}

export function useUpdateWorkflowMutation(
  id: string,
): UseMutationResult<WorkflowDto, ApiError, UpdateWorkflowInput> {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (input: UpdateWorkflowInput) => api.updateWorkflow(id, input),
    onSuccess: (workflow) => {
      queryClient.setQueryData(queryKeys.workflow(workflow.id), workflow);
      void queryClient.invalidateQueries({ queryKey: queryKeys.workflows });
    },
  });
}

/** Execution history for the editor's History tab. */
export function useExecutionsQuery(
  workflowId: string,
  params: { limit: number; offset: number },
): UseQueryResult<PaginatedDto<ExecutionSummaryDto>, ApiError> {
  return useQuery({
    queryKey: [...queryKeys.workflowExecutions(workflowId), params.limit, params.offset],
    queryFn: () => api.listExecutions(workflowId, params),
    // Socket events invalidate this on completion; the interval is a safety net for
    // runs started elsewhere (another tab, or a schedule once Phase 3 lands).
    refetchInterval: 30_000,
  });
}

/** One execution in full, used when opening a historical run. */
export function useExecutionQuery(
  executionId: string | null,
): UseQueryResult<ExecutionDto, ApiError> {
  return useQuery({
    queryKey: queryKeys.execution(executionId ?? 'none'),
    queryFn: () => api.getExecution(executionId as string),
    enabled: Boolean(executionId),
  });
}

/** Live schedule state: config from the graph, next fire time from the queue. */
export function useSchedulesQuery(
  workflowId: string,
): UseQueryResult<ScheduleStatusDto[], ApiError> {
  return useQuery({
    queryKey: queryKeys.workflowSchedules(workflowId),
    queryFn: () => api.listSchedules(workflowId),
    // The next-run time advances on its own, so refresh it periodically.
    refetchInterval: 30_000,
  });
}

export function useWebhooksQuery(
  workflowId: string,
): UseQueryResult<WebhookEndpointDto[], ApiError> {
  return useQuery({
    queryKey: queryKeys.workflowWebhooks(workflowId),
    queryFn: () => api.listWebhooks(workflowId),
  });
}

/**
 * Cron preview. Computed by the API on purpose: one parser and one timezone
 * implementation means the preview cannot disagree with the scheduler.
 */
export function useCronPreviewQuery(
  cron: string,
  timezone: string,
  enabled: boolean,
): UseQueryResult<CronPreviewDto, ApiError> {
  return useQuery({
    queryKey: queryKeys.cronPreview(cron, timezone),
    queryFn: () => api.previewCron({ cron, timezone, count: 5 }),
    enabled: enabled && cron.trim().length > 0,
    retry: false,
    staleTime: 60_000,
  });
}

export function useRunWorkflowMutation(
  id: string,
): UseMutationResult<ExecutionDto, ApiError, Record<string, unknown>> {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (input: Record<string, unknown>) => api.runWorkflow(id, input),
    onSuccess: (execution) => {
      // The execution comes back PENDING; the socket stream fills it in. Seeding the
      // cache here means a later fetch of the same id starts from something real.
      queryClient.setQueryData(queryKeys.execution(execution.id), execution);
      void queryClient.invalidateQueries({
        queryKey: queryKeys.workflowExecutions(id),
      });
    },
  });
}
