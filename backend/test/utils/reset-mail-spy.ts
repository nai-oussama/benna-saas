import { INestApplication } from '@nestjs/common';
import { App } from 'supertest/types';
import { SupabaseAdminService } from '../../src/auth/supabase/supabase-admin.service';

/**
 * Intercepts the one Supabase email a test needs to count: the
 * password-reset mail that AuthService.register sends to the holder of
 * an already-confirmed address.
 *
 * Stubbed rather than spied through, so a suite that registers the same
 * address twice doesn't spend the Supabase project's hourly mail budget
 * or land a real message in a test inbox. Confirmation mail is left
 * alone — it is what every ordinary signup sends, and nothing here
 * counts it.
 */
export function stubResetMail(app: INestApplication<App>): jest.SpyInstance {
  return jest
    .spyOn(app.get(SupabaseAdminService), 'sendPasswordResetEmail')
    .mockResolvedValue(true);
}
