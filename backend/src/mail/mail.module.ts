import { Module } from '@nestjs/common';
import { MailService } from './mail.service';

/**
 * Transactional email. Nothing but AuthModule sends anything today, but
 * the module is kept separate from it so a future sender (an order
 * receipt, a nightly summary) imports the service rather than reaching
 * into auth for it.
 */
@Module({
  providers: [MailService],
  exports: [MailService],
})
export class MailModule {}
