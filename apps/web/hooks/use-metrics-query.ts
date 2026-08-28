'use client';

import type { MetricsSnapshot } from '@repo/shared';
import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import { api, type ApiError } from '@/lib/api-client';

export const metricsQueryKey = (windowMinutes: number) =>
  ['metrics', 'summary', windowMinutes] as const;

/**
 * Execution metrics for the workspace.
 *
 * Polled rather than pushed: the numbers are aggregates over a window, so a stale minute
 * is harmless, and putting them on the live event stream would mean recomputing an
 * aggregate query on every node that finishes anywhere in the workspace.
 */
export function useMetricsQuery(
  windowMinutes = 60,
): UseQueryResult<MetricsSnapshot, ApiError> {
  return useQuery({
    queryKey: metricsQueryKey(windowMinutes),
    queryFn: () => api.getMetricsSummary(windowMinutes),
    refetchInterval: 30_000,
    // Numbers that are one poll old are fine; a spinner on every tab focus is not.
    staleTime: 15_000,
  });
}
