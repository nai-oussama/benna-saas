import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import { StaffRole } from '@prisma/client';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { assertTenantAccess } from '../common/utils/tenant.util';
import type { SafeUser } from '../users/safe-user';
import { ServerCallsService, ServerCallView } from './server-calls.service';

// Who may answer a table call: the servers it exists for, plus the two
// roles that cover the floor when nobody else can. Kitchen Staff are
// excluded — they're at the pass, and acknowledging a call they can't
// walk to would send the table nobody at all.
const ANSWERING_ROLES = [
  StaffRole.SERVER,
  StaffRole.MANAGER,
  StaffRole.OWNER,
  StaffRole.SYSTEM_ADMIN,
] as const;

/**
 * Staff-facing table calls, nested under the owning restaurant like
 * Orders. Reading the board is open to any authenticated staff — the
 * kitchen benefits from seeing that table 6 is unhappy — while answering
 * is limited to the roles that can actually go there.
 */
@Controller('restaurants/:restaurantId/server-calls')
export class ServerCallsController {
  constructor(private readonly serverCallsService: ServerCallsService) {}

  @Get()
  findOpen(
    @Param('restaurantId', ParseUUIDPipe) restaurantId: string,
    @CurrentUser() user: SafeUser,
  ): Promise<ServerCallView[]> {
    assertTenantAccess(user, restaurantId);
    return this.serverCallsService.findOpen(restaurantId);
  }

  @Roles(...ANSWERING_ROLES)
  @Post(':id/acknowledge')
  @HttpCode(HttpStatus.OK)
  acknowledge(
    @Param('restaurantId', ParseUUIDPipe) restaurantId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: SafeUser,
  ): Promise<ServerCallView> {
    assertTenantAccess(user, restaurantId);
    return this.serverCallsService.acknowledge(restaurantId, id, user);
  }
}
