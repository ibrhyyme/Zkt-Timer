/**
 * In-memory stand-in for the tables behind saved solves, for tests without a database.
 *
 * It enforces the unique index on (user_id, profile_place) after every statement, as PostgreSQL
 * does, and starts a query only when it is awaited or its transaction runs, as Prisma does.
 */

function matches(row: any, where: any = {}): boolean {
	return Object.entries<any>(where).every(([key, rule]) => {
		const value = row[key];
		if (rule === null || typeof rule !== 'object' || rule instanceof Date) return value === rule;
		if ('in' in rule) return rule.in.includes(value);
		if ('lt' in rule) return value < rule.lt;
		if ('not' in rule) return value !== rule.not;
		throw new Error(`Rule not supported: ${JSON.stringify(rule)}`);
	});
}

function pick(row: any, select: any): any {
	const out: any = {};
	for (const key of Object.keys(select)) out[key] = select[key] === true ? row[key] : pick(row[key], select[key].select);
	return out;
}

// Prisma queries start when awaited (or when $transaction runs them), not when they are built.
function lazy(run: () => any) {
	let started: Promise<any> | null = null;
	const start = () => (started ||= (async () => run())());
	return {run, then: (ok: any, fail: any) => start().then(ok, fail)};
}

export function fakeSavedSolveDb() {
	const solves: any[] = [];
	const deleted: any[] = [];
	let saved: any[] = [];

	function checkPlaces() {
		const taken = new Set<string>();
		for (const row of saved) {
			if (row.profile_place === null) continue;
			const key = `${row.user_id}:${row.profile_place}`;
			if (taken.has(key)) throw Object.assign(new Error('Unique constraint failed'), {code: 'P2002'});
			taken.add(key);
		}
	}

	const prisma: any = {
		solve: {
			findMany: ({where, select}: any) => lazy(() => solves.filter((s) => matches(s, where)).map((s) => pick(s, select))),
		},
		deletedRecord: {
			findMany: ({where, select}: any) => lazy(() => deleted.filter((d) => matches(d, where)).map((d) => pick(d, select))),
		},
		savedSolve: {
			count: ({where}: any) => lazy(() => saved.filter((r) => matches(r, where)).length),
			findMany: ({where, orderBy, take, select}: any) =>
				lazy(() => {
					const rows = saved.filter((r) => matches(r, where));
					for (const [key, dir] of Object.entries<any>(orderBy || {})) {
						rows.sort((a, b) => (a[key] - b[key]) * (dir === 'asc' ? 1 : -1));
					}
					return rows
						.slice(0, take ?? rows.length)
						.map((r) => pick({...r, solve: solves.find((s) => s.id === r.solve_id)}, select));
				}),
			createMany: ({data, skipDuplicates}: any) =>
				lazy(() => {
					for (const row of data) {
						if (saved.some((r) => r.solve_id === row.solve_id)) {
							if (skipDuplicates) continue;
							throw Object.assign(new Error('Unique constraint failed'), {code: 'P2002'});
						}
						saved.push({profile_place: null, ...row});
					}
				}),
			updateMany: ({where, data}: any) =>
				lazy(() => {
					const rows = saved.filter((r) => matches(r, where));
					rows.forEach((r) => Object.assign(r, data));
					checkPlaces();
					return {count: rows.length};
				}),
		},
		$transaction: async (steps: any[]) => {
			const before = saved.map((r) => ({...r}));
			try {
				for (const step of steps) await step.run();
			} catch (e) {
				saved = before;
				throw e;
			}
		},
	};

	return {prisma, solves, deleted, rows: () => saved};
}
