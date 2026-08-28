import { EXPRESSION_PATTERN, FULL_EXPRESSION_PATTERN, containsExpression } from '../expressions';
import type { KeyValueRow } from '../schemas/primitives';
import type { NodeData } from '../types/common';

/**
 * The Phase 1 expression engine, as a pure function.
 *
 * It lived in the API until Phase 4, when the editor needed a **live resolved preview**
 * of `{{ ... }}` values. Duplicating the parser in the browser would have guaranteed the
 * two drifting apart, so it moved here instead: the API's ExpressionResolverService is
 * now a thin Nest wrapper around exactly this code, and the preview the user sees is
 * produced by the same tokenizer that will run on the server.
 *
 * Supported, and nothing else:
 *   {{ $node["Node Name"].json.field }}
 *   {{ $node["Node Name"].json.user.email }}
 *   {{ $node["Node Name"].json.items[0].id }}
 *   Hello {{ $node["Node Name"].json.name }}      (string interpolation)
 *
 * There is no `eval`, no `new Function`, no VM and no arbitrary JavaScript: the
 * expression is tokenized into a node reference plus a property path, and the path is
 * walked over already-produced node output.
 */

export interface ExpressionScope {
  byName: Map<string, NodeData>;
  byId: Map<string, NodeData>;
  /** Names of nodes that have produced data, for readable error messages. */
  availableNames: string[];
}

export class ExpressionResolutionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ExpressionResolutionError';
  }
}

/** `$node["Name"]` or `$node['Name']`, followed by the property path. */
const NODE_REFERENCE_PATTERN = /^\$node\s*\[\s*(?:"([^"]*)"|'([^']*)')\s*\]([\s\S]*)$/;

const IDENTIFIER_CHAR = /[A-Za-z0-9_$]/;

type PathToken = string | number;

export function createExpressionScope(
  entries: Array<{ id: string; name: string; data: NodeData }>,
): ExpressionScope {
  const byName = new Map<string, NodeData>();
  const byId = new Map<string, NodeData>();
  const availableNames: string[] = [];

  for (const entry of entries) {
    byName.set(entry.name, entry.data);
    byId.set(entry.id, entry.data);
    availableNames.push(entry.name);
  }

  return { byName, byId, availableNames };
}

/**
 * Resolves a value. When the whole string is a single expression the referenced value is
 * returned with its original type (a number stays a number); otherwise the expressions
 * are interpolated into the surrounding string.
 */
export function resolveExpression(value: unknown, scope: ExpressionScope): unknown {
  if (typeof value !== 'string') return value;

  const fullMatch = FULL_EXPRESSION_PATTERN.exec(value);
  if (fullMatch?.[1] !== undefined) {
    return evaluate(fullMatch[1], scope);
  }

  if (!containsExpression(value)) return value;

  return value.replace(EXPRESSION_PATTERN, (_match: string, expression: string) =>
    stringify(evaluate(expression, scope)),
  );
}

export function resolveExpressionToString(value: string, scope: ExpressionScope): string {
  return stringify(resolveExpression(value, scope));
}

export function resolveExpressionRows(
  rows: KeyValueRow[],
  scope: ExpressionScope,
): Record<string, unknown> {
  const output: Record<string, unknown> = {};
  for (const row of rows) {
    output[row.key] = resolveExpression(row.value, scope);
  }
  return output;
}

/** For the editor's preview: never throws, reports the problem instead. */
export function tryResolveExpression(
  value: string,
  scope: ExpressionScope,
): { ok: true; value: unknown } | { ok: false; error: string } {
  try {
    return { ok: true, value: resolveExpression(value, scope) };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : 'Could not resolve the expression',
    };
  }
}

function evaluate(rawExpression: string, scope: ExpressionScope): unknown {
  const expression = rawExpression.trim();

  if (expression.length === 0) {
    throw new ExpressionResolutionError('Empty expression: "{{ }}" has nothing to resolve');
  }

  const match = NODE_REFERENCE_PATTERN.exec(expression);
  if (!match) {
    throw new ExpressionResolutionError(
      `Unsupported expression "{{ ${expression} }}". Only ` +
        '{{ $node["Node Name"].json.path }} is supported.',
    );
  }

  const nodeName = match[1] ?? match[2] ?? '';
  const rawPath = match[3] ?? '';

  const data = scope.byName.get(nodeName) ?? scope.byId.get(nodeName);
  if (!data) {
    const available =
      scope.availableNames.length > 0
        ? scope.availableNames.map((name) => `"${name}"`).join(', ')
        : '(no upstream node has produced data yet)';
    throw new ExpressionResolutionError(
      `Unknown node reference "${nodeName}" in {{ ${expression} }}. Available nodes: ${available}`,
    );
  }

  const tokens = parsePath(rawPath, expression);
  if (tokens[0] !== 'json') {
    throw new ExpressionResolutionError(
      `Expression "{{ ${expression} }}" must access node data through ".json" ` +
        `(for example {{ $node["${nodeName}"].json.email }})`,
    );
  }

  return readPath(data.json, tokens.slice(1), nodeName, expression);
}

/** Tokenizes `.json.user.email` / `.json.items[0]["id"]` into path segments. */
function parsePath(rawPath: string, expression: string): PathToken[] {
  const path = rawPath.trim();
  const tokens: PathToken[] = [];
  let index = 0;

  while (index < path.length) {
    const char = path[index];

    if (char === '.') {
      index += 1;
      const start = index;
      while (index < path.length && IDENTIFIER_CHAR.test(path[index] as string)) {
        index += 1;
      }
      if (index === start) {
        throw new ExpressionResolutionError(
          `Invalid property path in "{{ ${expression} }}": expected a property name after "."`,
        );
      }
      tokens.push(path.slice(start, index));
      continue;
    }

    if (char === '[') {
      index += 1;
      const quote = path[index];

      if (quote === '"' || quote === "'") {
        index += 1;
        const start = index;
        while (index < path.length && path[index] !== quote) {
          index += 1;
        }
        if (index >= path.length) {
          throw new ExpressionResolutionError(
            `Invalid property path in "{{ ${expression} }}": unterminated quoted key`,
          );
        }
        tokens.push(path.slice(start, index));
        index += 1;
      } else {
        const start = index;
        while (index < path.length && path[index] !== ']') {
          index += 1;
        }
        const digits = path.slice(start, index).trim();
        if (!/^\d+$/.test(digits)) {
          throw new ExpressionResolutionError(
            `Invalid array index "[${digits}]" in "{{ ${expression} }}": only numeric ` +
              'indexes or quoted keys are supported',
          );
        }
        tokens.push(Number(digits));
      }

      if (path[index] !== ']') {
        throw new ExpressionResolutionError(
          `Invalid property path in "{{ ${expression} }}": missing "]"`,
        );
      }
      index += 1;
      continue;
    }

    throw new ExpressionResolutionError(
      `Unexpected character "${char}" in "{{ ${expression} }}" at position ${index}`,
    );
  }

  if (tokens.length === 0) {
    throw new ExpressionResolutionError(
      `Expression "{{ ${expression} }}" is missing a property path (expected ".json...")`,
    );
  }

  return tokens;
}

function readPath(
  root: Record<string, unknown>,
  tokens: PathToken[],
  nodeName: string,
  expression: string,
): unknown {
  let current: unknown = root;
  const walked: PathToken[] = [];

  for (const token of tokens) {
    walked.push(token);

    if (current === null || current === undefined) {
      throw new ExpressionResolutionError(
        `Cannot read "${formatPath(walked)}" from node "${nodeName}": ` +
          `"${formatPath(walked.slice(0, -1))}" is ${current === null ? 'null' : 'undefined'}`,
      );
    }

    if (typeof token === 'number') {
      if (!Array.isArray(current)) {
        throw new ExpressionResolutionError(
          `Cannot read index [${token}] from node "${nodeName}": ` +
            `"${formatPath(walked.slice(0, -1))}" is not an array`,
        );
      }
      if (token >= current.length) {
        throw new ExpressionResolutionError(
          `Index [${token}] is out of range on "${formatPath(walked.slice(0, -1))}" ` +
            `of node "${nodeName}" (length ${current.length})`,
        );
      }
      current = current[token];
      continue;
    }

    if (typeof current !== 'object' || Array.isArray(current)) {
      throw new ExpressionResolutionError(
        `Cannot read "${token}" from node "${nodeName}": ` +
          `"${formatPath(walked.slice(0, -1))}" is not an object`,
      );
    }

    const record = current as Record<string, unknown>;
    if (!Object.prototype.hasOwnProperty.call(record, token)) {
      const keys = Object.keys(record);
      const hint =
        keys.length > 0 ? `available keys: ${keys.map((k) => `"${k}"`).join(', ')}` : 'it is empty';
      throw new ExpressionResolutionError(
        `Node "${nodeName}" has no value at "${formatPath(walked)}" ` +
          `(from {{ ${expression} }}); ${hint}`,
      );
    }
    current = record[token];
  }

  return current;
}

/** String coercion used for interpolation. Objects become compact JSON. */
function stringify(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  try {
    return JSON.stringify(value) ?? '';
  } catch {
    return String(value);
  }
}

function formatPath(tokens: PathToken[]): string {
  if (tokens.length === 0) return 'json';
  return `json${tokens
    .map((token) => (typeof token === 'number' ? `[${token}]` : `.${token}`))
    .join('')}`;
}
