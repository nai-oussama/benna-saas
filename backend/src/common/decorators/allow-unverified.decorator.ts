import { SetMetadata } from '@nestjs/common';

export const ALLOW_UNVERIFIED_KEY = 'allowUnverified';

/**
 * Opts a route out of the global EmailVerifiedGuard.
 *
 * Email verification is mandatory (see AuthService.login), so a token
 * belonging to an unverified account should not exist in the first
 * place. This is for the handful of routes that must still answer if one
 * somehow does — /auth/me, so a client can be told *why* it is stuck,
 * and the routes that exist to get the account unstuck.
 *
 * Applying it anywhere else re-opens the gate this guard exists to shut.
 */
export const AllowUnverified = () => SetMetadata(ALLOW_UNVERIFIED_KEY, true);
