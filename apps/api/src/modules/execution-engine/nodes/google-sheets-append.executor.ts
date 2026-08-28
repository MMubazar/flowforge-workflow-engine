import { Injectable } from '@nestjs/common';
import {
  NODE_TYPES,
  createNodeData,
  type GoogleSheetsAppendRowConfig,
  type NodeExecutionResult,
} from '@repo/shared';
import { NodeExecutionError } from '../errors/node-execution.error';
import { GoogleApiService } from '../google/google-api.service';
import type { INodeExecutor, NodeExecutionContext } from '../interfaces/node-executor.interface';

const SHEETS_BASE_URL = 'https://sheets.googleapis.com/v4/spreadsheets';

/**
 * Appends one row to a spreadsheet.
 *
 * The configured rows are positional: the editor shows a label per column purely
 * for readability, while the API receives the values in order. Every value supports
 * expressions, so a row can be assembled from any upstream node.
 */
@Injectable()
export class GoogleSheetsAppendRowExecutor
  implements INodeExecutor<GoogleSheetsAppendRowConfig>
{
  readonly type = NODE_TYPES.GOOGLE_SHEETS_APPEND_ROW;

  constructor(private readonly google: GoogleApiService) {}

  async execute(
    context: NodeExecutionContext<GoogleSheetsAppendRowConfig>,
  ): Promise<NodeExecutionResult> {
    const config = context.node.data.config;

    const accessToken = await this.google.resolveAccessToken(
      context.credentials,
      config.credentialId,
      context.node.data.label,
    );

    if (config.values.length === 0) {
      throw new NodeExecutionError('Add at least one column value to append a row', {
        code: 'SHEETS_NO_VALUES',
      });
    }

    const spreadsheetId = context.expressions.resolveString(config.spreadsheetId).trim();
    if (spreadsheetId.length === 0) {
      throw new NodeExecutionError('Spreadsheet ID is empty after resolving expressions', {
        code: 'SHEETS_NO_SPREADSHEET',
      });
    }

    const sheetName = context.expressions.resolveString(config.sheetName).trim() || 'Sheet1';
    const row = config.values.map((cell) => context.expressions.resolveString(cell.value));

    const url =
      `${SHEETS_BASE_URL}/${encodeURIComponent(spreadsheetId)}/values/` +
      `${encodeURIComponent(buildRange(sheetName))}:append` +
      `?valueInputOption=${config.valueInputOption}&insertDataOption=INSERT_ROWS`;

    context.logger.info('Appending row', { sheetName, columns: row.length });

    const response = await this.google.request({
      method: 'POST',
      url,
      accessToken,
      body: { values: [row] },
      timeoutMs: context.node.data.runtime.timeoutMs,
      ...(context.signal ? { signal: context.signal } : {}),
    });

    const updates = asRecord(asRecord(response).updates);
    return {
      output: createNodeData({
        spreadsheetId,
        sheetName,
        updatedRange: typeof updates.updatedRange === 'string' ? updates.updatedRange : null,
        updatedRows: typeof updates.updatedRows === 'number' ? updates.updatedRows : 0,
        values: row,
      }),
    };
  }
}

/**
 * A1 range for the append. Sheet names containing spaces or quotes must be quoted,
 * with embedded single quotes doubled — otherwise the API reads the name as a range.
 */
function buildRange(sheetName: string): string {
  const needsQuoting = /[^A-Za-z0-9_]/.test(sheetName);
  const name = needsQuoting ? `'${sheetName.replace(/'/g, "''")}'` : sheetName;
  return `${name}!A1`;
}

function asRecord(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}
