import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import {
  CREDENTIAL_TYPE_VALUES,
  createCredentialSchema,
  credentialIdParamSchema,
  startGoogleOAuthSchema,
  updateCredentialSchema,
  type CreateCredentialInput,
  type CredentialSummaryDto,
  type CredentialType,
  type StartGoogleOAuthInput,
  type UpdateCredentialInput,
} from '@repo/shared';
import type { Response } from 'express';
import { z } from 'zod';
import { ZodValidationPipe, zodBody } from '../../common/pipes/zod-validation.pipe';
import { AppConfigService } from '../../config/app-config.service';
import { CurrentAuth, type AuthContext } from '../auth/decorators/current-auth.decorator';
import { Public } from '../auth/decorators/public.decorator';
import { RequireCapability } from '../auth/decorators/roles.decorator';
import { CredentialsService } from './credentials.service';
import { GoogleOAuthService } from './google-oauth.service';

const idParamPipe = new ZodValidationPipe(credentialIdParamSchema.shape.id);
const listQueryPipe = new ZodValidationPipe(
  z.object({ type: z.enum(CREDENTIAL_TYPE_VALUES).optional() }),
);
const callbackQueryPipe = new ZodValidationPipe(
  z.object({
    code: z.string().min(1).optional(),
    state: z.string().min(1).optional(),
    error: z.string().optional(),
  }),
);

/**
 * Credential management.
 *
 * Note what is absent: there is no endpoint that returns credential data. Every
 * response here is a CredentialSummaryDto (metadata + a non-secret label), which is
 * the whole point of §32 "never expose decrypted credentials to the frontend".
 */
@Controller('credentials')
export class CredentialsController {
  constructor(
    private readonly credentials: CredentialsService,
    private readonly google: GoogleOAuthService,
    private readonly config: AppConfigService,
  ) {}

  @Get()
  async list(
    @CurrentAuth() auth: AuthContext,
    @Query(listQueryPipe) query: { type?: CredentialType },
  ): Promise<CredentialSummaryDto[]> {
    return this.credentials.list(auth.organizationId, query.type);
  }

  /** Lets the UI explain *why* credentials are unavailable instead of failing blankly. */
  @Get('status')
  status(): { encryptionConfigured: boolean; googleConfigured: boolean } {
    return {
      encryptionConfigured: this.credentials.isConfigured,
      googleConfigured: this.google.isConfigured,
    };
  }

  @Post()
  @RequireCapability('MANAGE_CREDENTIALS')
  async create(
    @CurrentAuth() auth: AuthContext,
    @Body(zodBody(createCredentialSchema)) body: CreateCredentialInput,
  ): Promise<CredentialSummaryDto> {
    return this.credentials.create({
      organizationId: auth.organizationId,
      name: body.name,
      type: body.type,
      data: body.data,
    });
  }

  @Get(':id')
  async findOne(
    @CurrentAuth() auth: AuthContext,
    @Param('id', idParamPipe) id: string,
  ): Promise<CredentialSummaryDto> {
    return this.credentials.findOne(id, auth.organizationId);
  }

  @Patch(':id')
  @RequireCapability('MANAGE_CREDENTIALS')
  async update(
    @CurrentAuth() auth: AuthContext,
    @Param('id', idParamPipe) id: string,
    @Body(zodBody(updateCredentialSchema)) body: UpdateCredentialInput,
  ): Promise<CredentialSummaryDto> {
    return this.credentials.update(id, auth.organizationId, body);
  }

  @Delete(':id')
  @RequireCapability('MANAGE_CREDENTIALS')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(
    @CurrentAuth() auth: AuthContext,
    @Param('id', idParamPipe) id: string,
  ): Promise<void> {
    await this.credentials.remove(id, auth.organizationId);
  }

  /**
   * Step 1 of the Google flow: the browser is handed a URL to Google, never a token.
   */
  @Post('google/authorize')
  @RequireCapability('MANAGE_CREDENTIALS')
  async authorizeGoogle(
    @CurrentAuth() auth: AuthContext,
    @Body(zodBody(startGoogleOAuthSchema)) body: StartGoogleOAuthInput,
  ): Promise<{ authorizeUrl: string }> {
    const { authorizeUrl } = await this.google.buildAuthorizeUrl(
      auth.organizationId,
      body.name,
    );
    return { authorizeUrl };
  }

  /**
   * Step 2: Google redirects the *browser* here. Because this is a browser navigation
   * rather than an API call, it responds with a redirect back to the app instead of
   * JSON — carrying only a result flag, never any token material in the URL.
   */
  /**
   * Google redirects the *browser* here, so it cannot carry an Authorization header —
   * hence `@Public()`. The organization is not taken from the request: it was stored
   * server-side with the single-use `state` when the flow started.
   */
  @Public()
  @Get('google/callback')
  async googleCallback(
    @Query(callbackQueryPipe) query: { code?: string; state?: string; error?: string },
    @Res() response: Response,
  ): Promise<void> {
    const target = new URL('/credentials', this.config.webAppUrl);

    if (query.error) {
      target.searchParams.set('google', 'denied');
      response.redirect(target.toString());
      return;
    }

    if (!query.code || !query.state) {
      target.searchParams.set('google', 'invalid');
      response.redirect(target.toString());
      return;
    }

    try {
      const credential = await this.google.handleCallback(query.code, query.state);
      target.searchParams.set('google', 'connected');
      target.searchParams.set('credentialId', credential.id);
    } catch (error) {
      target.searchParams.set('google', 'failed');
      target.searchParams.set(
        'reason',
        error instanceof Error ? error.message.slice(0, 300) : 'unknown error',
      );
    }

    response.redirect(target.toString());
  }
}
