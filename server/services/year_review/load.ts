import {getPrisma} from '../../database';
import {createRedisKey, fetchDataFromCache, RedisNamespace} from '../redis';
import {ZktFederationService} from '../ZktFederationService';
import {WcaResultResolver} from '../../resolvers/WcaResult.resolver';
import {logger} from '../logger';
import {
	BattleYearStats,
	computeBattleYear,
	computeTimerYear,
	computeWcaYear,
	computeZktYear,
	eventOfBucket,
	FederationYearStats,
	pickPersona,
	priorBestsByEvent,
	ReviewSolveRow,
	safeTimeZone,
	singleFloor,
	TimerYearStats,
	topPercent,
	WcaResultRow,
	YearBestSolve,
	YearStepMean,
	ZktResultRow,
} from './compute';

/** A user's review is kept this long: new solves show up within the half hour. */
const REVIEW_TTL_SECONDS = 30 * 60;
/** Everyone's solve counts for the "top X%" line, recounted at most this often. */
const COUNTS_TTL_SECONDS = 6 * 60 * 60;
/** Fetched a day wider on each side, then cut to the user's own calendar year. */
const DAY_MS = 24 * 60 * 60 * 1000;
/** The CFOP steps the smart cube card shows, in solving order. */
const CFOP_STEPS = ['cross', 'f2l', 'oll', 'pll'];

export interface YearReviewData {
	year: number;
	timer: TimerYearStats | null;
	wca: FederationYearStats | null;
	zkt: FederationYearStats | null;
	battle: BattleYearStats | null;
	top_percent: number | null;
	solvers: number;
	persona: string;
}

function yearWindow(year: number): {from: bigint; to: bigint} {
	return {
		from: BigInt(Date.UTC(year, 0, 1) - DAY_MS),
		to: BigInt(Date.UTC(year + 1, 0, 1) + DAY_MS),
	};
}

async function loadTimer(userId: string, year: number, timeZone: string): Promise<TimerYearStats | null> {
	const prisma = getPrisma();
	const {from, to} = yearWindow(year);
	const timerOnly = {OR: [{trainer_name: null}, {trainer_name: ''}]};
	const before = BigInt(Date.UTC(year, 0, 1));
	const [rows, buckets] = await Promise.all([
		prisma.solve.findMany({
			where: {user_id: userId, started_at: {gte: from, lt: to}},
			select: {
				id: true,
				time: true,
				raw_time: true,
				dnf: true,
				plus_two: true,
				cube_type: true,
				scramble_subset: true,
				started_at: true,
				trainer_name: true,
				is_smart_cube: true,
				smart_turn_count: true,
			},
		}),
		prisma.solve.groupBy({
			by: ['cube_type', 'scramble_subset'],
			where: {user_id: userId, dnf: false, started_at: {lt: before}, ...timerOnly},
		}),
	]);
	// Best single of each bucket before the year, above its event's floor: the bar a PB of the
	// year had to beat. One small query per bucket a user ever timed (a handful).
	const prior = await Promise.all(
		buckets.map(async (bucket) => {
			const agg = await prisma.solve.aggregate({
				where: {
					user_id: userId,
					cube_type: bucket.cube_type,
					scramble_subset: bucket.scramble_subset,
					dnf: false,
					started_at: {lt: before},
					time: {gte: singleFloor(eventOfBucket(bucket.cube_type, bucket.scramble_subset))},
					...timerOnly,
				},
				_min: {time: true},
			});
			return {cube_type: bucket.cube_type, scramble_subset: bucket.scramble_subset, best: agg._min.time};
		})
	);

	const solves: ReviewSolveRow[] = rows.map((r) => ({
		id: r.id,
		time: r.time,
		raw_time: r.raw_time,
		dnf: r.dnf,
		plus_two: r.plus_two,
		cube_type: r.cube_type,
		scramble_subset: r.scramble_subset,
		started_at: Number(r.started_at),
		trainer_name: r.trainer_name || null,
		is_smart_cube: r.is_smart_cube,
		smart_turn_count: r.smart_turn_count,
	}));
	const priorBests = priorBestsByEvent(prior);
	const stats = computeTimerYear(year, timeZone, solves, priorBests);
	if (!stats) return null;
	const {best_solve_id: bestId, ...out} = stats;
	const [best, steps] = await Promise.all([
		bestId ? loadBestSolve(bestId, out.events[0]?.event, out.events[0]?.best_single_day ?? null) : null,
		out.smart_solves > 0 ? loadStepMeans(userId, from, to) : [],
	]);
	return {...out, best_solve: best, step_means: steps};
}

/** The top event's best single in full: its scramble, and for a smart solve its moves and steps. */
async function loadBestSolve(id: string, event: string, day: string | null): Promise<YearBestSolve | null> {
	const s = await getPrisma().solve.findUnique({
		where: {id},
		select: {
			time: true,
			raw_time: true,
			scramble: true,
			cube_type: true,
			scramble_subset: true,
			is_smart_cube: true,
			smart_turn_count: true,
			solve_method_steps: {
				where: {parent_name: null, step_name: {in: CFOP_STEPS}},
				select: {step_name: true, total_time: true, turn_count: true},
			},
		},
	});
	if (!s) return null;
	const turns = s.is_smart_cube ? s.smart_turn_count : null;
	const raw = s.raw_time || s.time;
	return {
		event,
		time: s.time,
		day,
		scramble: s.scramble || null,
		cube_type: s.cube_type,
		scramble_subset: s.scramble_subset,
		is_smart_cube: s.is_smart_cube,
		turns: turns || null,
		tps: turns && raw > 0 ? turns / raw : null,
		steps: s.solve_method_steps
			.filter((st) => st.total_time != null)
			.sort((a, b) => CFOP_STEPS.indexOf(a.step_name) - CFOP_STEPS.indexOf(b.step_name))
			.map((st) => ({step: st.step_name, time: st.total_time as number, turns: st.turn_count})),
	};
}

/** Mean time of each CFOP step over the year's smart solves (a skipped step is left out). */
async function loadStepMeans(userId: string, from: bigint, to: bigint): Promise<YearStepMean[]> {
	const groups = await getPrisma().solveMethodStep.groupBy({
		by: ['step_name'],
		where: {
			method_name: 'cfop',
			parent_name: null,
			step_name: {in: CFOP_STEPS},
			skipped: false,
			total_time: {gt: 0},
			solve: {user_id: userId, is_smart_cube: true, started_at: {gte: from, lt: to}},
		},
		_avg: {total_time: true},
	});
	return groups
		.filter((g) => g._avg.total_time != null)
		.sort((a, b) => CFOP_STEPS.indexOf(a.step_name) - CFOP_STEPS.indexOf(b.step_name))
		.map((g) => ({step: g.step_name, time: g._avg.total_time as number}));
}

/** Everyone's timer solve count for the year, ascending. One scan of the year, shared by all users. */
async function loadYearCounts(year: number): Promise<number[]> {
	return fetchDataFromCache<number[]>(
		createRedisKey(RedisNamespace.YEAR_REVIEW, `counts:${year}`),
		async () => {
			const from = BigInt(Date.UTC(year, 0, 1));
			const to = BigInt(Date.UTC(year + 1, 0, 1));
			const rows = await getPrisma().$queryRaw<{c: number}[]>`
				SELECT COUNT(*)::int AS c
				FROM solve
				WHERE started_at >= ${from} AND started_at < ${to}
					AND (trainer_name IS NULL OR trainer_name = '')
				GROUP BY user_id
			`;
			return rows.map((r) => Number(r.c)).sort((a, b) => a - b);
		},
		COUNTS_TTL_SECONDS
	);
}

async function loadCompetitions(
	userId: string,
	year: number
): Promise<{wca: FederationYearStats | null; zkt: FederationYearStats | null}> {
	const integrations = await getPrisma().integration.findMany({
		where: {user_id: userId, service_name: {in: ['wca', 'zkt']}},
		select: {service_name: true, wca_id: true, zkt_id: true},
	});
	const wcaId = integrations.find((i) => i.service_name === 'wca')?.wca_id || null;
	const zktId = integrations.find((i) => i.service_name === 'zkt')?.zkt_id || null;

	// A federation that does not answer leaves its card out; the rest of the year still shows.
	const [wca, zkt] = await Promise.all([
		wcaId
			? new WcaResultResolver()
					.wcaResults(wcaId)
					.then((rows) => computeWcaYear(year, rows as WcaResultRow[]))
					.catch((e) => {
						logger.warn('[YearReview] WCA results unavailable', {error: e?.message});
						return null;
					})
			: null,
		zktId
			? ZktFederationService.fetchPersonResults(zktId)
					.then((data: any) => (data?.events ? computeZktYear(year, data.events as {eventId?: string; rows: ZktResultRow[]}[]) : null))
					.catch((e) => {
						logger.warn('[YearReview] ZKT results unavailable', {error: e?.message});
						return null;
					})
			: null,
	]);
	return {wca, zkt};
}

async function loadBattle(userId: string, year: number): Promise<YearReviewData['battle']> {
	const prisma = getPrisma();
	const range = {gte: new Date(Date.UTC(year, 0, 1)), lt: new Date(Date.UTC(year + 1, 0, 1))};
	const matches = await prisma.battleMatch.findMany({
		where: {
			status: 'FINISHED',
			ended_at: range,
			OR: [{player_a_id: userId}, {player_b_id: userId}],
		},
		orderBy: {ended_at: 'asc'},
		select: {
			player_a_id: true,
			winner: true,
			rated: true,
			puzzle: true,
			rating_a_before: true,
			rating_a_after: true,
			rating_b_before: true,
			rating_b_after: true,
		},
	});
	if (!matches.length) return null;
	const rating = await prisma.battleRating.findUnique({
		where: {user_id_puzzle: {user_id: userId, puzzle: '333'}},
		select: {rating: true, peak_rating: true, games: true},
	});
	return computeBattleYear(
		matches.map((m) => {
			const side = m.player_a_id === userId ? 'A' : 'B';
			return {
				side,
				winner: m.winner,
				rated: m.rated,
				puzzle: m.puzzle,
				rating_before: side === 'A' ? m.rating_a_before : m.rating_b_before,
				rating_after: side === 'A' ? m.rating_a_after : m.rating_b_after,
			};
		}),
		rating && rating.games > 0 ? rating : null
	);
}

export async function loadYearReview(userId: string, year: number, rawTimeZone: string | null): Promise<YearReviewData> {
	const timeZone = safeTimeZone(rawTimeZone);
	return fetchDataFromCache<YearReviewData>(
		createRedisKey(RedisNamespace.YEAR_REVIEW, `${userId}:${year}:${timeZone}`),
		async () => {
			const [timer, competitions, battle, counts] = await Promise.all([
				loadTimer(userId, year, timeZone),
				loadCompetitions(userId, year),
				loadBattle(userId, year),
				loadYearCounts(year),
			]);
			const top = topPercent(counts, timer?.total_solves || 0);
			return {
				year,
				timer,
				wca: competitions.wca,
				zkt: competitions.zkt,
				battle,
				top_percent: top !== null && top <= 50 ? top : null,
				solvers: counts.length,
				persona: pickPersona({
					timer,
					competitions: (competitions.wca?.competitions || 0) + (competitions.zkt?.competitions || 0),
				}),
			};
		},
		REVIEW_TTL_SECONDS
	);
}
