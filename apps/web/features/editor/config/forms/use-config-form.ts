'use client';

import { useCallback } from 'react';
import { useWorkflowEditorStore } from '@/stores/workflow-editor-store';
import type { EditorNode } from '@/types/editor';

interface ConfigFormApi {
  /** Merges a partial patch into the node config without creating an undo step. */
  patch: (partial: Record<string, unknown>) => void;
  /** Call on focus: snapshots the pre-edit graph so the edit session is one undo. */
  beginEdit: () => void;
}

export function useConfigForm(node: EditorNode): ConfigFormApi {
  const updateNodeConfig = useWorkflowEditorStore((state) => state.updateNodeConfig);
  const pushHistory = useWorkflowEditorStore((state) => state.pushHistory);

  const patch = useCallback(
    (partial: Record<string, unknown>) => {
      const current =
        node.data.config !== null && typeof node.data.config === 'object'
          ? (node.data.config as Record<string, unknown>)
          : {};
      updateNodeConfig(node.id, { ...current, ...partial }, { recordHistory: false });
    },
    [node.data.config, node.id, updateNodeConfig],
  );

  return { patch, beginEdit: pushHistory };
}
