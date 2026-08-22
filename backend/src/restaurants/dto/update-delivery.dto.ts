import { IsBoolean } from 'class-validator';

/**
 * Its own one-field DTO, and its own route, because of who's allowed to
 * send it. Editing the restaurant profile is Owner-only per the role
 * table in PROJECT_REQUIREMENTS.md, but "are we taking delivery orders
 * right now" is a shift-level operational call a Manager has to be able
 * to make — the kitchen is swamped, or the delivery driver went home.
 * Widening PATCH /restaurants/:id to Managers would hand them the theme
 * colour and the currency along with it.
 */
export class UpdateDeliveryDto {
  @IsBoolean()
  deliveryEnabled: boolean;
}
