import {gqlQueryTyped} from '../../api';
import {BattleHeadToHeadDocument, UserBattleRatingDocument} from '../../../@types/generated/graphql';
import {BATTLE_PUZZLE} from '../../../../shared/battle/config';
import type {BattleHeadToHead} from '../../../../shared/battle/types';
import {toHeadToHead} from '../../battle/online/DuelInviteScreen';
import {QueueRating, toQueueRating} from '../../battle/online/QueueScreen';

export interface BattleCardData {
	rating: QueueRating | null;
	score: BattleHeadToHead | null;
}

/**
 * The profile's battle card data, kept for the page session. The profile loads it together with
 * the rest of the page so the card is there on the first paint instead of pushing the page down
 * when it arrives; the card reads it from here and refreshes it in the background.
 */
const cache = new Map<string, {data: BattleCardData; at: number}>();
const inFlight = new Map<string, Promise<BattleCardData>>();

function keyFor(userId: string, canChallenge: boolean): string {
	return `${userId}|${canChallenge ? 1 : 0}`;
}

export function cachedBattleCard(userId: string, canChallenge: boolean): {data: BattleCardData; at: number} | undefined {
	return cache.get(keyFor(userId, canChallenge));
}

/** The score between the two players is asked only when the viewer can challenge. */
export function loadBattleCard(userId: string, canChallenge: boolean): Promise<BattleCardData> {
	const key = keyFor(userId, canChallenge);
	const pending = inFlight.get(key);
	if (pending) return pending;

	const promise = Promise.all([
		gqlQueryTyped(UserBattleRatingDocument, {userId, puzzle: BATTLE_PUZZLE}, {fetchPolicy: 'no-cache'})
			.then((res) => toQueueRating(res?.data?.userBattleRating))
			.catch(() => null),
		canChallenge
			? gqlQueryTyped(BattleHeadToHeadDocument, {userId}, {fetchPolicy: 'no-cache'})
					.then((res) => toHeadToHead(res?.data?.battleHeadToHead))
					.catch(() => null)
			: Promise.resolve(null),
	])
		.then(([rating, score]) => {
			const data = {rating, score};
			cache.set(key, {data, at: Date.now()});
			return data;
		})
		.finally(() => {
			inFlight.delete(key);
		});

	inFlight.set(key, promise);
	return promise;
}
