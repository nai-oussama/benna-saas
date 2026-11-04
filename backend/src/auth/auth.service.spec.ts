import {
  BadRequestException,
  ForbiddenException,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { StaffRole, User } from '@prisma/client';
import { EmailNotVerifiedException } from '../common/exceptions/email-not-verified.exception';
import { AppConfig } from '../config/configuration';
import { AuthenticatedUser, SafeUser, toSafeUser } from '../users/safe-user';
import {
  EmailAlreadyRegisteredError,
  UsersService,
} from '../users/users.service';
import { AccountProvisioningService } from './account-provisioning.service';
import { AuthService } from './auth.service';
import { RegisterDto } from './dto/register.dto';
import { ImpersonationTokenService } from './impersonation-token.service';
import {
  SupabaseAdminService,
  SupabaseEmailNotConfirmedError,
  SupabaseEmailTakenError,
  SupabaseInvalidCredentialsError,
} from './supabase/supabase-admin.service';

const APP_URL = 'https://app.example.test';

describe('AuthService', () => {
  const verifiedAt = new Date('2026-01-02');

  const user: User = {
    id: 'user-1',
    restaurantId: 'restaurant-1',
    email: 'manager@example.test',
    name: 'Test Manager',
    role: StaffRole.MANAGER,
    roleSlot: StaffRole.MANAGER,
    emailVerifiedAt: verifiedAt,
    passwordChangedAt: null,
    sessionsRevokedAt: null,
    createdAt: new Date('2026-01-01'),
    updatedAt: new Date('2026-01-01'),
  };

  const safeUser: SafeUser = toSafeUser(user);
  /** The state a self-service sign-up leaves behind: real account, no
   * confirmed address, and therefore no way in. */
  const unverifiedUser: SafeUser = { ...safeUser, emailVerifiedAt: null };

  /**
   * What the Auth API hands back on a successful sign-in. Only the
   * fields this service reads are modelled — notably `user.id`, which
   * is what it looks our own row up by, and `email_confirmed_at`, which
   * is taken from here rather than from the access token because the
   * token has no such claim (and the one it does have is user-writable).
   */
  function supabaseSession(
    overrides: { emailConfirmedAt?: string | null } = {},
  ) {
    return {
      access_token: 'supabase.access.token',
      refresh_token: 'supabase-refresh-token',
      expires_at: 1_800_000_000,
      user: {
        id: user.id,
        email_confirmed_at:
          overrides.emailConfirmedAt === undefined
            ? verifiedAt.toISOString()
            : overrides.emailConfirmedAt,
      },
    };
  }

  function buildService(
    overrides: {
      foundById?: User | null;
      foundByEmail?: User | null;
    } = {},
  ) {
    const usersService = {
      findById: jest
        .fn()
        .mockResolvedValue(
          overrides.foundById === undefined ? user : overrides.foundById,
        ),
      findByEmail: jest
        .fn()
        .mockResolvedValue(
          overrides.foundByEmail === undefined ? user : overrides.foundByEmail,
        ),
      registerRestaurantOwner: jest.fn().mockResolvedValue(unverifiedUser),
      setPassword: jest.fn().mockResolvedValue(safeUser),
      markEmailVerified: jest.fn().mockResolvedValue(safeUser),
      revokeSessions: jest.fn().mockResolvedValue(undefined),
    };

    const supabase = {
      signInWithPassword: jest.fn().mockResolvedValue(supabaseSession()),
      resendConfirmationEmail: jest.fn().mockResolvedValue(true),
      sendPasswordResetEmail: jest.fn().mockResolvedValue(true),
      signOutGlobal: jest.fn().mockResolvedValue(undefined),
    };

    const provisioning = {
      reclaimEmail: jest.fn().mockResolvedValue(undefined),
      withAuthUser: jest.fn(
        (_input: unknown, work: (authUserId: string) => Promise<unknown>) =>
          work('auth-user-1'),
      ),
    };

    const impersonationTokens = {
      sign: jest.fn().mockResolvedValue('impersonation.token'),
    };

    const configService = {
      get: jest.fn().mockReturnValue(APP_URL),
    } as unknown as ConfigService<AppConfig, true>;

    return {
      service: new AuthService(
        usersService as unknown as UsersService,
        supabase as unknown as SupabaseAdminService,
        provisioning as unknown as AccountProvisioningService,
        impersonationTokens as unknown as ImpersonationTokenService,
        configService,
      ),
      usersService,
      supabase,
      provisioning,
      impersonationTokens,
    };
  }

  function authenticated(
    overrides: Partial<AuthenticatedUser> = {},
  ): AuthenticatedUser {
    return { ...safeUser, impersonatedBy: null, ...overrides };
  }

  // Sign-in failures, impersonation and logout all log deliberately and
  // loudly; silenced so the run says only what actually went wrong.
  beforeAll(() => {
    jest.spyOn(Logger.prototype, 'log').mockImplementation();
    jest.spyOn(Logger.prototype, 'warn').mockImplementation();
    jest.spyOn(Logger.prototype, 'error').mockImplementation();
  });

  afterAll(() => {
    jest.restoreAllMocks();
  });

  describe('login', () => {
    it('pairs the Supabase session with our own user row', async () => {
      const { service, supabase, usersService } = buildService();

      const result = await service.login(user.email, 'a-password', '10.0.0.1');

      expect(supabase.signInWithPassword).toHaveBeenCalledWith(
        user.email,
        'a-password',
      );
      // Our row is found by the Supabase subject, never by the address:
      // the id is the pairing that replaced the foreign key.
      expect(usersService.findById).toHaveBeenCalledWith(user.id);
      expect(result).toEqual({
        accessToken: 'supabase.access.token',
        refreshToken: 'supabase-refresh-token',
        expiresAt: 1_800_000_000,
        user: safeUser,
      });
    });

    /**
     * A Supabase identity with no row of ours is the orphan case from a
     * half-finished registration: a valid credential that opens nothing.
     * It must be refused with the same words as a wrong password, or the
     * difference tells a stranger which addresses have identities.
     */
    it('refuses an identity with no user row, indistinguishably from a bad password', async () => {
      const { service } = buildService({ foundById: null });

      await expect(service.login(user.email, 'a-password')).rejects.toThrow(
        new UnauthorizedException('Invalid email or password'),
      );
    });

    /**
     * The step that completes the sign-up loop. Supabase records the
     * confirmation; nothing has told this database, so without the sync
     * an Owner who has just clicked the link would be refused for ever on
     * an account they have proved they own.
     */
    it('syncs a confirmation Supabase knows about and our row does not', async () => {
      const { service, usersService } = buildService({
        foundById: { ...user, emailVerifiedAt: null },
      });

      const result = await service.login(user.email, 'a-password');

      expect(usersService.markEmailVerified).toHaveBeenCalledWith(user.id);
      expect(result.user.emailVerifiedAt).toEqual(verifiedAt);
    });

    it('refuses an account neither side considers confirmed', async () => {
      const { service, supabase, usersService } = buildService({
        foundById: { ...user, emailVerifiedAt: null },
      });
      supabase.signInWithPassword.mockResolvedValue(
        supabaseSession({ emailConfirmedAt: null }),
      );

      await expect(service.login(user.email, 'a-password')).rejects.toThrow(
        EmailNotVerifiedException,
      );
      expect(usersService.markEmailVerified).not.toHaveBeenCalled();
    });

    it('reports invalid Supabase credentials as our own generic failure', async () => {
      const { service, supabase } = buildService();
      supabase.signInWithPassword.mockRejectedValue(
        new SupabaseInvalidCredentialsError(),
      );

      await expect(service.login(user.email, 'wrong')).rejects.toThrow(
        new UnauthorizedException('Invalid email or password'),
      );
    });

    /**
     * The one sign-in failure that is safe to name, because reaching it
     * means the caller already presented the correct password — and the
     * one the UI can offer an action for.
     */
    it('distinguishes an unconfirmed address, which the sign-in screen acts on', async () => {
      const { service, supabase } = buildService();
      supabase.signInWithPassword.mockRejectedValue(
        new SupabaseEmailNotConfirmedError(),
      );

      await expect(service.login(user.email, 'a-password')).rejects.toThrow(
        EmailNotVerifiedException,
      );
    });

    it('lets an unexpected Supabase failure through rather than calling it a bad password', async () => {
      const { service, supabase } = buildService();
      supabase.signInWithPassword.mockRejectedValue(new Error('503 from auth'));

      await expect(service.login(user.email, 'a-password')).rejects.toThrow(
        '503 from auth',
      );
    });
  });

  describe('register', () => {
    const dto = {
      email: 'new-owner@example.test',
      password: 'a-long-enough-password',
      name: 'New Owner',
      restaurantName: 'New Restaurant',
    } as RegisterDto;

    it('creates the identity and the row together, and hands back no session', async () => {
      const { service, provisioning, usersService } = buildService();

      const result = await service.register(dto);

      expect(provisioning.reclaimEmail).toHaveBeenCalledWith(dto.email);
      expect(usersService.registerRestaurantOwner).toHaveBeenCalledWith(
        dto,
        'auth-user-1',
      );
      expect(result).toEqual({
        email: dto.email,
        verificationRequired: true,
      });
    });

    // admin.createUser mails nothing, so without this the very first
    // signup would never receive its confirmation link.
    it('mails the confirmation link for a new account', async () => {
      const { service, supabase } = buildService();

      await service.register(dto);

      expect(supabase.resendConfirmationEmail).toHaveBeenCalledWith(
        dto.email,
        `${APP_URL}/staff/verify-email`,
      );
      expect(supabase.sendPasswordResetEmail).not.toHaveBeenCalled();
    });

    /**
     * Registration is the one write a stranger can reach, so a duplicate
     * must be answered exactly as a success — otherwise the response is
     * an oracle for testing addresses one request at a time.
     */
    it.each([
      ['our row', new EmailAlreadyRegisteredError('taken@example.test')],
      [
        'a Supabase identity',
        new SupabaseEmailTakenError('taken@example.test'),
      ],
    ])(
      'answers a duplicate caught by %s identically to a new account',
      async (_label, failure) => {
        const { service, provisioning } = buildService();
        provisioning.withAuthUser.mockRejectedValue(failure);

        await expect(service.register(dto)).resolves.toEqual({
          email: dto.email,
          verificationRequired: true,
        });
      },
    );

    /**
     * The other half of that uniformity: an email has to go out on both
     * branches, or the *absence* of one becomes the tell for anybody who
     * can watch delivery.
     */
    it('mails the holder of a confirmed address a password reset', async () => {
      const { service, provisioning, supabase } = buildService();
      provisioning.withAuthUser.mockRejectedValue(
        new EmailAlreadyRegisteredError(dto.email),
      );

      await service.register(dto);

      // The same message forgot-password would send that address, so a
      // stranger triggering it gains nothing they couldn't already do.
      expect(supabase.sendPasswordResetEmail).toHaveBeenCalledWith(
        user.email,
        `${APP_URL}/staff/reset-password`,
      );
      expect(supabase.resendConfirmationEmail).not.toHaveBeenCalled();
    });

    it('re-sends the confirmation link when the existing account never confirmed', async () => {
      const { service, provisioning, supabase } = buildService({
        foundByEmail: { ...user, emailVerifiedAt: null },
      });
      provisioning.withAuthUser.mockRejectedValue(
        new EmailAlreadyRegisteredError(dto.email),
      );

      await service.register(dto);

      // For an unconfirmed account, re-sending really is the helpful
      // answer — so it gets a link rather than a warning.
      expect(supabase.resendConfirmationEmail).toHaveBeenCalled();
      expect(supabase.sendPasswordResetEmail).not.toHaveBeenCalled();
    });

    it('does not swallow a failure that is not a duplicate', async () => {
      const { service, provisioning } = buildService();
      provisioning.withAuthUser.mockRejectedValue(new Error('database down'));

      await expect(service.register(dto)).rejects.toThrow('database down');
    });
  });

  describe('link-sending', () => {
    it('points the confirmation link at the frontend verify page', async () => {
      const { service, supabase } = buildService();

      await service.resendVerification(user.email);

      expect(supabase.resendConfirmationEmail).toHaveBeenCalledWith(
        user.email,
        `${APP_URL}/staff/verify-email`,
      );
    });

    it('points the recovery link at the frontend reset page', async () => {
      const { service, supabase } = buildService();

      await service.forgotPassword(user.email);

      expect(supabase.sendPasswordResetEmail).toHaveBeenCalledWith(
        user.email,
        `${APP_URL}/staff/reset-password`,
      );
    });
  });

  describe('resetPassword', () => {
    /**
     * A borrowed session must never be able to change the borrowed
     * account's password — that would let an Owner lock an employee out
     * of their own account from inside "sign in as".
     */
    it('refuses to change a password from a borrowed session', async () => {
      const { service, usersService } = buildService();

      await expect(
        service.resetPassword(
          authenticated({ impersonatedBy: 'owner-1' }),
          'a-new-password',
        ),
      ).rejects.toThrow(ForbiddenException);
      expect(usersService.setPassword).not.toHaveBeenCalled();
    });

    /**
     * Redeeming a recovery link proves control of the mailbox, which is
     * the same thing the confirmation link proves — so it confirms the
     * address too, rather than stranding an account whose confirmation
     * mail was lost.
     */
    it('confirms the address and returns a session minted after the cutoff', async () => {
      const { service, usersService, supabase } = buildService();

      const result = await service.resetPassword(
        authenticated(),
        'a-new-password',
      );

      expect(usersService.setPassword).toHaveBeenCalledWith(
        user.id,
        'a-new-password',
      );
      expect(usersService.markEmailVerified).toHaveBeenCalledWith(user.id);
      // Signed in with the *new* password, and only after setPassword has
      // moved the revocation cutoff — so the session it returns is not
      // caught by the cutoff it just moved.
      expect(supabase.signInWithPassword).toHaveBeenCalledWith(
        user.email,
        'a-new-password',
      );
      expect(result.accessToken).toBe('supabase.access.token');
    });
  });

  describe('impersonate', () => {
    const target: SafeUser = {
      ...safeUser,
      id: 'user-2',
      email: 'server@example.test',
      role: StaffRole.SERVER,
    };

    it('hands back a borrowed token that deliberately cannot be refreshed', async () => {
      const { service, impersonationTokens } = buildService();

      const result = await service.impersonate(authenticated(), target);

      expect(impersonationTokens.sign).toHaveBeenCalledWith(
        target.id,
        safeUser.id,
      );
      expect(result.accessToken).toBe('impersonation.token');
      expect(result.user).toEqual(target);
      // The hour is a ceiling rather than a starting point.
      expect(result.refreshToken).toBeUndefined();
    });

    /**
     * No chaining. A borrowed session borrowing again would make `act` a
     * lie about who is really acting, which is the one thing it records.
     */
    it('refuses to chain from an already-borrowed session', async () => {
      const { service, impersonationTokens } = buildService();

      await expect(
        service.impersonate(
          authenticated({ impersonatedBy: 'owner-1' }),
          target,
        ),
      ).rejects.toThrow(ForbiddenException);
      expect(impersonationTokens.sign).not.toHaveBeenCalled();
    });

    it('refuses to impersonate yourself', async () => {
      const { service } = buildService();

      await expect(
        service.impersonate(authenticated(), safeUser),
      ).rejects.toThrow(BadRequestException);
    });

    it('refuses an unconfirmed target rather than leaving the one bypass open', async () => {
      const { service } = buildService();

      await expect(
        service.impersonate(authenticated(), {
          ...target,
          emailVerifiedAt: null,
        }),
      ).rejects.toThrow(EmailNotVerifiedException);
    });
  });

  describe('logout', () => {
    it('revokes our cutoff and tells Supabase as well', async () => {
      const { service, usersService, supabase } = buildService();

      await service.logout(authenticated(), 'supabase.access.token');

      expect(usersService.revokeSessions).toHaveBeenCalledWith(user.id);
      expect(supabase.signOutGlobal).toHaveBeenCalledWith(
        'supabase.access.token',
      );
    });

    /**
     * The database cutoff is the half that actually decides whether an
     * outstanding token still works, so a sign-out proceeds without a
     * token to hand to Supabase rather than failing.
     */
    it('still revokes when there is no access token to pass on', async () => {
      const { service, usersService, supabase } = buildService();

      await service.logout(authenticated(), null);

      expect(usersService.revokeSessions).toHaveBeenCalledWith(user.id);
      expect(supabase.signOutGlobal).not.toHaveBeenCalled();
    });

    /**
     * An impersonation token names the *employee* as its subject, so
     * revoking from inside one would sign the real employee out of their
     * own shift because the Owner closed a tab.
     */
    it('refuses to sign out from a borrowed session', async () => {
      const { service, usersService } = buildService();

      await expect(
        service.logout(authenticated({ impersonatedBy: 'owner-1' }), 'token'),
      ).rejects.toThrow(ForbiddenException);
      expect(usersService.revokeSessions).not.toHaveBeenCalled();
    });
  });
});
