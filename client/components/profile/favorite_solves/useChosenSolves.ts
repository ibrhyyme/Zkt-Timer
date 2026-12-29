import { useEffect, useState } from 'react';
import { gql } from '@apollo/client';
import { gqlQuery } from '../../api';
import { fetchSolve } from '../../../db/solves/query';
import { Solve } from '../../../../server/schemas/Solve.schema';

const CHOSEN_SOLVE = gql`
	query ChosenSolve($id: String) {
		solve(id: $id) {
			id
			time
			raw_time
			cube_type
			scramble_subset
			scramble
			dnf
			plus_two
			started_at
			is_smart_cube
			is_virtual_cube
		}
	}
`;

/**
 * Finds the solves chosen for the profile: on this device, in what the profile page came with, or
 * else on the server (chosen on another device after the page loaded, or a Basic second device).
 * `failed` holds those the server could not give either.
 */
export function useChosenSolves(ids: string[], known: Solve[]) {
	const [fetched, setFetched] = useState<Record<string, Solve | null>>({});
	const find = (id: string): Solve | undefined => fetchSolve(id) || known.find((s) => s.id === id) || fetched[id] || undefined;
	const missing = ids.filter((id) => !(id in fetched) && !find(id));

	useEffect(() => {
		for (const id of missing) {
			gqlQuery<{ solve: Solve }>(CHOSEN_SOLVE, { id }, 'no-cache')
				.then((res) => res.data?.solve || null)
				.catch(() => null)
				.then((solve) => setFetched((prev) => ({ ...prev, [id]: solve })));
		}
	}, [missing.join()]);

	return { find, failed: (id: string) => fetched[id] === null };
}
