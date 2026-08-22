import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, Restaurant } from '@prisma/client';
import { PrismaService } from '../database';
import type { PublicMenuCategory } from '../menu/menu.service';
import { MenuService } from '../menu/menu.service';
import {
  DEFAULT_DISCOVERY_LIMIT,
  ListRestaurantsQueryDto,
} from './dto/list-restaurants-query.dto';

/** How many recent reviews the public profile shows. */
const PROFILE_REVIEW_COUNT = 10;

const EARTH_RADIUS_KM = 6371;

export interface RestaurantSummary {
  id: string;
  name: string;
  description: string | null;
  cuisine: string | null;
  address: string | null;
  logoUrl: string | null;
  coverImageUrl: string | null;
  currency: string;
  /** The restaurant's own choice: true = advertises delivery, false =
   * showcase only (browse the menu, no delivery promised). */
  deliveryEnabled: boolean;
  /** Mean of every review, 1 decimal — null when never reviewed. */
  rating: number | null;
  reviewCount: number;
  /** Null when either side of the pair (customer, restaurant) has no coordinates. */
  distanceKm: number | null;
}

export interface PublicReview {
  id: string;
  rating: number;
  comment: string | null;
  createdAt: Date;
}

export interface RestaurantProfile extends RestaurantSummary {
  phone: string | null;
  openingHours: Prisma.JsonValue;
  latitude: number | null;
  longitude: number | null;
  menu: PublicMenuCategory[];
  reviews: PublicReview[];
}

interface RatingSummary {
  rating: number | null;
  reviewCount: number;
}

/**
 * The one part of the customer app that works with no QR scan and no
 * account: browsing which restaurants exist, which are nearest, and which
 * are best reviewed. Ordering still happens only after scanning a table's
 * QR code (that's what binds a session to a restaurant *and* a table) —
 * everything here is read-only, unauthenticated discovery.
 *
 * Deliberately its own module rather than more @Public() routes on
 * RestaurantsController: that controller is the staff/admin CRUD surface
 * where every route is tenant-scoped, and a public endpoint sitting in the
 * middle of it is exactly the kind of thing that later gets "secured" by
 * accident — or, worse, leaks a full Restaurant row. The projections here
 * are explicit field lists, never a raw Prisma model.
 */
@Injectable()
export class DiscoveryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly menuService: MenuService,
  ) {}

  async list(query: ListRestaurantsQueryDto): Promise<RestaurantSummary[]> {
    const search = query.search?.trim();
    const origin = toCoordinates(query.lat, query.lng);
    const limit = query.limit ?? DEFAULT_DISCOVERY_LIMIT;

    const where: Prisma.RestaurantWhereInput = {};

    if (search) {
      where.OR = [
        { name: { contains: search, mode: 'insensitive' } },
        { cuisine: { contains: search, mode: 'insensitive' } },
        { description: { contains: search, mode: 'insensitive' } },
        { address: { contains: search, mode: 'insensitive' } },
      ];
    }

    // Undefined means "don't filter" to Prisma, which is exactly the
    // no-parameter behaviour — both kinds of listing shown together.
    where.deliveryEnabled = query.delivery;

    const restaurants = await this.prisma.restaurant.findMany({
      where,
      orderBy: { name: 'asc' },
    });

    const ratings = await this.aggregateRatings(restaurants.map((r) => r.id));

    const summaries = restaurants.map((restaurant) =>
      this.toSummary(
        restaurant,
        ratings.get(restaurant.id),
        distanceBetween(
          origin,
          toCoordinates(restaurant.latitude, restaurant.longitude),
        ),
      ),
    );

    // Sorted in memory, not by SQL: distance is a haversine over the
    // customer's ad-hoc coordinates and rating is an aggregate over a
    // second query, so neither is an indexable column here. Fine while a
    // deployment lists tens of restaurants — see the schema note on
    // latitude/longitude for when that stops being true.
    summaries.sort(
      query.sort === 'nearest' && origin ? byDistanceThenRating : byRating,
    );

    return summaries.slice(0, limit);
  }

  async findOne(id: string): Promise<RestaurantProfile> {
    const restaurant = await this.prisma.restaurant.findUnique({
      where: { id },
    });

    if (!restaurant) {
      throw new NotFoundException(`Restaurant ${id} not found`);
    }

    const [ratings, reviews, menu] = await Promise.all([
      this.aggregateRatings([id]),
      this.prisma.review.findMany({
        where: { restaurantId: id },
        orderBy: { createdAt: 'desc' },
        take: PROFILE_REVIEW_COUNT,
      }),
      this.menuService.getMenu(id),
    ]);

    return {
      ...this.toSummary(restaurant, ratings.get(id), null),
      phone: restaurant.phone,
      openingHours: restaurant.openingHours,
      latitude: restaurant.latitude,
      longitude: restaurant.longitude,
      menu,
      // Only the fields a stranger should see — notably not the
      // customerSessionId or orderId the review is tied to, which would
      // let one customer correlate another's visit.
      reviews: reviews.map((review) => ({
        id: review.id,
        rating: review.rating,
        comment: review.comment,
        createdAt: review.createdAt,
      })),
    };
  }

  private async aggregateRatings(
    restaurantIds: string[],
  ): Promise<Map<string, RatingSummary>> {
    if (restaurantIds.length === 0) {
      return new Map();
    }

    const grouped = await this.prisma.review.groupBy({
      by: ['restaurantId'],
      where: { restaurantId: { in: restaurantIds } },
      _avg: { rating: true },
      _count: { _all: true },
    });

    return new Map(
      grouped.map((row) => [
        row.restaurantId,
        {
          rating: row._avg.rating === null ? null : roundTo(row._avg.rating, 1),
          reviewCount: row._count._all,
        },
      ]),
    );
  }

  private toSummary(
    restaurant: Restaurant,
    ratings: RatingSummary | undefined,
    distanceKm: number | null,
  ): RestaurantSummary {
    return {
      id: restaurant.id,
      name: restaurant.name,
      description: restaurant.description,
      cuisine: restaurant.cuisine,
      address: restaurant.address,
      logoUrl: restaurant.logoUrl,
      coverImageUrl: restaurant.coverImageUrl,
      currency: restaurant.currency,
      deliveryEnabled: restaurant.deliveryEnabled,
      rating: ratings?.rating ?? null,
      reviewCount: ratings?.reviewCount ?? 0,
      distanceKm,
    };
  }
}

interface Coordinates {
  latitude: number;
  longitude: number;
}

/** A half-filled pair can't place anything on a map, so it counts as none. */
function toCoordinates(
  latitude: number | null | undefined,
  longitude: number | null | undefined,
): Coordinates | null {
  return typeof latitude === 'number' && typeof longitude === 'number'
    ? { latitude, longitude }
    : null;
}

function distanceBetween(
  from: Coordinates | null,
  to: Coordinates | null,
): number | null {
  if (!from || !to) {
    return null;
  }

  // Haversine — great-circle distance on a sphere. Good to ~0.5%, which
  // is far below the precision anyone reads off a "1.2 km away" label.
  const deltaLat = toRadians(to.latitude - from.latitude);
  const deltaLng = toRadians(to.longitude - from.longitude);
  const a =
    Math.sin(deltaLat / 2) ** 2 +
    Math.cos(toRadians(from.latitude)) *
      Math.cos(toRadians(to.latitude)) *
      Math.sin(deltaLng / 2) ** 2;

  return roundTo(EARTH_RADIUS_KM * 2 * Math.asin(Math.sqrt(a)), 2);
}

function toRadians(degrees: number): number {
  return (degrees * Math.PI) / 180;
}

function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

/**
 * Unrated restaurants sort last rather than as a 0 — a brand-new listing
 * hasn't been judged badly, it just hasn't been judged. Ties break on
 * review count (100 reviews at 4.5 beats one 5-star review), then name so
 * the order is stable between requests.
 */
function byRating(a: RestaurantSummary, b: RestaurantSummary): number {
  if (a.rating !== b.rating) {
    if (a.rating === null) return 1;
    if (b.rating === null) return -1;
    return b.rating - a.rating;
  }

  return b.reviewCount - a.reviewCount || a.name.localeCompare(b.name);
}

/** Same "unknown sorts last" rule, applied to distance first. */
function byDistanceThenRating(
  a: RestaurantSummary,
  b: RestaurantSummary,
): number {
  if (a.distanceKm !== b.distanceKm) {
    if (a.distanceKm === null) return 1;
    if (b.distanceKm === null) return -1;
    return a.distanceKm - b.distanceKm;
  }

  return byRating(a, b);
}
