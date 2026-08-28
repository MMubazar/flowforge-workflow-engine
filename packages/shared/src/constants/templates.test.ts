import { describe, expect, it } from 'vitest';
import { NODE_CONFIG_SCHEMAS } from '../schemas/node-configs';
import { VALIDATION_CODES } from './validation-codes';
import { validateWorkflowGraph } from '../validation/validate-graph';
import { isTriggerNodeType } from './node-definitions';
import {
  TEMPLATE_CATEGORY_LABELS,
  WORKFLOW_TEMPLATES,
  findTemplate,
  type WorkflowTemplate,
} from './templates';

/**
 * Templates ship with the release, so a broken one is a broken product — and it would only
 * be noticed by whoever clicked it. These tests hold them to two promises:
 *
 *  1. **Structurally valid**: real node types, a trigger, no cycles, every edge connected.
 *  2. **No secrets, no borrowed accounts**: every credential reference starts null, and
 *     anything the user must supply is declared in `requires` so the UI can say so.
 *
 * A template is *not* required to pass config validation — several intentionally ship with
 * a blank spreadsheet id or prompt, and the editor's inline badges are how the user is told.
 * That is why the graph check below skips config parsing.
 */

const asGraph = (template: WorkflowTemplate) => ({
  nodes: template.nodes,
  edges: template.edges,
});

describe('the template catalogue', () => {
  it('is not empty', () => {
    expect(WORKFLOW_TEMPLATES.length).toBeGreaterThan(0);
  });

  it('has unique ids', () => {
    const ids = WORKFLOW_TEMPLATES.map((template) => template.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('labels every category it uses', () => {
    for (const template of WORKFLOW_TEMPLATES) {
      expect(TEMPLATE_CATEGORY_LABELS[template.category], template.id).toBeTruthy();
    }
  });

  it('finds a template by id and returns undefined for an unknown one', () => {
    const first = WORKFLOW_TEMPLATES[0] as WorkflowTemplate;
    expect(findTemplate(first.id)).toBe(first);
    expect(findTemplate('no-such-template')).toBeUndefined();
  });
});

describe.each(WORKFLOW_TEMPLATES.map((template) => [template.id, template] as const))(
  'template %s',
  (_id, template) => {
    it('describes itself for the gallery', () => {
      expect(template.name.length).toBeGreaterThan(0);
      expect(template.description.length).toBeGreaterThan(0);
      expect(template.icon.length).toBeGreaterThan(0);
    });

    it('is a structurally valid graph', () => {
      // Config is allowed to be incomplete; the shape of the graph is not.
      const result = validateWorkflowGraph(asGraph(template));
      const structural = result.issues.filter(
        (issue) => issue.code !== VALIDATION_CODES.INVALID_NODE_CONFIG,
      );
      expect(structural, JSON.stringify(structural, null, 2)).toEqual([]);
    });

    it('uses only known node types', () => {
      for (const node of template.nodes) {
        expect(NODE_CONFIG_SCHEMAS[node.type], node.type).toBeDefined();
      }
    });

    it('starts with a trigger', () => {
      expect(template.nodes.some((node) => isTriggerNodeType(node.type))).toBe(true);
    });

    it('connects every edge to nodes that exist', () => {
      const ids = new Set(template.nodes.map((node) => node.id));
      for (const edge of template.edges) {
        expect(ids.has(edge.source), `${edge.id} source`).toBe(true);
        expect(ids.has(edge.target), `${edge.id} target`).toBe(true);
      }
    });

    it('carries no credential and no secret-looking value', () => {
      const serialized = JSON.stringify(template);

      // Every credential reference must be null: a template may never point at an account.
      for (const node of template.nodes) {
        const config = node.data.config as Record<string, unknown> | undefined;
        if (config && 'credentialId' in config) {
          expect(config.credentialId, `${template.id}/${node.id}`).toBeNull();
        }
      }

      expect(serialized).not.toMatch(/sk-[A-Za-z0-9]/);
      expect(serialized).not.toMatch(/"(apiKey|accessToken|refreshToken|password)"\s*:\s*"[^"]/);
    });

    it('declares what the user still has to fill in', () => {
      const needsCredential = template.nodes.some((node) => {
        const config = node.data.config as Record<string, unknown> | undefined;
        return config !== undefined && 'credentialId' in config;
      });

      if (needsCredential) {
        expect(template.requires.length, template.id).toBeGreaterThan(0);
      }
    });
  },
);
