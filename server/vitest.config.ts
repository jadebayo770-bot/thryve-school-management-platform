import { defineConfig } from 'vitest/config';

// The tests truncate the test database before they run.
// Point TEST_DATABASE_URL at an EMPTY, throwaway database. Never use a database with real data.
const testDatabaseUrl =
  process.env.TEST_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:5432/thryve_test?schema=public';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    fileParallelism: false,
    sequence: { concurrent: false },
    testTimeout: 30000,
    hookTimeout: 60000,
    env: {
      NODE_ENV: 'test',
      DATABASE_URL: testDatabaseUrl,
      BCRYPT_ROUNDS: '4',
      COOKIE_SECURE: 'false',
      EXPOSE_DEV_RESET_TOKEN: 'true',
      UPLOAD_DIR: './test-uploads',
      APP_ORIGIN: 'http://localhost:5173',
    },
  },
});
