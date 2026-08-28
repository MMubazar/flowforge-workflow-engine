import { HttpException, HttpStatus } from '@nestjs/common';
import { API_ERROR_CODES, type ApiErrorCode } from '@repo/shared';

export class ResourceNotFoundException extends HttpException {
  constructor(code: ApiErrorCode, message: string) {
    super({ statusCode: HttpStatus.NOT_FOUND, code, message }, HttpStatus.NOT_FOUND);
  }

  static workflow(id: string): ResourceNotFoundException {
    return new ResourceNotFoundException(
      API_ERROR_CODES.WORKFLOW_NOT_FOUND,
      `Workflow "${id}" was not found`,
    );
  }

  static execution(id: string): ResourceNotFoundException {
    return new ResourceNotFoundException(
      API_ERROR_CODES.EXECUTION_NOT_FOUND,
      `Execution "${id}" was not found`,
    );
  }

  static organization(id: string): ResourceNotFoundException {
    return new ResourceNotFoundException(
      API_ERROR_CODES.ORGANIZATION_NOT_FOUND,
      `Organization "${id}" was not found`,
    );
  }

  static member(_userId: string): ResourceNotFoundException {
    return new ResourceNotFoundException(
      API_ERROR_CODES.MEMBER_NOT_FOUND,
      'That person is not a member of this organization',
    );
  }

  static credential(id: string): ResourceNotFoundException {
    return new ResourceNotFoundException(
      API_ERROR_CODES.CREDENTIAL_NOT_FOUND,
      `Credential "${id}" was not found`,
    );
  }
}
