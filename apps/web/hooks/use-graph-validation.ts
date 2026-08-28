'use client';

import {
  graphLevelIssues,
  issuesByNode,
  validateWorkflowGraph,
  type WorkflowValidationIssue,
} from '@repo/shared';
import { useMemo } from 'react';
import { useWorkflowEditorStore } from '@/stores/workflow-editor-store';
import { toWorkflowEdges, toWorkflowNodes } from '@/types/editor';

interface GraphValidation {
  valid: boolean;
  issues: WorkflowValidationIssue[];
  byNode: Map<string, WorkflowValidationIssue[]>;
  graphIssues: WorkflowValidationIssue[];
}

/**
 * Live, inline validation of the graph being edited.
 *
 * It runs the **same** `validateWorkflowGraph` the API runs before accepting a run — the
 * function moved into @repo/shared in Phase 4 precisely so the editor could show problems
 * on the canvas instead of the user discovering them on Run. The one rule the browser
 * cannot check is whether an executor is registered for a node type, and that only differs
 * if the client and server are on different versions.
 *
 * Memoised on the graph, so it re-runs on edit rather than on every render.
 */
export function useGraphValidation(): GraphValidation {
  const nodes = useWorkflowEditorStore((state) => state.nodes);
  const edges = useWorkflowEditorStore((state) => state.edges);

  return useMemo(() => {
    const result = validateWorkflowGraph({
      nodes: toWorkflowNodes(nodes),
      edges: toWorkflowEdges(edges),
    });

    return {
      valid: result.valid,
      issues: result.issues,
      byNode: issuesByNode(result.issues),
      graphIssues: graphLevelIssues(result.issues),
    };
  }, [edges, nodes]);
}
