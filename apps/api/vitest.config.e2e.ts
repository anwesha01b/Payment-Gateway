import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['**/*.e2e-spec.ts'],
    // The files share one database and one set of rate-limit counters, so they
    // run one after another rather than interfering with each other.
    fileParallelism: false,
    // These tests do real work: database writes, HTTP calls and deliberately slow
    // password hashing. The default 5 seconds is too tight on a busy or slow machine.
    testTimeout: 30_000,
    hookTimeout: 60_000,
    // Tests run the background jobs by hand, so each step is deterministic.
    env: { WORKERS_ENABLED: 'false' },
  },
});
