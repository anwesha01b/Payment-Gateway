import { existsSync } from 'node:fs';
import { defineConfig } from 'prisma/config';

if (existsSync('.env')) {
  process.loadEnvFile('.env');
}

const databaseUrl = process.env.DATABASE_URL;

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
  },
  // Only commands that talk to the database (migrate) need its address.
  // Generating the client, which runs on every install, must work without one:
  // on a fresh checkout, and while building an image, there is no database yet.
  ...(databaseUrl ? { datasource: { url: databaseUrl } } : {}),
});
