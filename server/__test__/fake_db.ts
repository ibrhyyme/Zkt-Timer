// A tiny in-memory stand-in for the few Prisma calls the competition crons make.
// Enough of `where` to be honest about filters and unique constraints, so a test
// can drive a whole cron tick and look at the rows it left behind.

type Row = Record<string, any>;

interface TableConfig {
	defaults?: Row;
	uniques?: string[][];
	/** include key -> how to load it */
	relations?: Record<string, {table: string; localKey: string; foreignKey: string; many?: boolean}>;
}

const comparable = (v: any) => (v instanceof Date ? v.getTime() : v);

function matchesField(value: any, cond: any): boolean {
	if (cond === undefined) return true;
	if (cond === null || typeof cond !== 'object' || cond instanceof Date) return comparable(value) === comparable(cond);
	return Object.entries(cond).every(([op, arg]: [string, any]) => {
		if (arg === undefined) return true;
		switch (op) {
			case 'in':
				return arg.includes(value);
			case 'notIn':
				return !arg.includes(value);
			case 'not':
				return !matchesField(value, arg);
			case 'lt':
				return value != null && comparable(value) < comparable(arg);
			case 'lte':
				return value != null && comparable(value) <= comparable(arg);
			case 'gt':
				return value != null && comparable(value) > comparable(arg);
			case 'gte':
				return value != null && comparable(value) >= comparable(arg);
			default:
				throw new Error(`fake_db: unsupported operator ${op}`);
		}
	});
}

export function createFakeDb(config: Record<string, TableConfig>) {
	const tables: Record<string, Row[]> = {};
	let nextId = 1;
	for (const name of Object.keys(config)) tables[name] = [];

	const flattenUnique = (where: Row): Row => {
		const out: Row = {};
		for (const [k, v] of Object.entries(where)) {
			// `user_id_competition_id: {user_id, competition_id}` -> its columns
			const compound = v && typeof v === 'object' && !(v instanceof Date) && Object.keys(v).every((part) => k.includes(part));
			if (compound) Object.assign(out, v);
			else out[k] = v;
		}
		return out;
	};

	const matches = (row: Row, where: Row = {}): boolean =>
		Object.entries(where).every(([k, cond]) => {
			if (k === 'OR') return (cond as Row[]).some((w) => matches(row, w));
			if (k === 'AND') return (cond as Row[]).every((w) => matches(row, w));
			return matchesField(row[k], cond);
		});

	const withIncludes = (name: string, row: Row, include?: Row): Row => {
		const out = {...row};
		for (const key of Object.keys(include || {})) {
			const rel = config[name].relations?.[key];
			if (!rel) continue; // already on the row (e.g. a user object)
			const found = tables[rel.table].filter((r) => r[rel.foreignKey] === row[rel.localKey]).map((r) => ({...r}));
			out[key] = rel.many ? found : found[0] ?? null;
		}
		return out;
	};

	const conflict = () => Object.assign(new Error('Unique constraint failed'), {code: 'P2002'});

	const model = (name: string) => {
		const cfg = config[name];
		const insert = (data: Row): Row => {
			const row: Row = {id: `${name}-${nextId++}`, created_at: new Date(), ...cfg.defaults};
			const nested: [string, Row[]][] = [];
			for (const [k, v] of Object.entries(data)) {
				if (cfg.relations?.[k] && v && typeof v === 'object' && 'create' in v) nested.push([k, v.create]);
				else if (v !== undefined) row[k] = v;
			}
			for (const cols of cfg.uniques || []) {
				if (tables[name].some((r) => cols.every((c) => comparable(r[c]) === comparable(row[c])))) throw conflict();
			}
			tables[name].push(row);
			for (const [k, rows] of nested) {
				const rel = cfg.relations![k];
				for (const child of rows) model(rel.table).insertRaw({...child, [rel.foreignKey]: row[rel.localKey]});
			}
			return row;
		};
		const cascade = (gone: Row[]) => {
			for (const rel of Object.values(cfg.relations || {})) {
				if (!rel.many) continue;
				const keys = new Set(gone.map((r) => r[rel.localKey]));
				tables[rel.table] = tables[rel.table].filter((r) => !keys.has(r[rel.foreignKey]));
			}
		};
		return {
			insertRaw: insert,
			findMany: jest.fn(async ({where, include, distinct}: any = {}) => {
				let rows = tables[name].filter((r) => matches(r, where));
				if (distinct) {
					const seen = new Set<string>();
					rows = rows.filter((r) => {
						const key = JSON.stringify(distinct.map((d: string) => r[d]));
						if (seen.has(key)) return false;
						seen.add(key);
						return true;
					});
				}
				return rows.map((r) => withIncludes(name, r, include));
			}),
			findUnique: jest.fn(async ({where, include}: any) => {
				const row = tables[name].find((r) => matches(r, flattenUnique(where)));
				return row ? withIncludes(name, row, include) : null;
			}),
			count: jest.fn(async ({where}: any = {}) => tables[name].filter((r) => matches(r, where)).length),
			create: jest.fn(async ({data}: any) => ({...insert(data)})),
			createMany: jest.fn(async ({data, skipDuplicates}: any) => {
				let count = 0;
				for (const d of data) {
					try {
						insert(d);
						count++;
					} catch (err) {
						if (!skipDuplicates) throw err;
					}
				}
				return {count};
			}),
			update: jest.fn(async ({where, data}: any) => {
				const row = tables[name].find((r) => matches(r, flattenUnique(where)));
				if (!row) throw Object.assign(new Error('Record not found'), {code: 'P2025'});
				for (const [k, v] of Object.entries(data)) if (v !== undefined) row[k] = v;
				return {...row};
			}),
			updateMany: jest.fn(async ({where, data}: any) => {
				const rows = tables[name].filter((r) => matches(r, where));
				for (const row of rows) for (const [k, v] of Object.entries(data)) if (v !== undefined) row[k] = v;
				return {count: rows.length};
			}),
			upsert: jest.fn(async ({where, create, update}: any) => {
				const row = tables[name].find((r) => matches(r, flattenUnique(where)));
				if (!row) return {...insert(create)};
				for (const [k, v] of Object.entries(update)) if (v !== undefined) row[k] = v;
				return {...row};
			}),
			delete: jest.fn(async ({where}: any) => {
				const gone = tables[name].filter((r) => matches(r, flattenUnique(where)));
				tables[name] = tables[name].filter((r) => !gone.includes(r));
				cascade(gone);
				return gone[0];
			}),
			deleteMany: jest.fn(async ({where}: any = {}) => {
				const gone = tables[name].filter((r) => matches(r, where));
				tables[name] = tables[name].filter((r) => !gone.includes(r));
				cascade(gone);
				return {count: gone.length};
			}),
		};
	};

	const prisma: any = {};
	for (const name of Object.keys(config)) prisma[name] = model(name);
	// The one thing a transaction is used for here: whoever takes the advisory
	// lock holds it until their transaction ends, everyone else waits.
	let lock: Promise<void> = Promise.resolve();
	prisma.$transaction = jest.fn(async (arg: any) => {
		if (typeof arg !== 'function') return Promise.all(arg);
		let release = () => {};
		const $executeRaw = async (sql: TemplateStringsArray) => {
			if (!sql.join('').includes('pg_advisory_xact_lock')) return 0;
			const before = lock;
			lock = new Promise((resolve) => (release = resolve));
			await before;
			return 1;
		};
		try {
			return await arg({...prisma, $executeRaw});
		} finally {
			release();
		}
	});

	return {prisma, rows: (name: string) => tables[name], seed: (name: string, row: Row) => model(name).insertRaw(row)};
}

/** The tables behind the per-round, follow and countdown notifications. */
export function createCompetitionDb() {
	return createFakeDb({
		wcaCompetitionNotificationState: {
			uniques: [['user_id', 'competition_id']],
			relations: {
				notified_rounds: {table: 'wcaCompetitionNotifiedRound', localKey: 'id', foreignKey: 'state_id', many: true},
				notified_countdowns: {table: 'wcaCompetitionCountdownNotified', localKey: 'id', foreignKey: 'state_id', many: true},
				user: {table: 'userAccount', localKey: 'user_id', foreignKey: 'id'},
			},
		},
		wcaCompetitionNotifiedRound: {
			defaults: {result_notified: false, finish_notified: false},
			uniques: [['state_id', 'activity_code']],
		},
		wcaCompetitionCountdownNotified: {uniques: [['state_id', 'days_before']]},
		competitionFollow: {
			defaults: {followed_wca_id: null},
			uniques: [['user_id', 'competition_id', 'followed_registrant_id']],
			relations: {
				notified_rounds: {table: 'competitionFollowNotifiedRound', localKey: 'id', foreignKey: 'follow_id', many: true},
				notified_countdowns: {table: 'competitionFollowCountdownNotified', localKey: 'id', foreignKey: 'follow_id', many: true},
				user: {table: 'userAccount', localKey: 'user_id', foreignKey: 'id'},
			},
		},
		competitionFollowNotifiedRound: {
			defaults: {result_notified: false, finish_notified: false},
			uniques: [['follow_id', 'activity_code']],
		},
		competitionFollowCountdownNotified: {uniques: [['follow_id', 'days_before']]},
		competitionLifecycleWatch: {uniques: [['competition_id']]},
		competitionLifecycleState: {defaults: {registrant_id: null}, uniques: [['user_id', 'competition_id']]},
		archivedWcaCompetition: {defaults: {is_frozen: false, last_synced_at: new Date(0)}, uniques: [['id']]},
		userAccount: {},
		notification: {},
		wcaRecordScanState: {defaults: {last_scanned_at: new Date(0)}, uniques: [['competition_id']]},
		wcaRecordSeen: {uniques: [['competition_id', 'signature']]},
		recordWatch: {relations: {user: {table: 'userAccount', localKey: 'user_id', foreignKey: 'id'}}},
	});
}
