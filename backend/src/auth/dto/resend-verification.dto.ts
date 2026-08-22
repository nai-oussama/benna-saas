import { IsEmail } from 'class-validator';

/**
 * Same single field as ForgotPasswordDto, kept as its own class rather
 * than shared: these two endpoints only look alike today, and a
 * validation rule added for one must not silently change the other.
 */
export class ResendVerificationDto {
  @IsEmail()
  email: string;
}
