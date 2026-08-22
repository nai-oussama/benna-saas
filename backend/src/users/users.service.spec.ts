import { ConflictException, ForbiddenException } from '@nestjs/common';
import { Prisma, StaffRole } from '@prisma/client';
import { PrismaService } from '../database';
import { SubscriptionsService } from '../subscriptions/subscriptions.service';
import { SafeUser } from './safe-user';
import { UsersService } from './users.service';

function actor(role: StaffRole): SafeUser {
  return {
    id: 'actor-1',
    restaurantId: 'restaurant-1',
    email: 'actor@example.test',
    name: 'Actor',
    role,
    emailVerifiedAt: null,
    createdAt: new Date('2026-01-01'),
    updatedAt: new Date('2026-01-01'),
  };
}

/**
 * Registration now provisions the new restaurant's trial in the same
 * transaction (see UsersService.registerRestaurantOwner), so the service
 * takes a billing collaborator. None of the tests in this file are about
 * that, so it is stubbed to a no-op; provisioning has its own unit tests
 * in src/subscriptions and its own e2e coverage.
 */
function stubSubscriptions() {
  return {
    provision: jest.fn().mockResolvedValue(undefined),
  } as unknown as SubscriptionsService;
}

describe('UsersService', () => {
  describe('assertCanManageRole', () => {
    const service = new UsersService(
      {} as unknown as PrismaService,
      stubSubscriptions(),
    );

    it('lets an Owner create any hall-staff role', () => {
      for (const target of [
        StaffRole.MANAGER,
        StaffRole.SERVER,
        StaffRole.KITCHEN_STAFF,
      ]) {
        expect(() =>
          service.assertCanManageRole(actor(StaffRole.OWNER), target),
        ).not.toThrow();
      }
    });

    it('stops a Manager from minting peers — only the floor roles they supervise', () => {
      for (const target of [StaffRole.SERVER, StaffRole.KITCHEN_STAFF]) {
        expect(() =>
          service.assertCanManageRole(actor(StaffRole.MANAGER), target),
        ).not.toThrow();
      }
      expect(() =>
        service.assertCanManageRole(
          actor(StaffRole.MANAGER),
          StaffRole.MANAGER,
        ),
      ).toThrow(ForbiddenException);
    });

    it('never allows Owner or System Admin accounts to be managed here', () => {
      for (const target of [StaffRole.OWNER, StaffRole.SYSTEM_ADMIN]) {
        expect(() =>
          service.assertCanManageRole(actor(StaffRole.SYSTEM_ADMIN), target),
        ).toThrow(ForbiddenException);
      }
    });
  });

  describe('createStaffUser', () => {
    const newCook = {
      email: 'cook@example.test',
      password: 'a-long-enough-password',
      name: 'New Cook',
      role: StaffRole.KITCHEN_STAFF,
      emailVerifiedAt: null,
    };

    function uniqueViolation(target?: string[] | string) {
      return new Prisma.PrismaClientKnownRequestError(
        'Unique constraint failed',
        { code: 'P2002', clientVersion: 'test', meta: { target } },
      );
    }

    it('reports a duplicate email as a conflict rather than a raw Prisma error', async () => {
      const prisma = {
        restaurant: { findUnique: jest.fn().mockResolvedValue({ id: 'r1' }) },
        user: {
          findFirst: jest.fn().mockResolvedValue(null),
          create: jest.fn().mockRejectedValue(uniqueViolation(['email'])),
        },
      } as unknown as PrismaService;
      const service = new UsersService(prisma, stubSubscriptions());

      await expect(
        service.createStaffUser('r1', { ...newCook, email: 'taken@e.test' }),
      ).rejects.toThrow(/already registered/);
    });

    it('refuses a second account for a role the restaurant already filled', async () => {
      const create = jest.fn();
      const prisma = {
        restaurant: { findUnique: jest.fn().mockResolvedValue({ id: 'r1' }) },
        user: {
          findFirst: jest.fn().mockResolvedValue({ id: 'existing-cook' }),
          create,
        },
      } as unknown as PrismaService;
      const service = new UsersService(prisma, stubSubscriptions());

      await expect(service.createStaffUser('r1', newCook)).rejects.toThrow(
        ConflictException,
      );
      // Rejected before hashing/inserting, so nothing is written.
      expect(create).not.toHaveBeenCalled();
    });

    it('lets a restaurant hire as many servers as it likes, unlike every other role', async () => {
      const create = jest.fn().mockResolvedValue({
        id: 'u2',
        restaurantId: 'r1',
        email: 'yacine@example.test',
        name: 'Yacine',
        role: StaffRole.SERVER,
        roleSlot: null,
        createdAt: new Date('2026-01-01'),
        updatedAt: new Date('2026-01-01'),
      });
      // A server already works here — for any other role this would be
      // the 409 above.
      const findFirst = jest.fn().mockResolvedValue({ id: 'existing-server' });
      const prisma = {
        restaurant: { findUnique: jest.fn().mockResolvedValue({ id: 'r1' }) },
        user: { findFirst, create },
      } as unknown as PrismaService;
      const service = new UsersService(prisma, stubSubscriptions());

      const result = await service.createStaffUser('r1', {
        email: 'yacine@example.test',
        password: 'a-long-enough-password',
        name: 'Yacine',
        role: StaffRole.SERVER,
      });

      expect(result.role).toBe(StaffRole.SERVER);
      // Servers are exempt, so the slot is never even queried.
      expect(findFirst).not.toHaveBeenCalled();
      // NULL slot is what opts the row out of the unique index.
      const [[createCall]] = create.mock.calls as [
        [{ data: { roleSlot: StaffRole | null } }],
      ];
      expect(createCall.data.roleSlot).toBeNull();
    });

    it('stamps the slot for single-seat roles so the index still binds them', async () => {
      const create = jest.fn().mockResolvedValue({
        id: 'u3',
        restaurantId: 'r1',
        email: 'cook@example.test',
        name: 'New Cook',
        role: StaffRole.KITCHEN_STAFF,
        roleSlot: StaffRole.KITCHEN_STAFF,
        createdAt: new Date('2026-01-01'),
        updatedAt: new Date('2026-01-01'),
      });
      const prisma = {
        restaurant: { findUnique: jest.fn().mockResolvedValue({ id: 'r1' }) },
        user: { findFirst: jest.fn().mockResolvedValue(null), create },
      } as unknown as PrismaService;

      await new UsersService(prisma, stubSubscriptions()).createStaffUser(
        'r1',
        newCook,
      );

      const [[createCall]] = create.mock.calls as [
        [{ data: { roleSlot: StaffRole | null } }],
      ];
      expect(createCall.data.roleSlot).toBe(StaffRole.KITCHEN_STAFF);
    });

    it('names the role when the unique index catches a concurrent create', async () => {
      // Both requests read an empty slot; the loser gets P2002 from the
      // index instead, and must not be reported as a duplicate email.
      for (const target of [
        ['restaurantId', 'roleSlot'],
        'users_restaurantId_roleSlot_key',
      ]) {
        const prisma = {
          restaurant: { findUnique: jest.fn().mockResolvedValue({ id: 'r1' }) },
          user: {
            findFirst: jest.fn().mockResolvedValue(null),
            create: jest.fn().mockRejectedValue(uniqueViolation(target)),
          },
        } as unknown as PrismaService;
        const service = new UsersService(prisma, stubSubscriptions());

        await expect(service.createStaffUser('r1', newCook)).rejects.toThrow(
          /already has a Kitchen Staff account/,
        );
      }
    });
  });

  describe('removeStaffUser', () => {
    it('treats a staff id from another restaurant as not found', async () => {
      const deleteUser = jest.fn();
      const prisma = {
        user: {
          findUnique: jest
            .fn()
            .mockResolvedValue({ id: 'u1', restaurantId: 'other-restaurant' }),
          delete: deleteUser,
        },
      } as unknown as PrismaService;
      const service = new UsersService(prisma, stubSubscriptions());

      await expect(service.removeStaffUser('r1', 'u1')).rejects.toThrow(
        /not found/,
      );
      expect(deleteUser).not.toHaveBeenCalled();
    });
  });
});
