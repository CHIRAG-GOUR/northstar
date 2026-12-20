import type { ErrorRequestHandler, RequestHandler } from 'express';
import { ZodError } from 'zod';
import type { ApiError } from '../../shared/types.js';

export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
  }
}

export const notFound: RequestHandler = (req, _res, next) => {
  next(new HttpError(404, 'not_found', `No API route for ${req.method} ${req.baseUrl}${req.path}.`));
};

export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  let body: ApiError;
  let status: number;
  if (err instanceof HttpError) {
    status = err.status;
    body = { error: { code: err.code, message: err.message, details: err.details } };
  } else if (err instanceof ZodError) {
    status = 400;
    body = {
      error: {
        code: 'invalid_query',
        message: 'One or more query parameters are invalid.',
        details: err.issues.map((i) => ({ param: i.path.join('.'), message: i.message })),
      },
    };
  } else {
    // Log the real cause server-side; never send stack traces or file paths to the client.
    console.error(err);
    status = 500;
    body = { error: { code: 'internal_error', message: 'Something went wrong on our side.' } };
  }
  // Never let the CDN cache a failure (success responses are cacheable, see app.ts).
  res.set('Cache-Control', 'no-store').status(status).json(body);
};
