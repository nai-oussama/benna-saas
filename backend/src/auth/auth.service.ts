import { Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { comparePassword } from '../common/utils/password.util';
import { SafeUser, toSafeUser } from '../users/safe-user';
import { UsersService } from '../users/users.service';
import { JwtPayload } from './strategies/jwt.strategy';

export interface LoginResult {
  accessToken: string;
  user: SafeUser;
}

@Injectable()
export class AuthService {
  constructor(
    private readonly usersService: UsersService,
    private readonly jwtService: JwtService,
  ) {}

  async validateUser(email: string, password: string): Promise<SafeUser> {
    const user = await this.usersService.findByEmail(email);

    // Identical error whether the email doesn't exist or the password is
    // wrong — never reveal which one, that's a user-enumeration leak.
    if (!user || !(await comparePassword(password, user.passwordHash))) {
      throw new UnauthorizedException('Invalid email or password');
    }

    return toSafeUser(user);
  }

  login(user: SafeUser): LoginResult {
    const payload: JwtPayload = {
      sub: user.id,
      restaurantId: user.restaurantId,
      role: user.role,
    };

    return {
      accessToken: this.jwtService.sign(payload),
      user,
    };
  }
}
