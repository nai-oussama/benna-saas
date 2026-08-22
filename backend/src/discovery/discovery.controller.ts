import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Public } from '../common/decorators/public.decorator';
import { DiscoveryService } from './discovery.service';
import type { RestaurantProfile, RestaurantSummary } from './discovery.service';
import { ListRestaurantsQueryDto } from './dto/list-restaurants-query.dto';

// Looser than the QR scan endpoint (a diner scans once; a browser types,
// re-sorts, and pages through a listing), tighter than nothing: these are
// the only unauthenticated read endpoints in the app, so they're the
// cheapest ones to scrape.
const DISCOVERY_THROTTLE_TTL_MS = 60_000;
const DISCOVERY_THROTTLE_LIMIT = 60;

/**
 * Public, no-sign-in entry point to the site — "which restaurants are on
 * here, which are near me, which are any good". @Public() bypasses the
 * global staff JwtAuthGuard, and unlike the /menu and /cart customer
 * routes there is deliberately no CustomerSessionGuard: the whole point is
 * that this works before anyone has scanned a table QR code.
 *
 * Read-only by construction. Placing an order still requires a scan, which
 * is what ties a session to a specific table.
 */
@Controller('discover')
@Throttle({
  default: {
    ttl: DISCOVERY_THROTTLE_TTL_MS,
    limit: DISCOVERY_THROTTLE_LIMIT,
  },
})
export class DiscoveryController {
  constructor(private readonly discoveryService: DiscoveryService) {}

  @Public()
  @Get('restaurants')
  list(@Query() query: ListRestaurantsQueryDto): Promise<RestaurantSummary[]> {
    return this.discoveryService.list(query);
  }

  @Public()
  @Get('restaurants/:id')
  findOne(@Param('id', ParseUUIDPipe) id: string): Promise<RestaurantProfile> {
    return this.discoveryService.findOne(id);
  }
}
