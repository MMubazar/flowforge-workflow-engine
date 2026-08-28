/**
 * Shared knowledge about the Phase 1 expression syntax.
 *
 * The resolver itself lives in the API (it needs execution state), but the syntax
 * is part of the domain contract: the UI must not advertise syntax the engine
 * cannot evaluate. Phase 1 is intentionally restricted to node references —
 * there is no arithmetic, no function calls and no JavaScript.
 */
export const EXPRESSION_OPEN = '{{';
export const EXPRESSION_CLOSE = '}}';

/** Matches any `{{ ... }}` occurrence inside a larger string. */
export const EXPRESSION_PATTERN = /\{\{([\s\S]*?)\}\}/g;

/** Matches a string that is exactly one expression (type-preserving resolution). */
export const FULL_EXPRESSION_PATTERN = /^\s*\{\{([\s\S]*?)\}\}\s*$/;

export function containsExpression(value: string): boolean {
  return /\{\{[\s\S]*?\}\}/.test(value);
}

export function isFullExpression(value: string): boolean {
  return FULL_EXPRESSION_PATTERN.test(value);
}

/** Builds `{{ $node["Name"].json.path }}` for click-to-insert in the config panel. */
export function buildNodeExpression(nodeName: string, path?: string): string {
  const suffix = path && path.length > 0 ? `.${path}` : '';
  return `${EXPRESSION_OPEN} $node[${JSON.stringify(nodeName)}].json${suffix} ${EXPRESSION_CLOSE}`;
}

export const EXPRESSION_SYNTAX_HINT =
  'Reference upstream data with {{ $node["Node Name"].json.field }}. Nested paths and array indexes are supported.';
