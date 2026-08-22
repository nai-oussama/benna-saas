import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';

// A single delivery order is one household's dinner, not a catering run.
// These caps exist so a malformed or hostile request can't turn into an
// unbounded transaction — not because a real order would approach them.
const MAX_DISTINCT_ITEMS = 50;
const MAX_QUANTITY_PER_ITEM = 50;

export class DeliveryOrderItemDto {
  @IsUUID()
  menuItemId: string;

  @IsInt()
  @Min(1)
  @Max(MAX_QUANTITY_PER_ITEM)
  quantity: number;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  notes?: string;
}

/**
 * A delivery order placed from the public listing — no QR scan, no
 * session, no account. Only ids and quantities are accepted: names and
 * prices are read from the menu server-side at creation time (see
 * "Price Snapshotting"), so a client can't order an item at a price it
 * made up, or under a name it made up.
 */
export class CreateDeliveryOrderDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_DISTINCT_ITEMS)
  @ValidateNested({ each: true })
  @Type(() => DeliveryOrderItemDto)
  items: DeliveryOrderItemDto[];

  @IsString()
  @MinLength(2)
  @MaxLength(120)
  customerName: string;

  // Deliberately permissive: digits, spaces and the usual separators, in
  // any arrangement. This is dialled by a human at the restaurant, not
  // parsed by us, and a stricter pattern would reject real local formats
  // long before it caught anything worth catching.
  @IsString()
  @MinLength(5)
  @MaxLength(30)
  @Matches(/^[\d\s+()./-]+$/, {
    message: 'customerPhone must be a phone number',
  })
  customerPhone: string;

  @IsString()
  @MinLength(5)
  @MaxLength(300)
  deliveryAddress: string;
}
