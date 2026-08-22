import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsLatitude,
  IsLongitude,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export const RESTAURANT_SORTS = ['nearest', 'rating'] as const;
export type RestaurantSort = (typeof RESTAURANT_SORTS)[number];

export const DEFAULT_DISCOVERY_LIMIT = 24;
export const MAX_DISCOVERY_LIMIT = 50;

/**
 * Query for the public restaurant listing. Everything is optional: with no
 * parameters at all this is "the best-rated restaurants on the platform",
 * which is the sensible first screen for a customer who hasn't shared a
 * location or typed anything yet.
 *
 * Values arrive as strings on the query string; the global ValidationPipe
 * runs with enableImplicitConversion, so `lat`/`lng`/`limit` are already
 * numbers by the time these validators see them.
 */
export class ListRestaurantsQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  // The customer's own position, sent only when they explicitly allow the
  // browser geolocation prompt — never stored, only used to compute the
  // distance returned with each restaurant.
  @IsOptional()
  @IsLatitude()
  lat?: number;

  @IsOptional()
  @IsLongitude()
  lng?: number;

  // "nearest" degrades to rating order when no coordinates were sent,
  // rather than 400-ing — the frontend offers both sorts before the
  // location prompt has necessarily been answered.
  @IsOptional()
  @IsIn(RESTAURANT_SORTS)
  sort?: RestaurantSort;

  // Filters on the restaurant's delivery-vs-showcase choice: `true` lists
  // only restaurants that deliver, `false` only the browse-only ones,
  // omitted lists both.
  //
  // Reads `obj.delivery` (the untouched query string) rather than `value`:
  // enableImplicitConversion has already coerced `value` to a boolean by
  // the time custom transforms run, and its rule is plain truthiness — so
  // the strings "false" and "maybe" both arrive here as `true`. Parsing
  // the raw value instead is what makes `?delivery=false` mean false and
  // a typo a 400 rather than a silently inverted filter.
  @IsOptional()
  @Transform(({ obj }: { obj: Record<string, unknown> }) =>
    parseBooleanParam(obj.delivery),
  )
  @IsBoolean()
  delivery?: boolean;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(MAX_DISCOVERY_LIMIT)
  limit?: number;
}

/**
 * Only the exact strings "true"/"false" (or a real boolean) are accepted.
 * Anything else is returned untouched so @IsBoolean() rejects it with a
 * 400 rather than silently collapsing a typo into `false`.
 */
function parseBooleanParam(value: unknown): unknown {
  if (value === 'true') return true;
  if (value === 'false') return false;
  return value;
}
