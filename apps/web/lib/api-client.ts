import type {
  ApiErrorResponse,
  AuthSessionDto,
  CreateCredentialInput,
  CreateWorkflowInput,
  CredentialSummaryDto,
  CredentialType,
  CronPreviewDto,
  ExecutionDto,
  ExecutionSummaryDto,
  InviteMemberInput,
  MemberDto,
  MetricsSnapshot,
  OrganizationDto,
  OrgRole,
  PaginatedDto,
  RegisterInput,
  RunWorkflowResponseDto,
  ScheduleStatusDto,
  UpdateCredentialInput,
  UpdateOrganizationInput,
  UpdateWorkflowInput,
  WebhookEndpointDto,
  WorkflowDto,
  WorkflowExport,
  WorkflowSummaryDto,
  WorkflowTemplate,
  WorkflowValidationIssue,
} from '@repo/shared';

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000';

/**
 * Session token cache.
 *
 * The token comes from `/api/session-token` (which reads the httpOnly Auth.js cookie
 * server-side) and is kept in memory only — never in localStorage, where it would survive
 * the tab and be readable by any script at any later time. A 401 clears it and the next
 * call fetches a fresh one, which is also how an expired session recovers after the user
 * re-authenticates in another tab.
 */
let cachedToken: string | null = null;
let inFlight: Promise<string | null> | null = null;

async function fetchSessionToken(): Promise<string | null> {
  const response = await fetch('/api/session-token', { cache: 'no-store' }).catch(() => null);
  if (!response || !response.ok) return null;

  const body = (await response.json()) as { token?: unknown };
  return typeof body.token === 'string' ? body.token : null;
}

export async function getSessionToken(): Promise<string | null> {
  if (cachedToken) return cachedToken;

  // Concurrent callers share one request rather than stampeding the route.
  inFlight ??= fetchSessionToken().finally(() => {
    inFlight = null;
  });

  cachedToken = await inFlight;
  return cachedToken;
}

export function clearSessionToken(): void {
  cachedToken = null;
}

/**
 * Single typed HTTP boundary between the editor and the API. Response types come
 * from @repo/shared, so a DTO change is a compile error here rather than a runtime
 * surprise in a component.
 */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
    readonly issues: WorkflowValidationIssue[] = [],
  ) {
    super(message);
    this.name = 'ApiError';
  }

  get isValidationError(): boolean {
    return this.code === 'WORKFLOW_VALIDATION_FAILED';
  }

  /** The session is gone; the UI should send the user to sign in. */
  get isUnauthenticated(): boolean {
    return this.status === 401;
  }

  /** Signed in, but the role is not allowed to do this. */
  get isForbidden(): boolean {
    return this.status === 403;
  }
}

async function request<TResponse>(
  path: string,
  init?: RequestInit,
  retryOnUnauthorized = true,
): Promise<TResponse> {
  const token = await getSessionToken();

  let response: Response;
  try {
    response = await fetch(`${API_URL}${path}`, {
      ...init,
      headers: {
        'content-type': 'application/json',
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...(init?.headers ?? {}),
      },
      cache: 'no-store',
    });
  } catch {
    throw new ApiError(`Cannot reach the API at ${API_URL}. Is it running?`, 0, 'NETWORK_ERROR');
  }

  /*
   * A 401 usually means the cached token expired while the tab was open. Drop it and try
   * once more with a fresh one; if that also fails, the session is genuinely gone and the
   * error surfaces (the UI then sends the user to sign in).
   */
  if (response.status === 401 && retryOnUnauthorized) {
    clearSessionToken();
    return request<TResponse>(path, init, false);
  }

  if (response.status === 204) return undefined as TResponse;

  const text = await response.text();
  const payload: unknown = text.length > 0 ? safeJsonParse(text) : null;

  if (!response.ok) {
    const error = payload as ApiErrorResponse | null;
    throw new ApiError(
      error?.message ?? `Request failed with status ${response.status}`,
      response.status,
      error?.code ?? 'UNKNOWN_ERROR',
      error?.issues ?? [],
    );
  }

  return payload as TResponse;
}

function safeJsonParse(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

export const api = {
  listWorkflows(): Promise<WorkflowSummaryDto[]> {
    return request<WorkflowSummaryDto[]>('/workflows');
  },

  getWorkflow(id: string): Promise<WorkflowDto> {
    return request<WorkflowDto>(`/workflows/${encodeURIComponent(id)}`);
  },

  createWorkflow(input: CreateWorkflowInput): Promise<WorkflowDto> {
    return request<WorkflowDto>('/workflows', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  updateWorkflow(id: string, input: UpdateWorkflowInput): Promise<WorkflowDto> {
    return request<WorkflowDto>(`/workflows/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(input),
    });
  },

  /**
   * Phase 2: this queues the run and resolves with a PENDING execution. Progress
   * arrives over Socket.IO; `getExecution` is the fallback after a reconnect.
   */
  runWorkflow(id: string, input: Record<string, unknown>): Promise<ExecutionDto> {
    return request<RunWorkflowResponseDto>(`/workflows/${encodeURIComponent(id)}/run`, {
      method: 'POST',
      body: JSON.stringify({ input }),
    }).then((response) => response.execution);
  },

  listExecutions(
    workflowId: string,
    params: { limit: number; offset: number },
  ): Promise<PaginatedDto<ExecutionSummaryDto>> {
    const query = new URLSearchParams({
      limit: String(params.limit),
      offset: String(params.offset),
    });
    return request<PaginatedDto<ExecutionSummaryDto>>(
      `/workflows/${encodeURIComponent(workflowId)}/executions?${query.toString()}`,
    );
  },

  getExecution(executionId: string): Promise<ExecutionDto> {
    return request<ExecutionDto>(`/executions/${encodeURIComponent(executionId)}`);
  },

  /* ------------------------------ credentials ----------------------------- */

  /**
   * Note what these return: CredentialSummaryDto only. There is no client method to
   * read a secret because there is no endpoint that serves one.
   */
  listCredentials(type?: CredentialType): Promise<CredentialSummaryDto[]> {
    const query = type ? `?type=${encodeURIComponent(type)}` : '';
    return request<CredentialSummaryDto[]>(`/credentials${query}`);
  },

  credentialStatus(): Promise<{ encryptionConfigured: boolean; googleConfigured: boolean }> {
    return request<{ encryptionConfigured: boolean; googleConfigured: boolean }>(
      '/credentials/status',
    );
  },

  createCredential(input: CreateCredentialInput): Promise<CredentialSummaryDto> {
    return request<CredentialSummaryDto>('/credentials', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  updateCredential(id: string, input: UpdateCredentialInput): Promise<CredentialSummaryDto> {
    return request<CredentialSummaryDto>(`/credentials/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    });
  },

  deleteCredential(id: string): Promise<void> {
    return request<void>(`/credentials/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  startGoogleOAuth(name: string): Promise<{ authorizeUrl: string }> {
    return request<{ authorizeUrl: string }>('/credentials/google/authorize', {
      method: 'POST',
      body: JSON.stringify({ name }),
    });
  },

  /* -------------------------- schedules & webhooks ------------------------ */

  previewCron(input: { cron: string; timezone: string; count?: number }): Promise<CronPreviewDto> {
    return request<CronPreviewDto>('/schedules/preview', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  listSchedules(workflowId: string): Promise<ScheduleStatusDto[]> {
    return request<ScheduleStatusDto[]>(
      `/workflows/${encodeURIComponent(workflowId)}/schedules`,
    );
  },

  listWebhooks(workflowId: string): Promise<WebhookEndpointDto[]> {
    return request<WebhookEndpointDto[]>(
      `/workflows/${encodeURIComponent(workflowId)}/webhooks`,
    );
  },

  armWebhookTest(
    workflowId: string,
    nodeId: string,
  ): Promise<{ armed: true; expiresInSeconds: number }> {
    return request<{ armed: true; expiresInSeconds: number }>(
      `/workflows/${encodeURIComponent(workflowId)}/nodes/${encodeURIComponent(nodeId)}/webhook-test`,
      { method: 'POST' },
    );
  },

  /* ------------------------- organization & members ----------------------- */

  getOrganization(): Promise<OrganizationDto> {
    return request<OrganizationDto>('/organization');
  },

  updateOrganization(input: UpdateOrganizationInput): Promise<OrganizationDto> {
    return request<OrganizationDto>('/organization', {
      method: 'PATCH',
      body: JSON.stringify(input),
    });
  },

  listMembers(): Promise<MemberDto[]> {
    return request<MemberDto[]>('/organization/members');
  },

  inviteMember(input: InviteMemberInput): Promise<MemberDto> {
    return request<MemberDto>('/organization/members', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  updateMemberRole(userId: string, role: OrgRole): Promise<MemberDto> {
    return request<MemberDto>(`/organization/members/${encodeURIComponent(userId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ role }),
    });
  },

  removeMember(userId: string): Promise<void> {
    return request<void>(`/organization/members/${encodeURIComponent(userId)}`, {
      method: 'DELETE',
    });
  },

  /* ------------------------------- templates ------------------------------ */

  listTemplates(): Promise<WorkflowTemplate[]> {
    return request<WorkflowTemplate[]>('/templates');
  },

  instantiateTemplate(id: string, name?: string): Promise<WorkflowDto> {
    return request<WorkflowDto>(`/templates/${encodeURIComponent(id)}/instantiate`, {
      method: 'POST',
      body: JSON.stringify(name ? { name } : {}),
    });
  },

  /* ------------------------ workflow lifecycle extras --------------------- */

  deleteWorkflow(id: string): Promise<void> {
    return request<void>(`/workflows/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  duplicateWorkflow(id: string): Promise<WorkflowDto> {
    return request<WorkflowDto>(`/workflows/${encodeURIComponent(id)}/duplicate`, {
      method: 'POST',
    });
  },

  exportWorkflow(id: string): Promise<WorkflowExport> {
    return request<WorkflowExport>(`/workflows/${encodeURIComponent(id)}/export`);
  },

  importWorkflow(document: WorkflowExport): Promise<WorkflowDto> {
    return request<WorkflowDto>('/workflows/import', {
      method: 'POST',
      body: JSON.stringify(document),
    });
  },

  /* --------------------------------- auth --------------------------------- */

  register(input: RegisterInput): Promise<AuthSessionDto> {
    // Sign-up happens before a session exists, so this call carries no token.
    return request<AuthSessionDto>('/auth/register', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  /* -------------------------------- metrics -------------------------------- */

  /** Tenant-scoped execution numbers for the dashboard. */
  getMetricsSummary(windowMinutes = 60): Promise<MetricsSnapshot> {
    return request<MetricsSnapshot>(
      `/metrics/summary?windowMinutes=${encodeURIComponent(String(windowMinutes))}`,
    );
  },

  cancelWebhookTest(workflowId: string, nodeId: string): Promise<void> {
    return request<void>(
      `/workflows/${encodeURIComponent(workflowId)}/nodes/${encodeURIComponent(
        nodeId,
      )}/webhook-test/cancel`,
      { method: 'POST' },
    );
  },
};

export { API_URL };
