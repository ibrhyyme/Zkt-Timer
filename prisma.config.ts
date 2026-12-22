// Read by the Prisma CLI only (generate, db push). The CLI does not load .env by itself.
import 'dotenv/config';
import {defineConfig} from 'prisma/config';

export default defineConfig({
	schema: 'schema.prisma',
	// Not prisma's env() helper: it throws when the variable is missing, and `generate` runs
	// without one in CI and in the Docker builder.
	datasource: {url: process.env.DATABASE_URL ?? ''},
});
