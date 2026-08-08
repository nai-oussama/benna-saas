import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { CurrentCustomerSession } from '../common/decorators/current-customer-session.decorator';
import { Public } from '../common/decorators/public.decorator';
import { CustomerSessionGuard } from '../common/guards/customer-session.guard';
import type { CustomerSessionPayload } from '../customer-session/customer-session.service';
import type { PublicMenuCategory } from './menu.service';
import { MenuService } from './menu.service';

/**
 * Customer-facing menu browsing — "View menu", "Search menu", "Browse
 * categories" from the Customer permission list. @Public() bypasses the
 * global staff JwtAuthGuard; CustomerSessionGuard enforces the separate
 * requirement that a valid QR-scan session cookie is present instead,
 * and scopes the query to that session's restaurant — never a client-
 * supplied restaurantId.
 */
@Controller('menu')
export class MenuController {
  constructor(private readonly menuService: MenuService) {}

  @Public()
  @UseGuards(CustomerSessionGuard)
  @Get()
  getMenu(
    @CurrentCustomerSession() session: CustomerSessionPayload,
    @Query('search') search?: string,
  ): Promise<PublicMenuCategory[]> {
    return this.menuService.getMenu(session.restaurantId, search);
  }
}
