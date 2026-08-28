import { Injectable } from '@nestjs/common';
import {
  NODE_TYPES,
  createNodeData,
  type AiModelConfig,
  type NodeExecutionResult,
} from '@repo/shared';
import { AnthropicProviderService } from '../ai/anthropic-provider.service';
import { NodeExecutionError } from '../errors/node-execution.error';
import type { INodeExecutor, NodeExecutionContext } from '../interfaces/node-executor.interface';

/**
 * Prompts a Claude model.
 *
 * This is the node the AI email agents in the roadmap are built from: "AI Email
 * Writer", "AI Email Classifier" and "AI Reply Classifier" are all this executor
 * with a different system prompt, so they need no new engine capability — only new
 * config presets.
 *
 * Both `system` and `prompt` support expressions, which is what lets a prompt be
 * assembled from upstream node output.
 */
@Injectable()
export class AiModelExecutor implements INodeExecutor<AiModelConfig> {
  readonly type = NODE_TYPES.AI_MODEL;

  constructor(private readonly provider: AnthropicProviderService) {}

  async execute(context: NodeExecutionContext<AiModelConfig>): Promise<NodeExecutionResult> {
    const config = context.node.data.config;

    const prompt = context.expressions.resolveString(config.prompt).trim();
    if (prompt.length === 0) {
      throw new NodeExecutionError('Prompt is empty after resolving expressions', {
        code: 'AI_PROMPT_EMPTY',
      });
    }
    const system = context.expressions.resolveString(config.system);

    context.logger.info(`Prompting ${config.model}`, {
      effort: config.effort,
      maxTokens: config.maxTokens,
      promptChars: prompt.length,
    });

    const result = await this.provider.complete({
      model: config.model,
      system,
      prompt,
      maxTokens: config.maxTokens,
      effort: config.effort,
      thinking: config.thinking,
      ...(context.signal ? { signal: context.signal } : {}),
    });

    context.logger.info('Model replied', {
      model: result.model,
      inputTokens: result.usage.inputTokens,
      outputTokens: result.usage.outputTokens,
    });

    const json: Record<string, unknown> = {
      text: result.text,
      model: result.model,
      stopReason: result.stopReason,
      usage: result.usage,
    };

    if (config.parseJsonResponse) {
      json.data = parseJsonReply(result.text);
    }

    return { output: createNodeData(json) };
  }
}

/**
 * Models often wrap JSON in prose or a fenced block. Stripping a fence is a small,
 * predictable accommodation; anything beyond that is a prompt problem, not
 * something to paper over silently.
 */
function parseJsonReply(text: string): unknown {
  const fenced = /^\s*```(?:json)?\s*([\s\S]*?)\s*```\s*$/.exec(text);
  const candidate = (fenced?.[1] ?? text).trim();

  try {
    return JSON.parse(candidate) as unknown;
  } catch (error) {
    throw new NodeExecutionError(
      `"Parse JSON response" is on but the model did not return valid JSON: ${
        error instanceof Error ? error.message : 'parse error'
      }`,
      { code: 'AI_RESPONSE_NOT_JSON', retryable: false },
    );
  }
}
