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

  // Where the account-exists notice points. Built from the trimmed
  // appUrl, so the trailing slash in the config above must not survive
  // into it.
  const forgotPasswordUrl = 'https://app.example.test/staff/forgot-password';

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

      await expect(service.sendAccountExistsNotice(recipient)).resolves.toBe(
        false,
      );
      expect(send).not.toHaveBeenCalled();
    });

    /**
     * The console is the local-dev delivery channel: without a Resend
     * account a developer completes the flow by following the link out of
     * the server log, so the link has to actually be in there.
     */
    it('logs the link verbatim outside production, as the dev delivery channel', async () => {
      const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
      const service = buildService(undefined, 'development');

      await service.sendAccountExistsNotice(recipient);

      const logged = warn.mock.calls.flat().join(' ');
      expect(logged).toContain(forgotPasswordUrl);
      expect(logged).toContain(recipient.email);
    });

    /**
     * Production stops logging the link even though the same code path
     * runs on both sides of the boundary — an application log is shipped
     * to an aggregator, retained for months and readable by everyone with
     * an operations login, so it is the wrong home for anything that
     * behaves like a credential.
     *
     * This particular message carries no token to leak (see the
     * no-token case below), which is exactly why the assertion is about
     * the *mechanism* rather than a secret: it is the guard that keeps
     * holding if a future message routed through `send` does carry one.
     */
    it('does not log the link in production, but still reports the failure', async () => {
      const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
      const error = jest.spyOn(Logger.prototype, 'error').mockImplementation();
      const service = buildService(undefined, 'production');

      // The Logger spies are installed once in `beforeAll` and shared by
      // every case, so without this the assertion below reads the
      // *previous* test's dev-channel line — which does contain the link,
      // by design. Cleared after construction so the constructor's own
      // "no API key" warning is excluded too, leaving only the send.
      warn.mockClear();
      error.mockClear();

      await expect(service.sendAccountExistsNotice(recipient)).resolves.toBe(
        false,
      );

      const logged = [...warn.mock.calls, ...error.mock.calls].flat().join(' ');
      expect(logged).not.toContain(forgotPasswordUrl);
      // Still reported, so a mail outage is visible in monitoring
      // rather than silently swallowed.
      expect(logged).toContain('RESEND_API_KEY');
    });
  });

  describe('link building', () => {
    it('sends the account-exists notice with no token in it whatsoever', async () => {
      const service = buildService('re_test');

      await service.sendAccountExistsNotice(recipient);

      const { html, text } = sentMessage();

      // Points at the page where the recipient starts a reset
      // themselves, rather than carrying a live credential — a stranger
      // typing an address must not cause one to land in that inbox.
      expect(html).toContain(forgotPasswordUrl);
      expect(text).not.toContain('token=');
    });

    /**
     * Confirming an address and resetting a password are Supabase's
     * messages now: it owns those templates and mails them from its own
     * sender. Nothing here should grow a second, divergent copy of them.
     */
    it('is the only message this service sends', () => {
      const service = buildService('re_test');

      const senders = Object.getOwnPropertyNames(
        Object.getPrototypeOf(service) as object,
      ).filter((name) => name.startsWith('send'));

      expect(senders.sort()).toEqual(['send', 'sendAccountExistsNotice']);
    });
  });

  describe('sending', () => {
    it('sends both an HTML and a plain-text part from the configured sender', async () => {
      const service = buildService('re_test');

      await expect(service.sendAccountExistsNotice(recipient)).resolves.toBe(
        true,
      );

      expect(send).toHaveBeenCalledWith(
        expect.objectContaining({
          from: config.from,
          to: recipient.email,
          subject: 'You already have an account',
          html: expect.stringContaining('<!doctype html>') as unknown,
          text: expect.stringContaining('Reset my password') as unknown,
        }),
      );
    });

    it('greets the recipient by name', async () => {
      const service = buildService('re_test');

      await service.sendAccountExistsNotice(recipient);

      expect(sentMessage().text).toContain('Hello again, Test Owner');
    });

    // Resend reports failures in the body rather than by rejecting, so
    // this is the ordinary path for a bad key or unverified domain.
    it('returns false when the provider rejects the message', async () => {
      const service = buildService('re_test');
      send.mockResolvedValue({ data: null, error: { message: 'bad domain' } });

      await expect(service.sendAccountExistsNotice(recipient)).resolves.toBe(
        false,
      );
    });

    // A caller must never fail its own operation over email — registration
    // must survive a provider outage, and must stay indistinguishable
    // between a known and an unknown address, which only holds if a send
    // failure is silent on both branches.
    it('swallows a network failure rather than rejecting', async () => {
      const service = buildService('re_test');
      send.mockRejectedValue(new Error('ECONNRESET'));

      await expect(service.sendAccountExistsNotice(recipient)).resolves.toBe(
        false,
      );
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
