import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC_KEY = 'isPublic';

/**
 * Opts a route out of the global JwtAuthGuard. Auth is deny-by-default
 * across the whole API (see JwtAuthGuard) — this is the one explicit
 * escape hatch, used for endpoints like login that must be reachable
 * without a token.
 */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);
