import { IsString, MaxLength, MinLength } from 'class-validator';

/**
 * The token out of the emailed link's query string. Bounded on both ends
 * purely to keep obvious junk from reaching a database lookup — the real
 * check is whether its digest matches a live row (AuthTokensService), and
 * the length is fixed anyway by how the token is generated.
 */
export class VerifyEmailDto {
  @IsString()
  @MinLength(20)
  @MaxLength(200)
  token: string;
}
