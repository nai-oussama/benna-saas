import { UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { StaffRole, User } from '@prisma/client';
import { hashPassword } from '../common/utils/password.util';
import { SafeUser } from '../users/safe-user';
import { UsersService } from '../users/users.service';
import { AuthService } from './auth.service';

describe('AuthService', () => {
  const password = 'correct-horse-battery-staple';
  let user: User;
  let safeUser: SafeUser;

  beforeAll(async () => {
    const passwordHash = await hashPassword(password);
    user = {
      id: 'user-1',
      restaurantId: 'restaurant-1',
      email: 'manager@example.test',
      passwordHash,
      name: 'Test Manager',
      role: StaffRole.MANAGER,
      createdAt: new Date('2026-01-01'),
      updatedAt: new Date('2026-01-01'),
    };
    safeUser = {
      id: user.id,
      restaurantId: user.restaurantId,
      email: user.email,
      name: user.name,
      role: user.role,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
    };
  });

  function buildService(foundUser: User | null): {
    service: AuthService;
    jwtService: { sign: jest.Mock };
  } {
    const usersService = {
      findByEmail: jest.fn().mockResolvedValue(foundUser),
    } as unknown as UsersService;
    const jwtService = {
      sign: jest.fn().mockReturnValue('signed.jwt.token'),
    };

    return {
      service: new AuthService(
        usersService,
        jwtService as unknown as JwtService,
      ),
      jwtService,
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
  });
});
