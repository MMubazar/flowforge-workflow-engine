import { HttpException, HttpStatus } from '@nestjs/common';
import { API_ERROR_CODES } from '@repo/shared';
import type { ZodError } from 'zod';

export interface RequestValidationDetail {
  path: string;
  message: string;
}

/** 400 for malformed request payloads, with per-field detail the UI can render. */
export class RequestValidationException extends HttpException {
  constructor(public readonly details: RequestValidationDetail[]) {
    super(
      {
        statusCode: HttpStatus.BAD_REQUEST,
        code: API_ERROR_CODES.REQUEST_VALIDATION_FAILED,
        message: 'Request payload is invalid',
        details,
      },
      HttpStatus.BAD_REQUEST,
    );
  }

  static fromZodError(error: ZodError): RequestValidationException {
    return new RequestValidationException(
      error.issues.map((issue) => ({
        path: issue.path.join('.') || '(root)',
        message: issue.message,
      })),
    );
  }
}
