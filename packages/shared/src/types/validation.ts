import type { ValidationCode } from '../constants/validation-codes';

export interface WorkflowValidationIssue {
  code: ValidationCode;
  message: string;
  nodeId?: string;
  edgeId?: string;
  /** Path inside the node config, when the issue came from a Zod config error. */
  path?: (string | number)[];
}

export interface WorkflowValidationResult {
  valid: boolean;
  issues: WorkflowValidationIssue[];
}
