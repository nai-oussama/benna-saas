import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Resend } from 'resend';
import { AppConfig } from '../config/configuration';
import { renderActionEmail, RenderedEmail } from './templates/action-email';

/** Just enough of a staff user to address an email to them. */
export interface MailRecipient {
  email: string;
  name: string;
}

interface OutgoingMail {
  to: string;
  subject: string;
  rendered: RenderedEmail;
  /** Named in the log line when there's no API key, so a developer
   * reading the console knows which flow produced the link. */
  kind: string;
  /** The one link the message exists to deliver — logged verbatim in the
   * no-key fallback so local dev can follow the flow without email. */
  actionUrl: string;
}

// Frontend routes, not API ones: these land in a browser. Kept here
// beside appUrl rather than spread across the services that send, so a
// renamed page is a one-file change (and mismatches show up as one dead
// link, not three).
const VERIFY_EMAIL_PATH = '/staff/verify-email';
const RESET_PASSWORD_PATH = '/staff/reset-password';
const FORGOT_PASSWORD_PATH = '/staff/forgot-password';

/**
 * Transactional email, over Resend.
 *
 * Two rules govern everything here:
 *
 * 1. **Sending never throws.** Every method resolves to a boolean.
 *    Signing up must not fail because an email provider had a bad
 *    minute, and "did this address receive mail?" must never be
 *    observable to an unauthenticated caller — the forgot-password route
 *    answers identically whether or not the account exists, which only
 *    holds if a send failure is silent too.
 *
 * 2. **No API key is a supported configuration — outside production.**
 *    Without RESEND_API_KEY every message is logged, link and all,
 *    instead of sent, so a developer can complete verification and
 *    password reset from the server console with no Resend account.
 *
 *    That console *is* a delivery channel, which is exactly why it stops
 *    at the production boundary. A reset link is not a diagnostic
 *    breadcrumb; for the hour it lives it is the account, and an email
 *    inbox is read by one person while an application log is shipped to
 *    an aggregator, retained for months, and readable by everyone with
 *    an operations login. Printing the token there converts "an attacker
 *    must control the mailbox" into "an attacker must reach the logs".
 *
 *    So in production the link is never logged — the send failure is
 *    reported without it, loudly, because a deployment that has lost its
 *    mail provider needs fixing rather than a workaround.
 */
@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private readonly resend: Resend | null;
  private readonly from: string;
  private readonly appUrl: string;
  private readonly isProduction: boolean;

  constructor(configService: ConfigService<AppConfig, true>) {
    const apiKey = configService.get('mail.resendApiKey', { infer: true });
    this.from = configService.get('mail.from', { infer: true });
    // Trailing slash trimmed once here so every link below can join with
    // a leading-slash path and never produce a double slash.
    this.appUrl = configService
      .get('mail.appUrl', { infer: true })
      .replace(/\/+$/, '');
    this.isProduction =
      configService.get('env', { infer: true }) === 'production';

    this.resend = apiKey ? new Resend(apiKey) : null;

    if (!this.resend) {
      this.logger.warn(
        this.isProduction
          ? 'RESEND_API_KEY is not set — no verification or password-reset ' +
              'email can be delivered. Accounts will be unable to verify or ' +
              'reset. Set RESEND_API_KEY.'
          : 'RESEND_API_KEY is not set — emails will be logged instead of ' +
              'sent. Verification and password-reset links appear in this ' +
              'console.',
      );
    }
  }

  /**
   * "Confirm your email" — sent on sign-up, and again whenever the
   * account asks for another copy.
   *
   * This link is the only way into a newly registered account: nothing
   * works until it's clicked (see EmailVerifiedGuard), so the copy says
   * so plainly rather than treating it as housekeeping.
   */
  sendEmailVerification(
    recipient: MailRecipient,
    token: string,
    expiresInHours: number,
  ): Promise<boolean> {
    const actionUrl = this.buildUrl(VERIFY_EMAIL_PATH, token);

    return this.send({
      to: recipient.email,
      subject: 'Confirm your email address',
      kind: 'email-verification',
      actionUrl,
      rendered: renderActionEmail({
        heading: `Welcome, ${recipient.name}`,
        body: [
          'Confirm this address to finish setting up your restaurant account.',
          "Until you do, you won't be able to sign in — this is how we know the address is really yours.",
        ],
        buttonLabel: 'Confirm my email',
        buttonUrl: actionUrl,
        footnote: [
          `This link stops working in ${expiresInHours} hours, and only once.`,
          "If you didn't create an account, you can ignore this email — nothing was set up.",
        ],
      }),
    });
  }

  /**
   * "Somebody tried to sign up with your address, but you already have
   * an account."
   *
   * Sent instead of the verification mail when registration hits a
   * duplicate. Registration answers identically either way (see
   * AuthService.register), and that uniformity only holds all the way
   * down if an email goes out on both paths — otherwise delivery itself
   * becomes the signal.
   *
   * Points at forgot-password rather than carrying a link of its own: an
   * unauthenticated stranger typing an address must not be able to cause
   * a live credential to land in someone else's inbox, so this message
   * grants nothing. The recipient starts the reset themselves if that
   * turns out to be what they wanted.
   */
  sendAccountExistsNotice(recipient: MailRecipient): Promise<boolean> {
    const actionUrl = `${this.appUrl}${FORGOT_PASSWORD_PATH}`;

    return this.send({
      to: recipient.email,
      subject: 'You already have an account',
      kind: 'account-exists',
      actionUrl,
      rendered: renderActionEmail({
        heading: `Hello again, ${recipient.name}`,
        body: [
          'Someone just tried to create a restaurant account with this email address, but it already has one — so we left your existing account exactly as it was.',
          "If that was you, there's nothing to do: sign in as usual. If you can't remember your password, you can set a new one.",
        ],
        buttonLabel: 'Reset my password',
        buttonUrl: actionUrl,
        footnote: [
          "If this wasn't you, you can safely ignore this email. Nothing has changed and nobody has gained access to your account.",
        ],
      }),
    });
  }

  /**
   * "Set a new password". Sent both when someone asks for it themselves
   * and when an Owner sends it to an employee who's locked out —
   * `requestedBy` names the Owner in that second case, so the employee
   * can tell a colleague's action apart from an attacker's.
   */
  sendPasswordReset(
    recipient: MailRecipient,
    token: string,
    expiresInMinutes: number,
    requestedBy?: string,
  ): Promise<boolean> {
    const actionUrl = this.buildUrl(RESET_PASSWORD_PATH, token);

    return this.send({
      to: recipient.email,
      subject: 'Reset your password',
      kind: 'password-reset',
      actionUrl,
      rendered: renderActionEmail({
        heading: 'Set a new password',
        body: [
          requestedBy
            ? `${requestedBy} started a password reset for your staff account.`
            : 'We received a request to reset the password on your staff account.',
          'Choose a new one using the button below. Your current password keeps working until you do.',
        ],
        buttonLabel: 'Set a new password',
        buttonUrl: actionUrl,
        footnote: [
          `This link stops working in ${expiresInMinutes} minutes, and only once.`,
          requestedBy
            ? "If you weren't expecting this, speak to whoever manages your restaurant before using it."
            : "If you didn't ask for this, ignore this email — nothing has changed.",
        ],
      }),
    });
  }

  private buildUrl(path: string, token: string): string {
    return `${this.appUrl}${path}?token=${encodeURIComponent(token)}`;
  }

  private async send(mail: OutgoingMail): Promise<boolean> {
    if (!this.resend) {
      if (this.isProduction) {
        // Never the link here: `actionUrl` carries the live single-use
        // token, and in production the log is the wrong place for a
        // credential (see the class comment). The failure is still
        // reported so the gap is visible in monitoring.
        this.logger.error(
          `${mail.kind} for ${mail.to} was not sent: RESEND_API_KEY is not configured.`,
        );
        return false;
      }

      // Outside production the link is the whole point of the log line —
      // this is the local-dev delivery channel.
      this.logger.warn(
        `[no RESEND_API_KEY] ${mail.kind} for ${mail.to} not sent. Link: ${mail.actionUrl}`,
      );
      return false;
    }

    try {
      const { error } = await this.resend.emails.send({
        from: this.from,
        to: mail.to,
        subject: mail.subject,
        html: mail.rendered.html,
        text: mail.rendered.text,
      });

      // Resend reports failures in the response body rather than by
      // rejecting, so this branch — not the catch — is the usual one for
      // a bad key or an unverified sending domain.
      if (error) {
        this.logger.error(
          `Resend rejected ${mail.kind} for ${mail.to}: ${error.message}`,
        );
        return false;
      }

      this.logger.log(`Sent ${mail.kind} to ${mail.to}`);
      return true;
    } catch (error) {
      // Network-level failure. Logged and swallowed: see the class
      // comment on why a caller must never see this.
      this.logger.error(
        `Failed to send ${mail.kind} to ${mail.to}`,
        error instanceof Error ? error.stack : String(error),
      );
      return false;
    }
  }
}
