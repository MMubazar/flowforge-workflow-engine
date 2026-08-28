export type JsonPrimitive = string | number | boolean | null;

export type JsonValue = JsonPrimitive | JsonValue[] | { [key: string]: JsonValue };

export type JsonObject = { [key: string]: JsonValue };

/**
 * THE runtime data contract. Every node consumes and produces this shape, which
 * is what makes `{{ $node["X"].json.field }}` expressions uniform across every
 * integration we will ever add.
 *
 * Values are `unknown` on purpose: data crossing the boundary (webhook payloads,
 * third-party HTTP responses) is never trusted as a concrete type.
 */
export interface NodeData {
  json: Record<string, unknown>;
}

export function createNodeData(json: Record<string, unknown> = {}): NodeData {
  return { json };
}

export const EMPTY_NODE_DATA: NodeData = { json: {} };
