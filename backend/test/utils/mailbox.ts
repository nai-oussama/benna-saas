import { MailRecipient } from '../../src/mail/mail.service';

export type SentMailKind =
  'email-verification' | 'password-reset' | 'account-exists';

export interface SentMail {
  kind: SentMailKind;
  to: string;
  name: string;
  /**
   * The raw token, exactly as it would appear in the link. Empty for an
   * account-exists notice, which deliberately carries no token — see
   * MailService.sendAccountExistsNotice.
   */
  token: string;
  /** Hours for a verification mail, minutes for a reset — as passed.
   * Zero for a notice with no link to expire. */
  expiresIn: number;
  /** The Owner who started an attributed reset, if any. */
  requestedBy?: string;
}

/**
 * Stands in for MailService in e2e tests, recording what would have been
 * sent instead of sending it.
 *
 * This is the only way to get at a token. `auth_tokens` stores nothing
 * but a SHA-256 digest (deliberately — see AuthTokensService), so a test
 * cannot read a verification or reset token back out of the database the
 * way it can read, say, a table's qrToken. The raw value exists exactly
 * twice: in the response to the call that minted it, and in the email.
 * Only the email is observable from outside, so the suite intercepts
 * there, which has the happy side effect of exercising the real
 * AuthService -> MailService contract rather than stubbing past it.
 *
 * Every app built by createTestApp() gets one of these, whether or not
 * the spec asks for it, so no test run depends on a Resend key or writes
 * "[no RESEND_API_KEY]" warnings across the output.
 */
export class TestMailbox {
  readonly messages: SentMail[] = [];
  private delivers = true;

  /**
   * Makes subsequent sends report failure, as a revoked API key or an
   * unverified sending domain would. The token is still minted and still
   * recorded here — that asymmetry is the point: a link can exist
   * without having been delivered, which is exactly what the Owner-facing
   * `emailed: false` is for.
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

  /** Shorthand for the common case: "give me the link they'd click". */
  token(kind: SentMailKind, to?: string): string {
    return this.last(kind, to).token;
  }

  sendEmailVerification(
    recipient: MailRecipient,
    token: string,
    expiresInHours: number,
  ): Promise<boolean> {
    return this.record({
      kind: 'email-verification',
      to: recipient.email.toLowerCase(),
      name: recipient.name,
      token,
      expiresIn: expiresInHours,
    });
  }

  sendAccountExistsNotice(recipient: MailRecipient): Promise<boolean> {
    return this.record({
      kind: 'account-exists',
      to: recipient.email.toLowerCase(),
      name: recipient.name,
      token: '',
      expiresIn: 0,
    });
  }

  sendPasswordReset(
    recipient: MailRecipient,
    token: string,
    expiresInMinutes: number,
    requestedBy?: string,
  ): Promise<boolean> {
    return this.record({
      kind: 'password-reset',
      to: recipient.email.toLowerCase(),
      name: recipient.name,
      token,
      expiresIn: expiresInMinutes,
      requestedBy,
    });
  }

  private record(mail: SentMail): Promise<boolean> {
    this.messages.push(mail);
    // Mirrors the real service's contract: resolves to whether it went
    // out, and never rejects.
    return Promise.resolve(this.delivers);
  }
}
