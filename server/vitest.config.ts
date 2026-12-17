import { defineConfig } from 'vitest/config';
import { config } from 'dotenv';

config({ path: '.env.test' });
if (!process.env.DATABASE_URL || !new URL(process.env.DATABASE_URL).pathname.endsWith('_test')) {
  throw new Error('Use a separate database with a name ending in _test. Set DATABASE_URL in server/.env.test.');
}

export default defineConfig({
  test: {
    fileParallelism: false,
    testTimeout: 20000,
    coverage: {
      provider: 'v8',
      include: ['src/lib/*.ts'],
      thresholds: { lines: 80, functions: 80, statements: 80, branches: 80 }
    }
  }
});
