// First on purpose: Prisma no longer loads .env, and modules imported after this one read
// process.env while they load.
import 'dotenv/config';
import {PrismaClient} from '@prisma/client';
import {PrismaPg} from '@prisma/adapter-pg';

let prisma: PrismaClient;

export function initPrisma() {
	// The pg driver's own defaults wait forever for a free connection. It also ignores pool
	// parameters in DATABASE_URL (connection_limit, pool_timeout), so they are set here.
	const adapter = new PrismaPg({
		connectionString: process.env.DATABASE_URL,
		// Same as Prisma 4 on production: physical cores (2) x 2 + 1.
		max: 5,
		connectionTimeoutMillis: 10_000,
		idleTimeoutMillis: 300_000,
	});
	// Array transactions are cut off too (default 5 s): deleting an account or a session with
	// tens of thousands of solves takes longer than that.
	prisma = new PrismaClient({adapter, transactionOptions: {maxWait: 10_000, timeout: 60_000}});
}

export function getPrisma() {
	return prisma;
}
