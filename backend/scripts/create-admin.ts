/**
 * Creates the platform's SYSTEM_ADMIN account — the one account a fresh,
 * empty database needs, since everyone else signs up or is invited.
 *
 *   npm run create:admin -- <email> "<name>" <password-file>
 *
 * The password is generated here, written only to <password-file>
 * (mode 600) and never printed, so it doesn't end up in terminal
 * scrollback or CI logs. Sign in with it once and change it.
 *
 * Unlike prisma/seed.ts this is safe against production: it creates no
 * demo data and no published password.
 */
import 'dotenv/config';
import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient, StaffRole } from '@prisma/client';
import { createClient } from '@supabase/supabase-js';
import { roleSlotFor } from '../src/users/staff-roles';

async function main(): Promise<void> {
  const [email, name, passwordFile] = process.argv.slice(2);

  if (!email || !name || !passwordFile) {
    throw new Error(
      'Usage: npm run create:admin -- <email> "<name>" <password-file>',
    );
  }

  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
  });
  const supabase = createClient(
    process.env.SUPABASE_URL ?? '',
    process.env.SUPABASE_SERVICE_ROLE_KEY ?? '',
    { auth: { persistSession: false, autoRefreshToken: false } },
  );

  try {
    if (await prisma.user.findUnique({ where: { email } })) {
      throw new Error(`${email} already has an account`);
    }

    const password = randomBytes(18).toString('base64url');
    const { data, error } = await supabase.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
    });

    if (error || !data.user) {
      throw new Error(`Supabase createUser failed: ${error?.message}`);
    }

    await prisma.user.create({
      data: {
        id: data.user.id,
        email,
        name,
        role: StaffRole.SYSTEM_ADMIN,
        roleSlot: roleSlotFor(StaffRole.SYSTEM_ADMIN),
        restaurantId: null,
        emailVerifiedAt: new Date(),
      },
    });

    writeFileSync(passwordFile, `${email}\n${password}\n`, { mode: 0o600 });
    console.log(
      `Created SYSTEM_ADMIN ${email}; password written to ${passwordFile}`,
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
