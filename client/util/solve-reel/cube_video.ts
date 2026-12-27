import {gql} from '@apollo/client';
import {gqlQuery, gqlQueryTyped} from '../../components/api';
import {SolveReplayDataDocument} from '../../@types/generated/graphql';
import type {Solve} from '../../../server/schemas/Solve.schema';
import type {UserAccount} from '../../../server/schemas/UserAccount.schema';
import {decodeGyroSamples} from '../../../shared/smart_cube/gyro_codec';
import {parseSmartTurns} from '../../../shared/smart_cube/parse_turns';
import {resolveAnalysisStartState, startStateFromScramble} from '../../../shared/util/solve/start_state';
import {smartCubePuzzleFor} from '../../components/timer/helpers/util';
import {loadLastLayerAlgs} from '../../components/solve_info/solution_info/useLastLayerAlgs';
import {readPlainSolution, readSolution, solutionParts} from '../../components/solve_info/util/solution_reading';
import {fetchSolve} from '../../db/solves/query';
import {solveStepRows} from '../../db/solves/stats/step_rows';
import {SOLVE_WITH_USER_FRAGMENT} from '../graphql/fragments';
import {getStorageURL} from '../storage';
import {makeReelVideo, StepRow} from './make_reel';
import {recentMoves} from './recent_moves';

/**
 * The video of a smart cube solve made without a camera (product decision): the solve video's
 * frame with the 3D cube in it, from the moves and gyro readings of the solve. Made on the
 * device; nothing is sent.
 */

/** Why there is no video: `no_moves` were never stored, `offline` they are on the server only. */
export class CubeVideoError extends Error {
	constructor(readonly reason: 'no_moves' | 'offline') {
		super(reason);
	}
}

/** What drawing and writing the video needs. The camera video's own check asks for a camera too. */
export function cubeVideoSupported(): boolean {
	return (
		typeof window !== 'undefined' &&
		typeof (window as any).VideoEncoder !== 'undefined' &&
		typeof (window as any).VideoDecoder !== 'undefined' &&
		typeof WebGLRenderingContext !== 'undefined'
	);
}

/** A solve timed with a real smart cube of a puzzle the 3D cube can draw. */
export function solveHasCubeVideo(solve: Pick<Solve, 'is_smart_cube' | 'cube_type' | 'scramble_subset'>): boolean {
	return !!solve.is_smart_cube && smartCubePuzzleFor(solve.cube_type, solve.scramble_subset) !== null;
}

/** The solve with its moves: older ones are on the server only (trim_heavy.ts). */
async function withMoves(solve: Solve): Promise<Solve> {
	if (solve.smart_turns && solveStepRows(solve).length) return solve;
	try {
		const res = await gqlQuery<{solve: Solve}>(
			gql`
				${SOLVE_WITH_USER_FRAGMENT}

				query Query($id: String) {
					solve(id: $id) {
						...SolveWithUserFragment
					}
				}
			`,
			{id: solve.id}
		);
		return res.data.solve;
	} catch {
		// A solve of a moment ago may not be there yet; its row has the moves.
		if (solve.smart_turns) return solve;
		throw new CubeVideoError('offline');
	}
}

async function storedGyro(id: string): Promise<string | null> {
	try {
		const res = await gqlQueryTyped(SolveReplayDataDocument, {id, shareCode: null}, {fetchPolicy: 'cache-first'});
		return res.data.solveReplayData?.smart_gyro ?? null;
	} catch {
		throw new CubeVideoError('offline');
	}
}

export async function makeCubeVideo(
	shown: Solve,
	opts: {me: UserAccount; pro: boolean; onProgress: (progress: number) => void; signal: AbortSignal}
): Promise<Blob> {
	const {me, pro, onProgress, signal} = opts;
	const recent = recentMoves(shown.id);
	let solve = shown;
	if (pro) {
		solve = await withMoves(recent ? {...shown, smart_turns: shown.smart_turns || recent.turns} : shown);
	} else if (recent) {
		solve = {...shown, smart_turns: recent.turns};
	}
	const turns = parseSmartTurns(solve.smart_turns);
	if (!turns.length || (!pro && !recent)) throw new CubeVideoError('no_moves');
	const gyro = recent ? recent.gyro : solve.smart_rotations != null ? await storedGyro(solve.id) : null;
	signal.throwIfAborted();

	// The moves as the card's Solution tab writes them (a gyro solve as it was held, another plainly).
	let reading = null;
	if (pro) {
		const parts = solutionParts(solve);
		reading = solve.smart_rotations != null ? readSolution(solve, parts, await loadLastLayerAlgs().catch(() => null)) : readPlainSolution(solve, parts);
	}
	const timeMs = Math.round(solve.raw_time * 1000);
	return makeReelVideo(
		{
			moves: turns,
			startAt: 0,
			timeMs,
			// The "extra time" setting adds to the clock, not to the cube's own measure.
			measuredMs: Math.min(timeMs, turns[turns.length - 1].completedAt) || timeMs,
			startState: resolveAnalysisStartState({turns, preferred: startStateFromScramble(solve.scramble), endedSolved: !solve.dnf}).state,
			scramble: solve.scramble || '',
			size: smartCubePuzzleFor(solve.cube_type, solve.scramble_subset) === '222' ? 2 : 3,
			isPro: pro,
			username: me.username || '',
			avatarUrl: me.profile?.pfp_image?.storage_path ? getStorageURL(me.profile.pfp_image.storage_path) : null,
			timerBackground: me.timer_background ?? null,
			stepRows: () => solveStepRows<StepRow>(solve),
			// An old solve is no news: its card says "Single", as the share card does from here.
			prevPbSec: null,
			isNewPb: () => false,
			// Read off the device's row: a penalty given on the open card is there first.
			penalty: () => {
				const saved = fetchSolve(solve.id) || solve;
				return {dnf: !!saved.dnf, plusTwo: !!saved.plus_two};
			},
			date: new Date(solve.ended_at || solve.started_at || solve.created_at),
		},
		{footage: null, gyro: decodeGyroSamples(gyro), reading, onProgress, signal}
	);
}
