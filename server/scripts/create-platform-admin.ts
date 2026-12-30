import 'dotenv/config';
import bcrypt from 'bcryptjs';
import { prisma } from '../src/db.js';

async function main() {
  const email = process.env.PLATFORM_ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.PLATFORM_ADMIN_PASSWORD;

  // Production safety checks
  if (process.env.NODE_ENV !== 'production') {
    throw new Error('This script must run in production mode.');
  }

  if (!process.env.DATABASE_URL) {
    throw new Error('DATABASE_URL is missing.');
  }

  if (!email || !password) {
    throw new Error(
      'PLATFORM_ADMIN_EMAIL and PLATFORM_ADMIN_PASSWORD must be configured.',
    );
  }

  if (password.length < 16) {
    throw new Error('The admin password must contain at least 16 characters.');
  }

  console.log('Checking whether the Platform Admin account already exists...');

  const existingUser = await prisma.user.findUnique({
    where: { email },
  });

  if (existingUser) {
    throw new Error(
      'An account with this email already exists. No changes were made.',
    );
  }

  const passwordHash = await bcrypt.hash(password, 12);

  const admin = await prisma.user.create({
    data: {
      firstName: 'Joseph',
      lastName: 'Adebayo',
      email,
      passwordHash,
      role: 'PLATFORM_ADMIN',
      schoolId: null,
      isActive: true,
    },
    select: {
      id: true,
      firstName: true,
      lastName: true,
      email: true,
      role: true,
      isActive: true,
    },
  });

  console.log('\nPlatform Admin account created successfully.');
  console.log(admin);
}

main()
  .catch((error) => {
    console.error('\nPlatform Admin creation failed:');
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });