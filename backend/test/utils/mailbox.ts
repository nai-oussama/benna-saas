import { MailRecipient } from '../../src/mail/mail.service';

/**
 * Only one kind left.
 *
 * Confirming an address and resetting a password are Supabase's messages
 * now — it owns those templates, mints the token, mails it from its own
 * sender and redeems the link itself. Nothing in this process ever sees
 * them, so there is nothing here to intercept and nothing for a test to
 * read a token out of.
 *
 * What survives is the one message with no Supabase equivalent: the
 * notice sent to somebody whose address was used in a duplicate
 * registration, which exists so that an email goes out on *both*
 * branches of AuthService.register and delivery itself never becomes the
 * tell.
 */
export type SentMailKind = 'account-exists';

export interface SentMail {
  kind: SentMailKind;
  to: string;
  name: string;
}

/**
 * Stands in for MailService in e2e tests, recording what would have been
 * sent instead of sending it.
 *
 * Every app built by createTestApp() gets one, whether or not the spec
 * asks for it, so no test run depends on a Resend key or writes
 * "[no RESEND_API_KEY]" warnings across the output.
 *
 * Note what this can no longer do: hand a test a token. It used to be
 * the only way to get one, because `auth_tokens` stored nothing but a
 * digest. That table is gone, and the tokens that replaced it live in
 * Supabase and are mailed by Supabase — so a suite that needs to
 * *redeem* a link needs a Supabase admin link-generation fixture, which
 * deliberately does not exist yet. Those assertions were removed rather
 * than faked.
 */
export class TestMailbox {
  readonly messages: SentMail[] = [];
  private delivers = true;

  /**
   * Makes subsequent sends report failure, as a revoked API key or an
   * unverified sending domain would.
   */
  failDelivery(): void {
    this.delivers = false;
  }

  resumeDelivery(): void {
    this.delivers = true;
  }

  reset(): void {
    this.messages.length = 0;
    this.delivers = true;
  }

  of(kind: SentMailKind): SentMail[] {
    return this.messages.filter((message) => message.kind === kind);
  }

  /** The most recent message of a kind, failing loudly if none was sent
   * — an assertion that reads better at the call site than a `!`. */
  last(kind: SentMailKind, to?: string): SentMail {
    const candidates = this.of(kind).filter(
      (message) => !to || message.to === to.toLowerCase(),
    );
    const message = candidates.at(-1);

    if (!message) {
      throw new Error(
        `No ${kind} mail was sent${to ? ` to ${to}` : ''}. Sent so far: ` +
          (this.messages.map((m) => `${m.kind}->${m.to}`).join(', ') ||
            '(nothing)'),
      );
    }

    return message;
  }

  sendAccountExistsNotice(recipient: MailRecipient): Promise<boolean> {
    return this.record({
      kind: 'account-exists',
      to: recipient.email.toLowerCase(),
      name: recipient.name,
    });
  }

  private record(mail: SentMail): Promise<boolean> {
    this.messages.push(mail);
    // Mirrors the real service's contract: resolves to whether it went
    // out, and never rejects.
    return Promise.resolve(this.delivers);
  }
}
