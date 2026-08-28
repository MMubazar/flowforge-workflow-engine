import { Injectable } from '@nestjs/common';
import {
  NODE_TYPES,
  createNodeData,
  type GmailSendMessageConfig,
  type NodeExecutionResult,
} from '@repo/shared';
import { NodeExecutionError } from '../errors/node-execution.error';
import { GoogleApiService } from '../google/google-api.service';
import type { INodeExecutor, NodeExecutionContext } from '../interfaces/node-executor.interface';

const GMAIL_SEND_URL = 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send';

/**
 * Sends an email through the Gmail API.
 *
 * Every field supports expressions, which is what makes
 * "AI Email Writer -> Gmail Send" work without any glue node.
 *
 * Credentials: the OAuth access token is resolved by credential id at execution
 * time and lives only in this call stack. Phase 2 has no credential store, so the
 * node fails with a readable message until Phase 3 provides one — the integration
 * logic below is complete and unchanged by that switch.
 */
@Injectable()
export class GmailSendExecutor implements INodeExecutor<GmailSendMessageConfig> {
  readonly type = NODE_TYPES.GMAIL_SEND_MESSAGE;

  constructor(private readonly google: GoogleApiService) {}

  async execute(
    context: NodeExecutionContext<GmailSendMessageConfig>,
  ): Promise<NodeExecutionResult> {
    const config = context.node.data.config;
    const label = context.node.data.label;

    const accessToken = await this.google.resolveAccessToken(
      context.credentials,
      config.credentialId,
      label,
    );

    const to = context.expressions.resolveString(config.to).trim();
    if (to.length === 0) {
      throw new NodeExecutionError('Recipient is empty after resolving expressions', {
        code: 'GMAIL_NO_RECIPIENT',
      });
    }

    const message = buildMimeMessage({
      to,
      cc: context.expressions.resolveString(config.cc).trim(),
      bcc: context.expressions.resolveString(config.bcc).trim(),
      subject: context.expressions.resolveString(config.subject),
      body: context.expressions.resolveString(config.body),
      bodyType: config.bodyType,
      replyToMessageId: context.expressions.resolveString(config.replyToMessageId).trim(),
    });

    // Recipients are logged (they are workflow data, not secrets); the body is not.
    context.logger.info('Sending email', { to, bodyType: config.bodyType });

    const threadId = context.expressions.resolveString(config.threadId).trim();
    const response = await this.google.request({
      method: 'POST',
      url: GMAIL_SEND_URL,
      accessToken,
      body: {
        raw: base64UrlEncode(message),
        ...(threadId.length > 0 ? { threadId } : {}),
      },
      timeoutMs: context.node.data.runtime.timeoutMs,
      ...(context.signal ? { signal: context.signal } : {}),
    });

    const sent = asRecord(response);
    return {
      output: createNodeData({
        messageId: typeof sent.id === 'string' ? sent.id : null,
        threadId: typeof sent.threadId === 'string' ? sent.threadId : null,
        to,
      }),
    };
  }
}

interface MimeParts {
  to: string;
  cc: string;
  bcc: string;
  subject: string;
  body: string;
  bodyType: 'text' | 'html';
  replyToMessageId: string;
}

/** Minimal RFC 5322 message. Gmail fills in From/Date for the authenticated user. */
function buildMimeMessage(parts: MimeParts): string {
  const headers: string[] = [`To: ${parts.to}`];

  if (parts.cc.length > 0) headers.push(`Cc: ${parts.cc}`);
  if (parts.bcc.length > 0) headers.push(`Bcc: ${parts.bcc}`);
  headers.push(`Subject: ${encodeHeaderValue(parts.subject)}`);

  if (parts.replyToMessageId.length > 0) {
    // Gmail threads on these headers; threadId alone is not enough for a true reply.
    headers.push(`In-Reply-To: ${parts.replyToMessageId}`);
    headers.push(`References: ${parts.replyToMessageId}`);
  }

  headers.push('MIME-Version: 1.0');
  headers.push(
    `Content-Type: ${parts.bodyType === 'html' ? 'text/html' : 'text/plain'}; charset="UTF-8"`,
  );
  headers.push('Content-Transfer-Encoding: 8bit');

  return `${headers.join('\r\n')}\r\n\r\n${parts.body}`;
}

/** RFC 2047 encoding, needed as soon as a subject contains non-ASCII characters. */
function encodeHeaderValue(value: string): string {
  if (/^[\x20-\x7E]*$/.test(value)) return value;
  return `=?UTF-8?B?${Buffer.from(value, 'utf8').toString('base64')}?=`;
}

function base64UrlEncode(value: string): string {
  return Buffer.from(value, 'utf8').toString('base64url');
}

function asRecord(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}
