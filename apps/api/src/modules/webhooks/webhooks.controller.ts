import {
  All,
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  HttpCode,
  HttpStatus,
  Inject,
  Logger,
  MethodNotAllowedException,
  Param,
  PayloadTooLargeException,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import {
  API_ERROR_CODES,
  CREDENTIAL_TYPES,
  NODE_TYPES,
  TRIGGER_SOURCES,
  WEBHOOK_MODES,
  buildWebhookPayloadSchema,
  webhookTriggerConfigSchema,
  type WebhookAcceptedDto,
  type WebhookMode,
  type WebhookTriggerConfig,
  type WorkflowNode,
} from '@repo/shared';
import type { Request } from 'express';
import { z } from 'zod';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { AppConfigService } from '../../config/app-config.service';
import { CurrentAuth, type AuthContext } from '../auth/decorators/current-auth.decorator';
import { Public } from '../auth/decorators/public.decorator';
import { RequireCapability } from '../auth/decorators/roles.decorator';
import { CredentialEncryptionService } from '../credentials/credential-encryption.service';
import {
  CREDENTIAL_RESOLVER_FACTORY,
  type CredentialResolverFactory,
} from '../execution-engine/interfaces/credential-resolver.interface';
import { ExecutionLauncherService } from '../launcher/execution-launcher.service';
import { WorkflowsRepository } from '../workflows/workflows.repository';
import { WebhookTestRegistryService } from './webhook-test-registry.service';

const idPipe = new ZodValidationPipe(z.string().min(1).max(128));

const BODYLESS_METHODS = new Set(['GET', 'HEAD', 'DELETE']);

/**
 * Public webhook endpoints (§Phase 3).
 *
 * Two routes, one code path:
 *   POST/GET/... /webhook/:workflowId/:nodeId       production
 *   POST/GET/... /webhook-test/:workflowId/:nodeId  test — must be armed from the editor
 *
 * These are the only unauthenticated, internet-facing routes in the platform, so the
 * order of checks is deliberate: everything cheap and non-committal happens before an
 * execution is created — method, body size, arming, shared secret, then payload
 * validation. A caller that gets something wrong receives a specific 4xx rather than a
 * queued run that fails later.
 *
 * The response is 202 with the execution id: a webhook caller should not wait for a
 * workflow to finish, and the id is enough to follow the run.
 */
@Controller()
export class WebhooksController {
  private readonly logger = new Logger(WebhooksController.name);

  constructor(
    private readonly workflows: WorkflowsRepository,
    private readonly launcher: ExecutionLauncherService,
    private readonly testRegistry: WebhookTestRegistryService,
    private readonly config: AppConfigService,
    @Inject(CREDENTIAL_RESOLVER_FACTORY)
    private readonly credentialsFactory: CredentialResolverFactory,
  ) {}

  /** Editor-facing: arms the test URL and starts the "waiting" state. */
  @Post('workflows/:workflowId/nodes/:nodeId/webhook-test')
  @RequireCapability('RUN_WORKFLOW')
  async armTest(
    @CurrentAuth() auth: AuthContext,
    @Param('workflowId', idPipe) workflowId: string,
    @Param('nodeId', idPipe) nodeId: string,
  ): Promise<{ armed: true; expiresInSeconds: number }> {
    await this.findWebhookNode(workflowId, nodeId, auth.organizationId);
    const { expiresInSeconds } = await this.testRegistry.arm(workflowId, nodeId);
    return { armed: true, expiresInSeconds };
  }

  @Post('workflows/:workflowId/nodes/:nodeId/webhook-test/cancel')
  @RequireCapability('RUN_WORKFLOW')
  @HttpCode(HttpStatus.NO_CONTENT)
  async cancelTest(
    @Param('workflowId', idPipe) workflowId: string,
    @Param('nodeId', idPipe) nodeId: string,
  ): Promise<void> {
    await this.testRegistry.disarm(workflowId, nodeId);
  }

  @Public()
  @All('webhook/:workflowId/:nodeId')
  @HttpCode(HttpStatus.ACCEPTED)
  async production(
    @Param('workflowId', idPipe) workflowId: string,
    @Param('nodeId', idPipe) nodeId: string,
    @Req() request: Request,
    @Body() body: unknown,
    @Query() query: Record<string, string>,
  ): Promise<WebhookAcceptedDto> {
    return this.handle(WEBHOOK_MODES.PRODUCTION, workflowId, nodeId, request, body, query);
  }

  @Public()
  @All('webhook-test/:workflowId/:nodeId')
  @HttpCode(HttpStatus.ACCEPTED)
  async test(
    @Param('workflowId', idPipe) workflowId: string,
    @Param('nodeId', idPipe) nodeId: string,
    @Req() request: Request,
    @Body() body: unknown,
    @Query() query: Record<string, string>,
  ): Promise<WebhookAcceptedDto> {
    return this.handle(WEBHOOK_MODES.TEST, workflowId, nodeId, request, body, query);
  }

  private async handle(
    mode: WebhookMode,
    workflowId: string,
    nodeId: string,
    request: Request,
    body: unknown,
    query: Record<string, string>,
  ): Promise<WebhookAcceptedDto> {
    const { node, config, organizationId } = await this.findWebhookNode(workflowId, nodeId);

    const method = request.method.toUpperCase();
    if (method !== config.httpMethod) {
      throw new MethodNotAllowedException(
        `This webhook accepts ${config.httpMethod} requests`,
      );
    }

    this.assertBodySize(request);

    if (mode === WEBHOOK_MODES.TEST) {
      const armed = await this.testRegistry.consume(workflowId, nodeId);
      if (!armed) {
        throw new ConflictException({
          code: API_ERROR_CODES.WEBHOOK_NOT_ACTIVE,
          message:
            'This test URL is not armed. Open the workflow, select the trigger and press ' +
            '"Listen for test event" first.',
        });
      }
    }

    await this.assertSecret(request, config, node.data.label, organizationId);

    const payload = this.validatePayload(config, method, body, query);

    /*
     * Test mode still runs the workflow — seeing the payload without seeing what the
     * workflow does with it would only be half the answer. The capture is published
     * first so the editor shows the payload even if the launch is rejected.
     */
    let executionId: string | null = null;
    try {
      const execution = await this.launcher.launch({
        workflowId,
        // The workflow row establishes the tenant: a public caller has no session, so
        // nothing about the organization may come from the request.
        organizationId,
        input: payload,
        source: TRIGGER_SOURCES.WEBHOOK,
        triggerNodeId: nodeId,
      });
      executionId = execution.id;
    } finally {
      if (mode === WEBHOOK_MODES.TEST) {
        await this.testRegistry.publishCapture({ workflowId, nodeId, payload, executionId });
      }
    }

    this.logger.log(
      `Webhook (${mode}) ${workflowId}/${nodeId} accepted -> execution ${executionId ?? 'none'}`,
    );

    return { accepted: true, executionId, mode };
  }

  private async findWebhookNode(
    workflowId: string,
    nodeId: string,
    /** Provided by the authenticated arm/cancel routes; omitted by the public ones. */
    organizationId?: string,
  ): Promise<{ node: WorkflowNode; config: WebhookTriggerConfig; organizationId: string }> {
    const workflow = organizationId
      ? await this.workflows.findByIdOrThrow(workflowId, organizationId)
      : await this.workflows.findByIdUnscoped(workflowId);
    const { nodes } = this.workflows.parseGraph(workflow);

    const node = nodes.find((candidate) => candidate.id === nodeId);
    if (!node || node.type !== NODE_TYPES.WEBHOOK_TRIGGER) {
      // Deliberately the same shape as a missing workflow: a probe should not be able
      // to enumerate which node ids exist.
      throw new BadRequestException('No webhook trigger exists at this address');
    }

    const parsed = webhookTriggerConfigSchema.safeParse(node.data.config ?? {});
    if (!parsed.success) {
      throw new BadRequestException('The webhook trigger is not configured correctly');
    }

    return { node, config: parsed.data, organizationId: workflow.organizationId };
  }

  private assertBodySize(request: Request): void {
    const header = request.headers['content-length'];
    if (typeof header !== 'string') return;

    const length = Number.parseInt(header, 10);
    if (Number.isNaN(length)) return;

    if (length > this.config.webhook.maxBodyBytes) {
      throw new PayloadTooLargeException(
        `The payload exceeds ${this.config.webhook.maxBodyBytes} bytes`,
      );
    }
  }

  /**
   * Optional shared-secret check against an httpHeaderAuth credential.
   *
   * The comparison is constant-time, and the failure message never says whether the
   * header was missing or merely wrong.
   */
  private async assertSecret(
    request: Request,
    config: WebhookTriggerConfig,
    nodeLabel: string,
    organizationId: string,
  ): Promise<void> {
    if (config.secretCredentialId === null) return;

    let expected: Record<string, string>;
    try {
      expected = await this.credentialsFactory
        .forOrganization(organizationId)
        .resolve(config.secretCredentialId, [CREDENTIAL_TYPES.HTTP_HEADER_AUTH]);
    } catch (error) {
      // A misconfigured guard must fail closed, never open.
      this.logger.error(
        `Webhook secret for "${nodeLabel}" could not be resolved: ${
          error instanceof Error ? error.message : 'unknown error'
        }`,
      );
      throw new ForbiddenException('This webhook is not accepting requests');
    }

    const headerName = expected.headerName?.toLowerCase();
    const headerValue = expected.headerValue;
    if (!headerName || headerValue === undefined) {
      throw new ForbiddenException('This webhook is not accepting requests');
    }

    const received = request.headers[headerName];
    const provided = Array.isArray(received) ? received[0] : received;

    if (
      typeof provided !== 'string' ||
      !CredentialEncryptionService.safeEquals(provided, headerValue)
    ) {
      throw new ForbiddenException('Invalid or missing webhook secret');
    }
  }

  /**
   * Builds the runtime input. GET/DELETE take the query string, everything else the
   * JSON body, then both go through the Zod schema derived from the node's configured
   * fields — so a malformed call is the caller's 400, not a failed execution.
   */
  private validatePayload(
    config: WebhookTriggerConfig,
    method: string,
    body: unknown,
    query: Record<string, string>,
  ): Record<string, unknown> {
    const raw: unknown = BODYLESS_METHODS.has(method) ? query : (body ?? {});

    if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
      throw new BadRequestException({
        code: API_ERROR_CODES.WEBHOOK_PAYLOAD_INVALID,
        message: 'The payload must be a JSON object',
      });
    }

    const schema = buildWebhookPayloadSchema(config);
    const parsed = schema.safeParse(raw);

    if (!parsed.success) {
      throw new BadRequestException({
        code: API_ERROR_CODES.WEBHOOK_PAYLOAD_INVALID,
        message: 'The payload does not match this webhook\'s expected fields',
        details: parsed.error.issues.map((issue) => ({
          path: issue.path.join('.') || '(root)',
          message: issue.message,
        })),
      });
    }

    return parsed.data;
  }
}
