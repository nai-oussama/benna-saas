import {
  BadRequestException,
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { AuthTokenType, StaffRole, User } from '@prisma/client';
import {
  EMAIL_NOT_VERIFIED_CODE,
  EmailNotVerifiedException,
} from '../common/exceptions/email-not-verified.exception';
import { hashPassword } from '../common/utils/password.util';
import { MailService } from '../mail/mail.service';
import { AuthenticatedUser, SafeUser } from '../users/safe-user';
import {
  EmailAlreadyRegisteredError,
  UsersService,
} from '../users/users.service';
import { AuthService } from './auth.service';
import { AuthTokensService } from './auth-tokens.service';

describe('AuthService', () => {
  const password = 'correct-horse-battery-staple';
  const verifiedAt = new Date('2026-01-02');
  let user: User;
  let safeUser: SafeUser;
  /** The state a self-service sign-up leaves behind: real account, no
   * confirmed address, and therefore no way in. */
  let unverifiedUser: SafeUser;

  beforeAll(async () => {
    const passwordHash = await hashPassword(password);
    user = {
      id: 'user-1',
      restaurantId: 'restaurant-1',
      email: 'manager@example.test',
      passwordHash,
      name: 'Test Manager',
      role: StaffRole.MANAGER,
      roleSlot: StaffRole.MANAGER,
      emailVerifiedAt: verifiedAt,
      passwordChangedAt: null,
      sessionsRevokedAt: null,
      createdAt: new Date('2026-01-01'),
      updatedAt: new Date('2026-01-01'),
    };
    safeUser = {
      id: user.id,
      restaurantId: user.restaurantId,
      email: user.email,
      name: user.name,
      role: user.role,
      emailVerifiedAt: verifiedAt,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
    };
    unverifiedUser = { ...safeUser, emailVerifiedAt: null };
  });

  interface Mocks {
    service: AuthService;
    jwtService: { sign: jest.Mock };
    usersService: {
      findByEmail: jest.Mock;
      registerRestaurantOwner: jest.Mock;
      setPassword: jest.Mock;
      markEmailVerified: jest.Mock;
    };
    authTokens: {
      issue: jest.Mock;
      consume: jest.Mock;
      invalidateAll: jest.Mock;
    };
    mailService: {
      sendEmailVerification: jest.Mock;
      sendPasswordReset: jest.Mock;
      sendAccountExistsNotice: jest.Mock;
    };
  }

  function buildService(foundUser: User | null): Mocks {
    const usersService = {
      findByEmail: jest.fn().mockResolvedValue(foundUser),
      // Registration produces an *unverified* Owner — the whole subject
      // of the register tests below.
      registerRestaurantOwner: jest.fn().mockResolvedValue(unverifiedUser),
      setPassword: jest.fn().mockResolvedValue(safeUser),
      markEmailVerified: jest.fn().mockResolvedValue(safeUser),
    };
    const jwtService = { sign: jest.fn().mockReturnValue('signed.jwt.token') };
    const authTokens = {
      issue: jest
        .fn()
        .mockResolvedValue({ token: 'raw-token', expiresAt: new Date() }),
      consume: jest.fn().mockResolvedValue('user-1'),
      invalidateAll: jest.fn().mockResolvedValue(undefined),
    };
    const mailService = {
      sendEmailVerification: jest.fn().mockResolvedValue(true),
      sendPasswordReset: jest.fn().mockResolvedValue(true),
      sendAccountExistsNotice: jest.fn().mockResolvedValue(true),
    };

    return {
      service: new AuthService(
        usersService as unknown as UsersService,
        jwtService as unknown as JwtService,
        authTokens as unknown as AuthTokensService,
        mailService as unknown as MailService,
      ),
      jwtService,
      usersService,
      authTokens,
      mailService,
    };
  }

  describe('validateUser', () => {
    it('returns a sanitized user (no passwordHash) for correct credentials', async () => {
      const { service } = buildService(user);

      const result = await service.validateUser(user.email, password);

      expect(result).toEqual(safeUser);
      expect(result).not.toHaveProperty('passwordHash');
    });

    it('rejects an unknown email', async () => {
      const { service } = buildService(null);

      await expect(
        service.validateUser('nobody@example.test', password),
      ).rejects.toThrow(UnauthorizedException);
    });

    it('rejects an incorrect password with the same generic error as an unknown email', async () => {
      const { service } = buildService(user);

      await expect(
        service.validateUser(user.email, 'wrong-password'),
      ).rejects.toThrow('Invalid email or password');
    });
  });

  describe('login', () => {
    it('signs a JWT payload with sub/restaurantId/role and never the password hash', () => {
      const { service, jwtService } = buildService(user);

      const result = service.login(safeUser);

      expect(jwtService.sign).toHaveBeenCalledWith({
        sub: user.id,
        restaurantId: user.restaurantId,
        role: user.role,
      });
      expect(result).toEqual({
        accessToken: 'signed.jwt.token',
        user: safeUser,
      });
    });

    it('omits the `act` claim entirely on an ordinary sign-in', () => {
      const { service, jwtService } = buildService(user);

      service.login(safeUser);

      const [payload] = jwtService.sign.mock.calls[0] as [
        Record<string, unknown>,
      ];
      expect(payload).not.toHaveProperty('act');
    });

    it('refuses an unverified account, and signs no token at all', () => {
      const { service, jwtService } = buildService(user);

      expect(() => service.login(unverifiedUser)).toThrow(
        EmailNotVerifiedException,
      );

      // The point of putting the check here rather than in a guard: the
      // account doesn't get a token that fails later, it gets no token.
      // If this ever starts passing, an unverified session exists.
      expect(jwtService.sign).not.toHaveBeenCalled();
    });

    it('says why it refused, so the sign-in screen can offer a resend', () => {
      const { service } = buildService(user);

      try {
        service.login(unverifiedUser);
        throw new Error('expected login to throw');
      } catch (error) {
        expect(error).toBeInstanceOf(EmailNotVerifiedException);
        expect(
          (error as EmailNotVerifiedException).getResponse(),
        ).toMatchObject({ error: EMAIL_NOT_VERIFIED_CODE });
      }
    });
  });

  describe('register', () => {
    const signup = {
      restaurantName: 'Chez Test',
      // Required since the free trial started being claimed against the
      // business rather than the account — see RegisterDto.
      restaurantPhone: '0555 01 02 03',
      name: 'Test Manager',
      email: 'manager@example.test',
      password,
    };

    it('mails a verification link and hands back no session', async () => {
      const { service, mailService, authTokens, jwtService } =
        buildService(null);

      const result = await service.register(signup);

      expect(authTokens.issue).toHaveBeenCalledWith(
        unverifiedUser.id,
        AuthTokenType.EMAIL_VERIFICATION,
        expect.any(Number),
      );
      expect(mailService.sendEmailVerification).toHaveBeenCalledWith(
        { email: unverifiedUser.email, name: unverifiedUser.name },
        'raw-token',
        24,
      );

      // No accessToken anywhere in the response, and nothing was signed.
      expect(result).toEqual({
        email: signup.email,
        verificationRequired: true,
      });
      expect(jwtService.sign).not.toHaveBeenCalled();
    });

    it('still succeeds when the email could not be sent', async () => {
      const { service, mailService } = buildService(null);
      mailService.sendEmailVerification.mockResolvedValue(false);

      // Nothing to roll back: an account nobody can get into is exactly
      // what an unverified account already is, and resend exists.
      await expect(service.register(signup)).resolves.toEqual({
        email: signup.email,
        verificationRequired: true,
      });
    });

    it('answers identically for an address that already has an account', async () => {
      const fresh = buildService(null);
      const duplicate = buildService(user);
      duplicate.usersService.registerRestaurantOwner.mockRejectedValue(
        new EmailAlreadyRegisteredError(signup.email),
      );

      const freshResult = await fresh.service.register(signup);
      const duplicateResult = await duplicate.service.register(signup);

      // Byte-for-byte identical: this is the enumeration defence. A
      // caller must not be able to tell which branch ran.
      expect(duplicateResult).toEqual(freshResult);
    });

    it('resends the link when the existing account never confirmed', async () => {
      // Almost always the same person trying again because the first
      // mail was lost. Telling them "you already have an account" while
      // withholding the link that would let them use it is a maze.
      const { service, usersService, mailService } = buildService({
        ...user,
        emailVerifiedAt: null,
      });
      usersService.registerRestaurantOwner.mockRejectedValue(
        new EmailAlreadyRegisteredError(signup.email),
      );

      await service.register(signup);

      expect(mailService.sendEmailVerification).toHaveBeenCalledWith(
        { email: user.email, name: user.name },
        'raw-token',
        24,
      );
      expect(mailService.sendAccountExistsNotice).not.toHaveBeenCalled();
    });

    it('warns the existing account instead of mailing a second verification link', async () => {
      const { service, usersService, mailService, authTokens } =
        buildService(user);
      usersService.registerRestaurantOwner.mockRejectedValue(
        new EmailAlreadyRegisteredError(signup.email),
      );

      await service.register(signup);

      expect(mailService.sendAccountExistsNotice).toHaveBeenCalledWith({
        email: user.email,
        name: user.name,
      });
      // No verification link, and no token minted against somebody
      // else's account — the notice deliberately carries no credential.
      expect(mailService.sendEmailVerification).not.toHaveBeenCalled();
      expect(authTokens.issue).not.toHaveBeenCalled();
    });

    it('sends exactly one email on both paths, so delivery is not the tell', async () => {
      const fresh = buildService(null);
      const duplicate = buildService(user);
      duplicate.usersService.registerRestaurantOwner.mockRejectedValue(
        new EmailAlreadyRegisteredError(signup.email),
      );

      await fresh.service.register(signup);
      await duplicate.service.register(signup);

      const freshSends =
        fresh.mailService.sendEmailVerification.mock.calls.length +
        fresh.mailService.sendAccountExistsNotice.mock.calls.length;
      const duplicateSends =
        duplicate.mailService.sendEmailVerification.mock.calls.length +
        duplicate.mailService.sendAccountExistsNotice.mock.calls.length;

      expect(freshSends).toBe(1);
      expect(duplicateSends).toBe(1);
    });

    it('propagates a genuine failure rather than reporting success', async () => {
      const { service, usersService } = buildService(null);
      usersService.registerRestaurantOwner.mockRejectedValue(
        new Error('database is on fire'),
      );

      // Only EmailAlreadyRegisteredError is absorbed into the uniform
      // response. Everything else must surface as a 500, not as a
      // cheerful "check your inbox" for an account that was never made.
      await expect(service.register(signup)).rejects.toThrow(
        'database is on fire',
      );
    });
  });

  describe('resendVerification', () => {
    it('resolves silently for an address with no account', async () => {
      const { service, authTokens, mailService } = buildService(null);

      await expect(
        service.resendVerification('nobody@example.test'),
      ).resolves.toBeUndefined();

      expect(authTokens.issue).not.toHaveBeenCalled();
      expect(mailService.sendEmailVerification).not.toHaveBeenCalled();
    });

    it('resolves silently for an account that is already verified', async () => {
      const { service, authTokens, mailService } = buildService(user);

      await expect(
        service.resendVerification(user.email),
      ).resolves.toBeUndefined();

      // Indistinguishable from the unknown-address case above, which is
      // the point — neither may reveal anything about the address.
      expect(authTokens.issue).not.toHaveBeenCalled();
      expect(mailService.sendEmailVerification).not.toHaveBeenCalled();
    });

    it('mails a fresh link to an account that is still waiting', async () => {
      const { service, mailService } = buildService({
        ...user,
        emailVerifiedAt: null,
      });

      await service.resendVerification(user.email);

      expect(mailService.sendEmailVerification).toHaveBeenCalledWith(
        { email: user.email, name: user.name },
        'raw-token',
        24,
      );
    });
  });

  describe('sendVerificationEmail', () => {
    it('does nothing for an account that is already verified', async () => {
      const { service, authTokens, mailService } = buildService(user);

      await service.sendVerificationEmail({
        ...safeUser,
        emailVerifiedAt: new Date(),
      });

      expect(authTokens.issue).not.toHaveBeenCalled();
      expect(mailService.sendEmailVerification).not.toHaveBeenCalled();
    });
  });

  describe('forgotPassword', () => {
    it('resolves silently for an address with no account, and sends nothing', async () => {
      const { service, authTokens, mailService } = buildService(null);

      await expect(
        service.forgotPassword('nobody@example.test'),
      ).resolves.toBeUndefined();

      expect(authTokens.issue).not.toHaveBeenCalled();
      expect(mailService.sendPasswordReset).not.toHaveBeenCalled();
    });

    it('mails a reset link, unattributed, when the account exists', async () => {
      const { service, mailService } = buildService(user);

      await service.forgotPassword(user.email);

      expect(mailService.sendPasswordReset).toHaveBeenCalledWith(
        { email: user.email, name: user.name },
        'raw-token',
        60,
        undefined,
      );
    });

    it('names the requester when an Owner starts the reset', async () => {
      const { service, mailService } = buildService(user);

      await service.sendPasswordResetEmail(user, 'Aïcha the Owner');

      expect(mailService.sendPasswordReset).toHaveBeenCalledWith(
        expect.anything(),
        'raw-token',
        60,
        'Aïcha the Owner',
      );
    });
  });

  describe('resetPassword', () => {
    it('redeems the token, sets the password, verifies the address and signs in', async () => {
      const { service, usersService, authTokens } = buildService(user);

      const result = await service.resetPassword('raw-token', 'a-new-password');

      expect(authTokens.consume).toHaveBeenCalledWith(
        'raw-token',
        AuthTokenType.PASSWORD_RESET,
      );
      expect(usersService.setPassword).toHaveBeenCalledWith(
        'user-1',
        'a-new-password',
      );
      // Clicking a link that only arrived by email proves the address.
      expect(usersService.markEmailVerified).toHaveBeenCalledWith('user-1');
      expect(result.accessToken).toBe('signed.jwt.token');
    });

    it('never touches the password when the token is rejected', async () => {
      const { service, usersService, authTokens } = buildService(user);
      authTokens.consume.mockRejectedValue(new BadRequestException('nope'));

      await expect(
        service.resetPassword('stale-token', 'a-new-password'),
      ).rejects.toThrow(BadRequestException);

      expect(usersService.setPassword).not.toHaveBeenCalled();
    });
  });

  describe('setStaffPassword', () => {
    it('retires any outstanding reset link so it cannot be used to undo the change', async () => {
      const { service, usersService, authTokens } = buildService(user);

      await service.setStaffPassword('user-1', 'a-new-password');

      expect(usersService.setPassword).toHaveBeenCalledWith(
        'user-1',
        'a-new-password',
      );
      expect(authTokens.invalidateAll).toHaveBeenCalledWith(
        'user-1',
        AuthTokenType.PASSWORD_RESET,
      );
    });
  });

  describe('impersonate', () => {
    const owner: AuthenticatedUser = {
      id: 'owner-1',
      restaurantId: 'restaurant-1',
      email: 'owner@example.test',
      name: 'Test Owner',
      role: StaffRole.OWNER,
      emailVerifiedAt: verifiedAt,
      createdAt: new Date('2026-01-01'),
      updatedAt: new Date('2026-01-01'),
      impersonatedBy: null,
    };

    it('signs a token carrying the target’s role and the actor in `act`', () => {
      const { service, jwtService } = buildService(user);

      const result = service.impersonate(owner, safeUser);

      expect(jwtService.sign).toHaveBeenCalledWith(
        {
          sub: safeUser.id,
          restaurantId: safeUser.restaurantId,
          // The target's role, not the Owner's — impersonating a Manager
          // must not confer Owner permissions.
          role: StaffRole.MANAGER,
          act: owner.id,
        },
        { expiresIn: '1h' },
      );
      expect(result.user).toEqual(safeUser);
    });

    it('refuses to chain: an already-impersonated session cannot impersonate again', () => {
      const { service, jwtService } = buildService(user);

      expect(() =>
        service.impersonate(
          { ...owner, impersonatedBy: 'someone-else' },
          safeUser,
        ),
      ).toThrow(ForbiddenException);
      expect(jwtService.sign).not.toHaveBeenCalled();
    });

    it('refuses to impersonate yourself', () => {
      const { service } = buildService(user);

      expect(() =>
        service.impersonate({ ...owner, id: safeUser.id }, safeUser),
      ).toThrow(BadRequestException);
    });

    it('refuses an unverified target, closing the other token-minting route', () => {
      const { service, jwtService } = buildService(user);

      // Unreachable in practice — staff accounts are created verified —
      // but this is the one place besides login() that signs a token,
      // and the gate has to hold at both.
      expect(() => service.impersonate(owner, unverifiedUser)).toThrow(
        EmailNotVerifiedException,
      );
      expect(jwtService.sign).not.toHaveBeenCalled();
    });
  });
});
