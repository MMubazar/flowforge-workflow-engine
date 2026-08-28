import { z } from 'zod';
import { NODE_TYPE_VALUES } from '../constants/node-types';
import { nodeRuntimeOptionsSchema, positionSchema } from './primitives';

const identifierSchema = z.string().min(1).max(128);

/**
 * Structural node schema. `config` stays `unknown` here on purpose: the shape
 * depends on `type`, and per-type parsing happens in the graph validator using
 * NODE_CONFIG_SCHEMAS. This keeps the API able to *store* a draft workflow whose
 * config is still incomplete, while execution stays strictly validated.
 */
const workflowNodeObjectSchema = z.object({
  id: identifierSchema,
  type: z.enum(NODE_TYPE_VALUES),
  position: positionSchema,
  data: z.object({
    label: z.string().min(1, 'Node name is required').max(120),
    config: z.unknown(),
    /** Execution policy; absent means "use the engine defaults". */
    runtime: nodeRuntimeOptionsSchema.optional(),
  }),
});

/**
 * A node with a missing `config` is accepted on input and normalized to `{}`, so
 * downstream code never has to deal with `config?: unknown`.
 */
export const workflowNodeSchema = workflowNodeObjectSchema.transform((node) => ({
  id: node.id,
  type: node.type,
  position: node.position,
  data: {
    label: node.data.label,
    // `as unknown` keeps the domain type honest: a node config is opaque here and
    // is only given a concrete type once the per-type schema parses it.
    config: (node.data.config ?? {}) as unknown,
    ...(node.data.runtime ? { runtime: node.data.runtime } : {}),
  },
}));

export const workflowEdgeSchema = z.object({
  id: identifierSchema,
  source: identifierSchema,
  target: identifierSchema,
  sourceHandle: z.string().max(128).nullish(),
  targetHandle: z.string().max(128).nullish(),
});

export const workflowNodesSchema = z.array(workflowNodeSchema).max(500);
export const workflowEdgesSchema = z.array(workflowEdgeSchema).max(2_000);

export const workflowGraphSchema = z.object({
  nodes: workflowNodesSchema,
  edges: workflowEdgesSchema,
});

export const workflowNameSchema = z.string().trim().min(1, 'Name is required').max(120);

export const createWorkflowSchema = z.object({
  name: workflowNameSchema,
  nodes: workflowNodesSchema.default([]),
  edges: workflowEdgesSchema.default([]),
});

export const updateWorkflowSchema = z
  .object({
    name: workflowNameSchema.optional(),
    nodes: workflowNodesSchema.optional(),
    edges: workflowEdgesSchema.optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: 'At least one field must be provided',
  });

/**
 * Portable workflow document (Phase 4).
 *
 * Versioned from the start so a future shape change can be migrated on import rather
 * than rejected. Credential references are stripped on export — a shared workflow must
 * never point at someone else's account, and it must certainly never carry a secret.
 */
export const WORKFLOW_EXPORT_VERSION = 1 as const;

export const workflowExportSchema = z.object({
  version: z.literal(WORKFLOW_EXPORT_VERSION),
  name: workflowNameSchema,
  nodes: workflowNodesSchema,
  edges: workflowEdgesSchema,
  exportedAt: z.string().optional(),
  /** Set when the document came from a built-in template. */
  templateId: z.string().max(128).optional(),
});

export type WorkflowExport = z.infer<typeof workflowExportSchema>;

/** Config keys that hold a credential reference. Kept in one place on purpose. */
const CREDENTIAL_REFERENCE_KEYS = ['credentialId', 'secretCredentialId'] as const;

/**
 * Nulls every credential reference in a node list. Used by export and by template
 * instantiation; the node then fails with "needs a credential" instead of silently
 * inheriting one.
 */
export function stripCredentialReferences(nodes: WorkflowNodeInput[]): WorkflowNodeInput[] {
  return nodes.map((node) => {
    const config = node.data.config;
    if (config === null || typeof config !== 'object' || Array.isArray(config)) return node;

    const record = { ...(config as Record<string, unknown>) };
    let changed = false;
    for (const key of CREDENTIAL_REFERENCE_KEYS) {
      if (key in record && record[key] !== null) {
        record[key] = null;
        changed = true;
      }
    }

    if (!changed) return node;
    return { ...node, data: { ...node.data, config: record } };
  });
}

export type WorkflowNodeInput = z.infer<typeof workflowNodeSchema>;
export type WorkflowEdgeInput = z.infer<typeof workflowEdgeSchema>;
export type WorkflowGraphInput = z.infer<typeof workflowGraphSchema>;
export type CreateWorkflowInput = z.infer<typeof createWorkflowSchema>;
export type UpdateWorkflowInput = z.infer<typeof updateWorkflowSchema>;
