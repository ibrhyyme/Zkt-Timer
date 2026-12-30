import { useCallback, useEffect, useRef, useState } from 'react';
import {
	HalfStatus,
	STREAMER_SOLO_DELAY_MS,
	STREAMER_SOLO_LINGER_MS,
	keepsScreen,
	soloSolver,
} from './battle_streamer';

type Player = 1 | 2;

interface Round {
	/** Changes with every round, a reset included. */
	key: string;
	solved: Record<Player, boolean>;
}

/**
 * Streamer Mode: which player's time covers the screen, and who covered it last (for the way back).
 */
export function useStreamerSolo(enabled: boolean, round: Round) {
	const [status, setStatus] = useState<Record<Player, HalfStatus>>({ 1: 'RESTING', 2: 'RESTING' });
	const [cover, setCover] = useState<{ player: Player; key: string } | null>(null);
	const [last, setLast] = useState<Player | null>(null);
	const togetherRef = useRef<string | null>(null);

	const onStatus = useCallback((player: Player, next: HalfStatus) => {
		setStatus((prev) => (prev[player] === next ? prev : { ...prev, [player]: next }));
	}, []);

	const running = { 1: status[1] === 'TIMING', 2: status[2] === 'TIMING' };
	if (running[1] && running[2]) togetherRef.current = round.key;
	const solver = enabled ? soloSolver(running, togetherRef.current === round.key) : null;

	// Worked out in the render, so the screen splits in the same frame as whatever ended it
	const solo =
		enabled &&
		cover?.key === round.key &&
		keepsScreen({ cover: cover.player, solver, status, solved: round.solved[cover.player] })
			? cover.player
			: null;

	useEffect(() => {
		if (!solver) return undefined;
		const id = setTimeout(() => {
			setCover({ player: solver, key: round.key });
			setLast(solver);
		}, STREAMER_SOLO_DELAY_MS);
		return () => clearTimeout(id);
	}, [solver, round.key]);

	const finished = !!solo && !solver;
	useEffect(() => {
		if (!finished) return undefined;
		const id = setTimeout(() => setCover(null), STREAMER_SOLO_LINGER_MS);
		return () => clearTimeout(id);
	}, [finished]);

	// Given up: the next lone solve waits its delay again
	useEffect(() => {
		if (cover && !solo) setCover(null);
	}, [cover, solo]);

	return { solo, returning: enabled && !solo ? last : null, onStatus };
}
