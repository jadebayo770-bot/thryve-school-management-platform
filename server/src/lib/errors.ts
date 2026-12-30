import type { NextFunction, Request, RequestHandler, Response } from 'express';
import multer from 'multer';
import { ZodError } from 'zod';

export class AppError extends Error {
  status: number;
  code: string;
  details?: unknown;

  constructor(status: number, message: string, code = 'ERROR', details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const asyncHandler =
  (handler: (req: Request, res: Response, next: NextFunction) => Promise<unknown>): RequestHandler =>
  (req, res, next) => {
    Promise.resolve(handler(req, res, next)).catch(next);
  };

export function parseId(value: unknown, name = 'id'): string {
  if (typeof value === 'string' && value.trim().length > 0) return value.trim();
  throw new AppError(400, `${name} is required`, 'VALIDATION_ERROR');
}

export function parsePagination(query: Request['query']): { page: number; limit: number; skip: number } {
  const page = Math.max(1, Number.parseInt(String(query.page ?? '1'), 10) || 1);
  const limit = Math.min(100, Math.max(1, Number.parseInt(String(query.limit ?? '20'), 10) || 20));
  return { page, limit, skip: (page - 1) * limit };
}

export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction): void {
  if (res.headersSent) return;
  let status = 500;
  let message = 'An unexpected error occurred';
  let code = 'INTERNAL_ERROR';
  let details: unknown;

  if (err instanceof AppError) {
    status = err.status;
    message = err.message;
    code = err.code;
    details = err.details;
  } else if (err instanceof multer.MulterError) {
    status = err.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
    message = err.code === 'LIMIT_FILE_SIZE' ? 'Uploaded file is too large' : `Upload error: ${err.message}`;
    code = 'UPLOAD_ERROR';
  } else if (err instanceof ZodError) {
    status = 400;
    message = 'Validation failed';
    code = 'VALIDATION_ERROR';
    details = err.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message }));
  } else if (err && typeof err === 'object' && 'code' in err) {
    const prismaCode = String((err as { code: unknown }).code);
    if (prismaCode === 'P2002') {
      status = 409;
      message = 'A record with the same unique value already exists';
      code = 'DUPLICATE';
    } else if (prismaCode === 'P2025') {
      status = 404;
      message = 'Record not found';
      code = 'NOT_FOUND';
    } else if (prismaCode === 'P2003') {
      status = 409;
      message = 'This record is still referenced by other records';
      code = 'REFERENCE_ERROR';
    }
  }

  if (status >= 500) {
    console.error(
      JSON.stringify({
        level: 'error',
        message: err instanceof Error ? err.message : String(err),
        method: req.method,
        path: req.path,
        requestId: req.headers['x-request-id'] ?? null,
      }),
    );
  }

  res.status(status).json({ error: { code, message, ...(details ? { details } : {}) } });
}
