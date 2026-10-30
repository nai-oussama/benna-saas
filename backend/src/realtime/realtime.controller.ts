import {
  Controller,
  HttpCode,
  HttpStatus,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CurrentCustomerSession } from '../common/decorators/current-customer-session.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Public } from '../common/decorators/public.decorator';
import { CustomerSessionGuard } from '../common/guards/customer-session.guard';
import { assertTenantAccess } from '../common/utils/tenant.util';
import { AppConfig } from '../config/configuration';
import type { CustomerSessionPayload } from '../customer-session/customer-session.service';
import { PrismaService } from '../database';
import type { SafeUser } from '../users/safe-user';
import { ticketFor } from './realtime-topics';
import type { RealtimeTicket } from './realtime-topics';

/**
 * The staff feed for one restaurant: every order and table-call event,
 * for the Kitchen Dashboard and the Service board alike.
 *
 * The global JWT guard has already done what the old gateway's
 * subscribe handler did by hand — verified the token (Supabase or
 * impersonation), re-read the account, and applied the password-change
 * and sign-out cutoffs. What is left is the tenant check, the same one
 * reading the kitchen queue over REST gets.
 *
 * Clients come back for a fresh ticket every epoch, so those checks are
 * now repeated every 15 minutes instead of once per connection.
 */
@Controller('restaurants/:restaurantId/realtime-ticket')
export class StaffRealtimeController {
  constructor(private readonly configService: ConfigService<AppConfig, true>) {}

  @Post()
  @HttpCode(HttpStatus.OK)
  issue(
    @Param('restaurantId', ParseUUIDPipe) restaurantId: string,
    @CurrentUser() user: SafeUser,
  ): RealtimeTicket {
    assertTenantAccess(user, restaurantId);

    return ticketFor(
      this.configService.get('realtime.channelSecret', { infer: true }),
      'kitchen',
      restaurantId,
      Date.now(),
    );
  }
}

/**
 * The customer side: a diner may follow only the order or table call
 * their own QR-scan session created — the same scoping as
 * OrdersService.findOneForSession, and as the old gateway's
 * order:subscribe / serverCall:subscribe.
 */
@Controller('realtime')
@Public()
@UseGuards(CustomerSessionGuard)
export class CustomerRealtimeController {
  constructor(
    private readonly configService: ConfigService<AppConfig, true>,
    private readonly prisma: PrismaService,
  ) {}

  @Post('orders/:orderId/ticket')
  @HttpCode(HttpStatus.OK)
  async issueForOrder(
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @CurrentCustomerSession() session: CustomerSessionPayload,
  ): Promise<RealtimeTicket> {
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, customerSessionId: session.sessionId },
      select: { id: true },
    });

    if (!order) {
      throw new NotFoundException('Order not found');
    }

    return this.ticket('order', order.id);
  }

  @Post('server-calls/:callId/ticket')
  @HttpCode(HttpStatus.OK)
  async issueForServerCall(
    @Param('callId', ParseUUIDPipe) callId: string,
    @CurrentCustomerSession() session: CustomerSessionPayload,
  ): Promise<RealtimeTicket> {
    const call = await this.prisma.serverCall.findFirst({
      where: { id: callId, customerSessionId: session.sessionId },
      select: { id: true },
    });

    if (!call) {
      throw new NotFoundException('Server call not found');
    }

    return this.ticket('serverCall', call.id);
  }

  private ticket(kind: 'order' | 'serverCall', id: string): RealtimeTicket {
    return ticketFor(
      this.configService.get('realtime.channelSecret', { infer: true }),
      kind,
      id,
      Date.now(),
    );
  }
}
