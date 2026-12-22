import {useCallback, useEffect, useRef} from 'react';
import {gqlMutateTyped, gqlQueryTyped} from '../../api';
import {MyTrainerLearnedDocument, SaveTrainerLearnedDocument} from '../../../@types/generated/graphql';
import {emitEvent, useEventListener} from '../../../util/event_handler';
import {useMe} from '../../../util/hooks/useMe';
import {
	confirmLearnedUpload,
	LEARNED_UPLOAD_CHUNK,
	mergeLearnedMarks,
	pendingLearnedMarks,
	setLearnedOwner,
	type LearnedMark,
} from '../../../util/trainer/learned_sync';

// A mark is cycled by tapping (none, learning, learned): send where the taps ended.
const UPLOAD_DELAY_MS = 800;

async function upload(userId: string, marks: LearnedMark[]) {
	for (let i = 0; i < marks.length; i += LEARNED_UPLOAD_CHUNK) {
		const chunk = marks.slice(i, i + LEARNED_UPLOAD_CHUNK);
		await gqlMutateTyped(SaveTrainerLearnedDocument, {entries: chunk});
		confirmLearnedUpload(localStorage, userId, chunk);
	}
}

/**
 * Keeps the learning marks the same on every device of the account (util/trainer/learned_sync.ts):
 * read when the trainer opens or the app comes back to it, changes sent shortly after they are
 * made. Offline nothing is lost, the changes wait on the device for the next read.
 */
export function useLearnedSync() {
	const userId = useMe()?.id;
	const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

	const flush = useCallback(() => {
		if (timerRef.current === null) return;
		clearTimeout(timerRef.current);
		timerRef.current = null;
		if (userId) upload(userId, pendingLearnedMarks(localStorage, userId)).catch(() => undefined);
	}, [userId]);

	useEventListener('trainerDbUpdatedEvent', () => {
		if (!userId || !pendingLearnedMarks(localStorage, userId).length) return;
		if (timerRef.current !== null) clearTimeout(timerRef.current);
		timerRef.current = setTimeout(flush, UPLOAD_DELAY_MS);
	});

	useEffect(() => {
		if (!userId) return;
		let cancelled = false;

		const sync = async () => {
			try {
				const res = await gqlQueryTyped(MyTrainerLearnedDocument, {}, {fetchPolicy: 'no-cache'});
				if (cancelled || !res.data?.myTrainerLearned) return;
				const merged = mergeLearnedMarks(localStorage, userId, res.data.myTrainerLearned as LearnedMark[]);
				if (merged.changed) emitEvent('trainerDbUpdatedEvent');
				await upload(userId, merged.upload);
				setLearnedOwner(localStorage, userId);
			} catch {
				// Offline: the marks on this device stay as they are until the next try.
			}
		};
		const onVisibility = () => {
			if (document.visibilityState === 'hidden') flush();
			else sync();
		};

		sync();
		document.addEventListener('visibilitychange', onVisibility);
		return () => {
			cancelled = true;
			document.removeEventListener('visibilitychange', onVisibility);
			flush();
		};
	}, [userId, flush]);
}
