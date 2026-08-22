import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { logSafe } from '../utils/log-safe';

interface ErrorResponseBody {
  statusCode: number;
  message: string | string[];
  error: string;
  path: string;
  timestamp: string;
}

/**
 * Catches every unhandled exception (HttpException or otherwise) and
 * normalizes it into a single, predictable JSON shape.
 *
 * Production-readiness rationale:
 * - Consumers of the API (the Next.js frontend, future mobile clients)
 *   should never have to branch on different error shapes depending on
 *   which part of the backend threw.
 * - Non-HttpException errors (bugs, unexpected DB errors, etc.) must
 *   never leak internal details (stack traces, raw error messages,
 *   library internals) to the client — that's an information-disclosure
 *   risk. They're logged in full server-side and returned to the client
 *   as a generic 500.
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    const isHttpException = exception instanceof HttpException;
    const statusCode: number = isHttpException
      ? exception.getStatus()
      : HttpStatus.INTERNAL_SERVER_ERROR;

    let message: string | string[];
    let error: string;

    if (isHttpException) {
      const exceptionResponse = exception.getResponse();
      if (typeof exceptionResponse === 'object' && exceptionResponse !== null) {
        const body = exceptionResponse as Record<string, unknown>;
        message = (body.message as string | string[]) ?? exception.message;
        error = (body.error as string) ?? exception.name;
      } else {
        message = exceptionResponse;
        error = exception.name;
      }
    } else {
      // Unknown/unexpected error — never leak internals to the client.
      message = 'Internal server error';
      error = 'InternalServerError';
    }

    const body: ErrorResponseBody = {
      statusCode,
      message,
      error,
      path: request.url,
      timestamp: new Date().toISOString(),
    };

    const isServerError: boolean =
      statusCode >= Number(HttpStatus.INTERNAL_SERVER_ERROR);

    // Who and from where, alongside what and when.
    //
    // These lines used to carry only method, path and status, which is
    // enough to see that something failed and not enough to act on it:
    // a burst of 401s, a staff account probing other tenants' ids and a
    // rate-limited scraper all looked the same, and none of them named a
    // caller or an address. `request.ip` honours TRUST_PROXY, so behind
    // a load balancer it identifies the client rather than the balancer.
    //
    // `request.user` is present on authenticated routes (JwtStrategy
    // puts it there) and absent on public ones, which is itself the
    // useful distinction: an anonymous 403 and one from a signed-in
    // Manager are different events.
    const actor = (request as Request & { user?: { id?: string } }).user;
    const context =
      `${request.method} ${request.url} -> ${statusCode} ` +
      `ip=${logSafe(request.ip)} actor=${actor?.id ?? 'anonymous'}`;

    if (isServerError) {
      // Full detail goes to server logs only.
      this.logger.error(
        context,
        exception instanceof Error ? exception.stack : String(exception),
      );
    } else {
      this.logger.warn(context);
    }

    response.status(statusCode).json(body);
  }
}
