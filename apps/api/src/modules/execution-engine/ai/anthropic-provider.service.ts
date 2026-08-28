import { Injectable, Logger } from '@nestjs/common';
import Anthropic from '@anthropic-ai/sdk';
import type { AiModelId } from '@repo/shared';
import { AppConfigService } from '../../../config/app-config.service';
import { NodeExecutionError } from '../errors/node-execution.error';

export interface AiCompletionRequest {
  model: AiModelId;
  system: string;
  prompt: string;
  maxTokens: number;
  effort: 'low' | 'medium' | 'high' | 'xhigh' | 'max';
  thinking: boolean;
  signal?: AbortSignal;
}

export interface AiCompletionResult {
  text: string;
  model: string;
  stopReason: string | null;
  usage: { inputTokens: number; outputTokens: number };
}

/**
 * Wraps the Anthropic SDK for the AI Model node.
 *
 * Credential boundary: the key comes from the server environment
 * (`ANTHROPIC_API_KEY`) — a *platform* credential. It is never part of a node's
 * configuration, never persisted with a workflow, and never sent to the browser.
 * Per-user AI credentials go through the Phase 3 credential store instead, at which
 * point this service takes a resolved key as an argument rather than reading env.
 *
 * Request-shape notes (they are deliberate, not omissions):
 *  - adaptive thinking (`{ type: 'adaptive' }`) — fixed thinking budgets are not
 *    supported on these models;
 *  - depth is controlled with `output_config.effort`;
 *  - NO temperature / top_p / top_k — sampling parameters are rejected with a 400
 *    on the Claude 5 family, which is why the node config has no such field;
 *  - server-side refusal fallbacks are enabled for the models that support them, so
 *    a policy decline is rescued in the same call instead of failing the workflow.
 */
@Injectable()
export class AnthropicProviderService {
  private readonly logger = new Logger(AnthropicProviderService.name);
  private client: Anthropic | undefined;

  /** Models for which the server-side fallback beta may be sent. */
  private static readonly SUPPORTS_SERVER_FALLBACK: ReadonlySet<string> = new Set([
    'claude-opus-5',
  ]);

  private static readonly FALLBACK_BETA = 'server-side-fallback-2026-07-01';

  constructor(private readonly config: AppConfigService) {}

  get isConfigured(): boolean {
    return this.config.anthropicApiKey !== undefined;
  }

  async complete(request: AiCompletionRequest): Promise<AiCompletionResult> {
    const apiKey = this.config.anthropicApiKey;
    if (!apiKey) {
      throw new NodeExecutionError(
        'The AI Model node needs ANTHROPIC_API_KEY to be set on the server.',
        { code: 'AI_PROVIDER_NOT_CONFIGURED' },
      );
    }

    if (!this.client) {
      this.client = new Anthropic({ apiKey, maxRetries: 2 });
    }

    const maxTokens = Math.min(request.maxTokens, this.config.aiNodeMaxTokensCeiling);
    const useFallbacks = AnthropicProviderService.SUPPORTS_SERVER_FALLBACK.has(request.model);

    try {
      const response = await this.client.beta.messages.create(
        {
          model: request.model,
          max_tokens: maxTokens,
          ...(request.system.length > 0 ? { system: request.system } : {}),
          messages: [{ role: 'user', content: request.prompt }],
          thinking: request.thinking
            ? { type: 'adaptive', display: 'omitted' }
            : { type: 'disabled' },
          output_config: { effort: request.effort },
          ...(useFallbacks
            ? {
                betas: [AnthropicProviderService.FALLBACK_BETA],
                fallbacks: 'default' as const,
              }
            : {}),
        },
        request.signal ? { signal: request.signal } : {},
      );

      if (response.stop_reason === 'refusal') {
        const category = response.stop_details?.category ?? 'unspecified';
        throw new NodeExecutionError(
          `The model declined this request (category: ${category}). Rephrase the prompt.`,
          { code: 'AI_REFUSAL', retryable: false },
        );
      }

      // content is a discriminated union: narrow before reading `.text`.
      const text = response.content
        .filter((block): block is Anthropic.Beta.BetaTextBlock => block.type === 'text')
        .map((block) => block.text)
        .join('')
        .trim();

      if (text.length === 0) {
        throw new NodeExecutionError(
          `The model returned no text (stop reason: ${response.stop_reason ?? 'unknown'}). ` +
            'Try raising Max tokens.',
          { code: 'AI_EMPTY_RESPONSE', retryable: false },
        );
      }

      return {
        text,
        model: response.model,
        stopReason: response.stop_reason,
        usage: {
          inputTokens: response.usage.input_tokens,
          outputTokens: response.usage.output_tokens,
        },
      };
    } catch (error) {
      throw this.toNodeError(error);
    }
  }

  /**
   * Maps SDK errors onto the engine's error model, deciding retryability here so the
   * executor does not have to know the provider's failure taxonomy.
   */
  private toNodeError(error: unknown): NodeExecutionError {
    if (error instanceof NodeExecutionError) return error;

    if (error instanceof Anthropic.RateLimitError) {
      return new NodeExecutionError('Anthropic rate limit reached', {
        code: 'AI_RATE_LIMITED',
        retryable: true,
        cause: error,
      });
    }

    if (error instanceof Anthropic.AuthenticationError) {
      return new NodeExecutionError('ANTHROPIC_API_KEY was rejected by the API', {
        code: 'AI_AUTH_FAILED',
        retryable: false,
        cause: error,
      });
    }

    if (error instanceof Anthropic.BadRequestError) {
      // The message is the API's own validation text; it contains no credentials.
      return new NodeExecutionError(`Anthropic rejected the request: ${error.message}`, {
        code: 'AI_BAD_REQUEST',
        retryable: false,
        cause: error,
      });
    }

    if (error instanceof Anthropic.APIConnectionError) {
      return new NodeExecutionError('Could not reach the Anthropic API', {
        code: 'AI_CONNECTION_FAILED',
        retryable: true,
        cause: error,
      });
    }

    if (error instanceof Anthropic.APIError) {
      const status = error.status ?? 0;
      return new NodeExecutionError(`Anthropic API error ${status}: ${error.message}`, {
        code: 'AI_API_ERROR',
        retryable: status === 408 || status === 409 || status === 429 || status >= 500,
        cause: error,
      });
    }

    if (error instanceof Error && error.name === 'AbortError') {
      return new NodeExecutionError('The AI request was aborted', {
        code: 'AI_ABORTED',
        retryable: true,
        cause: error,
      });
    }

    this.logger.warn(`Unclassified AI provider error: ${String(error)}`);
    return new NodeExecutionError('The AI request failed', {
      code: 'AI_UNKNOWN_ERROR',
      retryable: false,
      cause: error,
    });
  }
}
