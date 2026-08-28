import { HttpException, HttpStatus } from '@nestjs/common';
import { API_ERROR_CODES, type WorkflowValidationIssue } from '@repo/shared';

/**
 * Thrown when a workflow cannot be executed because its graph is invalid.
 * 422 (not 400): the request itself was well-formed, the stored graph is not.
 *
 * Per §8, no Execution row is created in this case.
 */
export class WorkflowValidationException extends HttpException {
  constructor(public readonly issues: WorkflowValidationIssue[]) {
    super(
      {
        statusCode: HttpStatus.UNPROCESSABLE_ENTITY,
        code: API_ERROR_CODES.WORKFLOW_VALIDATION_FAILED,
        message: `Workflow is not executable (${issues.length} issue${issues.length === 1 ? '' : 's'})`,
        issues,
      },
      HttpStatus.UNPROCESSABLE_ENTITY,
    );
  }
}
