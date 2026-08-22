import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AppConfig } from '../config/configuration';
import { MailService } from './mail.service';
import { renderActionEmail } from './templates/action-email';

// The one place the Resend SDK is reached for. Replaced wholesale so the
// tests below assert on what we hand it, and never open a socket.
const send = jest.fn();
jest.mock('resend', () => ({
  Resend: jest.fn().mockImplementation(() => ({ emails: { send } })),
}));

describe('MailService', () => {
  const config: Partial<AppConfig['mail']> = {
    from: 'Benna <no-reply@example.test>',
    appUrl: 'https://app.example.test/',
  };

  function buildService(apiKey?: string, env = 'test'): MailService {
    const values: Record<string, unknown> = {
      'mail.resendApiKey': apiKey,
      'mail.from': config.from,
      'mail.appUrl': config.appUrl,
      env,
    };

    return new MailService({
      get: (key: string) => values[key],
    } as unknown as ConfigService<AppConfig, true>);
  }

  const recipient = { email: 'owner@example.test', name: 'Test Owner' };

  /** The message handed to Resend, typed — `mock.calls` is `any[][]`. */
  function sentMessage(): {
    from: string;
    to: string;
    subject: string;
    html: string;
    text: string;
  } {
    const [message] = send.mock.calls[0] as [
      { from: string; to: string; subject: string; html: string; text: string },
    ];
    return message;
  }

  // Half these cases exercise the failure paths, whose whole job is to
  // log loudly — including a stack trace that reads as a real failure in
  // CI output. Silenced so the run says only what actually went wrong.
  beforeAll(() => {
    jest.spyOn(Logger.prototype, 'log').mockImplementation();
    jest.spyOn(Logger.prototype, 'warn').mockImplementation();
    jest.spyOn(Logger.prototype, 'error').mockImplementation();
  });

  afterAll(() => {
    jest.restoreAllMocks();
  });

  beforeEach(() => {
    send.mockReset();
    send.mockResolvedValue({ data: { id: 'msg-1' }, error: null });
  });

  describe('without an API key', () => {
    it('reports the message as not sent instead of throwing', async () => {
      const service = buildService(undefined);

      await expect(
        service.sendEmailVerification(recipient, 'raw-token', 24),
      ).resolves.toBe(false);
      expect(send).not.toHaveBeenCalled();
    });

    /**
     * The console is a delivery channel in dev and a credential leak in
     * production. A reset token in an application log is readable by
     * everyone with an operations login, for as long as the log is
     * retained — so the token has to stop at that boundary even though
     * the same code path runs on both sides of it.
     */
    it('logs the link verbatim outside production, as the dev delivery channel', async () => {
      const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
      const service = buildService(undefined, 'development');

      await service.sendPasswordReset(recipient, 'dev-secret-token', 60);

      const logged = warn.mock.calls.flat().join(' ');
      expect(logged).toContain('dev-secret-token');
    });

    it('never writes the token to the log in production', async () => {
      const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
      const error = jest.spyOn(Logger.prototype, 'error').mockImplementation();
      const service = buildService(undefined, 'production');

      await expect(
        service.sendPasswordReset(recipient, 'live-reset-token', 60),
      ).resolves.toBe(false);

      const logged = [...warn.mock.calls, ...error.mock.calls].flat().join(' ');
      expect(logged).not.toContain('live-reset-token');
      // Still reported, so a mail outage is visible in monitoring
      // rather than silently swallowed.
      expect(logged).toContain('RESEND_API_KEY');
    });
  });

  describe('link building', () => {
    it('points the verification link at the frontend, with the token escaped', async () => {
      const service = buildService('re_test');

      await service.sendEmailVerification(recipient, 'a+b/c=', 24);

      // Trailing slash on appUrl trimmed, `+` and `/` percent-encoded so
      // the query survives the round trip through the email.
      expect(sentMessage().text).toContain(
        'https://app.example.test/staff/verify-email?token=a%2Bb%2Fc%3D',
      );
    });

    it('points the reset link at the reset page', async () => {
      const service = buildService('re_test');

      await service.sendPasswordReset(recipient, 'raw-token', 60);

      expect(sentMessage().html).toContain(
        'https://app.example.test/staff/reset-password?token=raw-token',
      );
    });

    it('sends the account-exists notice with no token in it whatsoever', async () => {
      const service = buildService('re_test');

      await service.sendAccountExistsNotice(recipient);

      const { html, text } = sentMessage();

      // Points at the page where the recipient starts a reset
      // themselves, rather than carrying a live credential — a stranger
      // typing an address must not cause one to land in that inbox.
      expect(html).toContain('https://app.example.test/staff/forgot-password');
      expect(text).not.toContain('token=');
    });
  });

  describe('sending', () => {
    it('sends both an HTML and a plain-text part from the configured sender', async () => {
      const service = buildService('re_test');

      await expect(
        service.sendPasswordReset(recipient, 'raw-token', 60),
      ).resolves.toBe(true);

      expect(send).toHaveBeenCalledWith(
        expect.objectContaining({
          from: config.from,
          to: recipient.email,
          subject: 'Reset your password',
          html: expect.stringContaining('<!doctype html>') as unknown,
          text: expect.stringContaining('Set a new password') as unknown,
        }),
      );
    });

    it('names the Owner who started an attributed reset', async () => {
      const service = buildService('re_test');

      await service.sendPasswordReset(recipient, 'raw-token', 60, 'The Owner');

      expect(sentMessage().text).toContain(
        'The Owner started a password reset',
      );
    });

    // Resend reports failures in the body rather than by rejecting, so
    // this is the ordinary path for a bad key or unverified domain.
    it('returns false when the provider rejects the message', async () => {
      const service = buildService('re_test');
      send.mockResolvedValue({ data: null, error: { message: 'bad domain' } });

      await expect(
        service.sendPasswordReset(recipient, 'raw-token', 60),
      ).resolves.toBe(false);
    });

    // A caller must never fail its own operation over email — signing up
    // must survive a provider outage, and forgot-password must stay
    // indistinguishable between a known and an unknown address.
    it('swallows a network failure rather than rejecting', async () => {
      const service = buildService('re_test');
      send.mockRejectedValue(new Error('ECONNRESET'));

      await expect(
        service.sendPasswordReset(recipient, 'raw-token', 60),
      ).resolves.toBe(false);
    });
  });
});

describe('renderActionEmail', () => {
  const base = {
    heading: 'Heading',
    body: ['Body line'],
    buttonLabel: 'Do it',
    buttonUrl: 'https://example.test/go?token=abc',
    footnote: ['Small print'],
  };

  it('escapes user-controlled text so a name cannot inject markup', () => {
    const { html } = renderActionEmail({
      ...base,
      heading: 'Welcome, <script>alert(1)</script>',
    });

    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
  });

  it('repeats the button URL as copyable text, for clients that block links', () => {
    const { html, text } = renderActionEmail(base);

    expect(text).toContain(base.buttonUrl);
    // Once in the href, once as visible fallback text.
    expect(html.split(base.buttonUrl).length - 1).toBeGreaterThanOrEqual(2);
  });
});
