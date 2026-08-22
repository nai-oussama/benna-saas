import { Response } from 'supertest';

/**
 * Typed readers for a supertest response body.
 *
 * `response.body` is `any`, so every `.data.accessToken` in a spec is an
 * unsafe member access the linter (rightly) rejects. These put the cast
 * in one place, name the shape the API actually guarantees, and let the
 * assertions read as assertions.
 */

/** Unwraps TransformInterceptor's `{ success, data, timestamp }`. */
export function data<T>(response: Response): T {
  return (response.body as { data: T }).data;
}

/** A login/register/reset response: the token plus who it belongs to. */
export interface SessionBody {
  accessToken: string;
  user: {
    id: string;
    restaurantId: string;
    email: string;
    name: string;
    role: string;
    emailVerifiedAt: string | null;
  };
}

export function session(response: Response): SessionBody {
  return data<SessionBody>(response);
}

/**
 * The message off an error response, normalized by AllExceptionsFilter.
 * Joined when it's an array, which is what class-validator produces for
 * a DTO with several failing rules.
 */
export function errorMessage(response: Response): string {
  const { message } = response.body as { message: string | string[] };
  return Array.isArray(message) ? message.join(', ') : message;
}
