export interface WorkflowEdge {
  id: string;
  source: string;
  target: string;
  /** Output port on the source node. Defaults to `main`. */
  sourceHandle?: string | null;
  /** Input port on the target node. Defaults to `main`. */
  targetHandle?: string | null;
}
