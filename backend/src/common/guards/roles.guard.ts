import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { StaffRole } from '@prisma/client';
import { ROLES_KEY } from '../decorators/roles.decorator';
import { SafeUser } from '../../users/safe-user';

/**
 * Registered globally (APP_GUARD in AppModule), after JwtAuthGuard so
 * request.user is already populated by the time this runs. Routes
 * without @Roles() are left open to any authenticated staff user —
 * @Roles() is an additional restriction, not the thing that requires
 * authentication in the first place (that's JwtAuthGuard's job).
 */
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const requiredRoles = this.reflector.getAllAndOverride<StaffRole[]>(
      ROLES_KEY,
      [context.getHandler(), context.getClass()],
    );

    if (!requiredRoles || requiredRoles.length === 0) {
      return true;
    }

    const request = context.switchToHttp().getRequest<{ user?: SafeUser }>();
    const user = request.user;

    return !!user && requiredRoles.includes(user.role);
  }
}
