import { ConflictException, ForbiddenException } from '@nestjs/common';
import { Prisma, StaffRole } from '@prisma/client';
import { AccountProvisioningService } from '../auth/account-provisioning.service';
import { SupabaseAdminService } from '../auth/supabase/supabase-admin.service';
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

/** The id the provisioning stub below hands to the insert callback. */
const AUTH_USER_ID = 'auth-user-1';

/**
 * Creating a staff account now mints the Supabase identity first and
 * inserts the Postgres row inside a callback, so that a row which never
 * materialises leaves no identity behind (see
 * AccountProvisioningService.withAuthUser).
 *
 * The stub runs the callback against a fixed id and lets any failure
 * propagate untouched, which is precisely the contract the cases below
 * rely on: the real implementation deletes the identity and re-throws the
 * *original* error, so every "reports a duplicate as a conflict"
 * assertion here is really asserting that the original error survives the
 * wrapper unchanged.
 */
function stubProvisioning() {
  return {
    withAuthUser: jest.fn(
      (_input: unknown, work: (authUserId: string) => Promise<unknown>) =>
        work(AUTH_USER_ID),
    ),
  } as unknown as AccountProvisioningService;
}

/**
 * Only `deleteUser` is reached directly — account *creation* goes through
 * the provisioning collaborator above, which owns the Supabase call.
 */
function stubSupabase() {
  return {
    deleteUser: jest.fn().mockResolvedValue(undefined),
  } as unknown as SupabaseAdminService;
}

function buildService(
  prisma: PrismaService,
  supabase: SupabaseAdminService = stubSupabase(),
): UsersService {
  return new UsersService(
    prisma,
    stubSubscriptions(),
    supabase,
    stubProvisioning(),
  );
}

describe('UsersService', () => {
  describe('assertCanManageRole', () => {
    const service = buildService({} as unknown as PrismaService);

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
      const service = buildService(prisma);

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
      const service = buildService(prisma);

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
      const service = buildService(prisma);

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

      await buildService(prisma).createStaffUser('r1', newCook);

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
        const service = buildService(prisma);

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
      const service = buildService(prisma);

      await expect(service.removeStaffUser('r1', 'u1')).rejects.toThrow(
        /not found/,
      );
      expect(deleteUser).not.toHaveBeenCalled();
    });

    /**
     * Removing an employee has to remove the credential too. Deleting
     * only the Postgres row would leave a working Supabase identity for
     * an address the restaurant believes it has revoked — sign-in would
     * still succeed, and the account would fail open at
     * AuthService.login's orphan check rather than at the password.
     *
     * Postgres first, Supabase second, for the reason spelled out on
     * AccountProvisioningService.reclaimEmail: if the second delete
     * fails, what survives is an auth-only orphan the sweep can find,
     * whereas the reverse order frees the address while the row that
     * owns it is still there.
     */
    it('deletes the Supabase identity alongside the row', async () => {
      const prismaDelete = jest.fn().mockResolvedValue(undefined);
      const prisma = {
        user: {
          findUnique: jest.fn().mockResolvedValue({
            id: 'u1',
            restaurantId: 'r1',
            email: 'cook@example.test',
            name: 'New Cook',
            role: StaffRole.KITCHEN_STAFF,
            emailVerifiedAt: null,
            createdAt: new Date('2026-01-01'),
            updatedAt: new Date('2026-01-01'),
          }),
          delete: prismaDelete,
        },
      } as unknown as PrismaService;
      // Held as its own reference rather than reached for through the
      // service: `expect(supabase.deleteUser)` detaches the method from
      // its object, which is exactly what the unbound-method rule is
      // there to catch.
      const deleteIdentity = jest.fn().mockResolvedValue(undefined);
      const service = buildService(prisma, {
        deleteUser: deleteIdentity,
      } as unknown as SupabaseAdminService);

      await service.removeStaffUser('r1', 'u1');

      expect(prismaDelete).toHaveBeenCalledWith({ where: { id: 'u1' } });
      // Same id in both stores — the pairing the migration replaced the
      // foreign key with (see the User.id comment in schema.prisma).
      expect(deleteIdentity).toHaveBeenCalledWith('u1');
    });
  });
});
