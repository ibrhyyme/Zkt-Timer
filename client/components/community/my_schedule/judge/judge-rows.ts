// The lines of a judge card as the phone draws them: the attempt lines and the
// two extra lines of the paper scorecard, each with what it shows and whether it
// takes a new time. Pure (no React), so it is unit tested
// (__tests__/judge_rows.test.ts); JudgeCard.tsx renders what this returns.

import {OutboxItem, OutboxNotice, OutboxSnapshot, waitingFor} from '../../../../util/judge-outbox';
import {cutoffMissed, JUDGE_DNF, JudgeCard as JudgeCardData} from '../../../../../shared/zkt_judge';
/** A paper scorecard has two extra lines under the attempts; so does this one. */
export const EXTRA_LINES = 2;

/**
 * `later`: an empty attempt line after the first empty one. Attempts go in
 * order, as on paper (owner, 2026-11-14): a time typed on line 2 while line 1
 * is blank is the judge's slip, so the line cannot be opened until its turn.
 */
export type RowState = 'empty' | 'later' | 'pending' | 'sent' | 'accepted' | 'conflict' | 'blocked' | 'invalid' | 'locked' | 'unused';

export interface Row {
	/** 'a1'..'a5' for the attempt lines, 'e1' / 'e2' for the extra lines. */
	id: string;
	kind: 'attempt' | 'extra';
	/** Printed in the first column: 1..5, E1, E2. */
	label: string;
	/** The attempt a time typed here is sent for (an extra line: the attempt it replaces). */
	attemptNo: number | null;
	value: number | null;
	/** On a DNF: the time the judge wrote beside it ("DNF (12.34)"), when there is one. */
	dnfTime?: number | null;
	state: RowState;
	/** Attempt line: the extra line that replaced it ("E1"). */
	replacedBy: string | null;
	/** An approved, unused permit this line may spend with one new time. */
	permit: 'CORRECT' | 'EXTRA' | null;
	/** The outbox entry behind a pending, blocked or invalid line. */
	item?: OutboxItem;
	/** Why the last time typed for this line did not land. */
	refused?: OutboxNotice;
}

export const isSent = (row: Row) => row.state === 'sent' || row.state === 'conflict';
/**
 * The line takes a new time: an empty attempt, a sent line (attempt or extra)
 * reopened by a correction, an extra line given out.
 */
export const isEditable = (row: Row) =>
	(row.kind === 'attempt' && row.state === 'empty') ||
	(row.permit === 'CORRECT' && isSent(row)) ||
	(row.kind === 'extra' && row.permit === 'EXTRA' && row.state === 'unused');

/** A DNF waiting in the outbox carries its time as the timer reading. */
const itemDnfTime = (item: OutboxItem) => (item.value === JUDGE_DNF ? (item.rawValue ?? null) : null);

function stateOf(slotState: string): RowState {
	return slotState === 'conflict' ? 'conflict' : slotState === 'confirmed' || slotState === 'accepted' ? 'accepted' : 'sent';
}

/**
 * Refused times of cards the judge no longer holds, not yet read on the card.
 * A round that ended, or a judge replaced, while the phone was offline: no
 * other screen, the desk's included, says that the time is not on the card.
 */
export function refusedElsewhere(outbox: OutboxSnapshot, userId: string, competitionId: string, heldCardIds: string[]): OutboxNotice[] {
	return outbox.notices.filter(
		(n) => n.userId === userId && n.competitionId === competitionId && !n.read && !heldCardIds.includes(n.cardId)
	);
}

/**
 * "Gelmedi" is what this phone last said about the competitor. A time typed
 * after it lifts the mark, before either of them has reached the site.
 */
export function markedNoShow(card: JudgeCardData, outbox: OutboxSnapshot, userId: string): boolean {
	const last = waitingFor(outbox.items, card.cardId, userId).sort((a, c) => c.deviceSeq - a.deviceSeq)[0];
	return last ? last.kind === 'NO_SHOW' : card.noShow;
}

export function buildRows(card: JudgeCardData, outbox: OutboxSnapshot, userId: string): Row[] {
	const mine = outbox.items.filter((i) => i.cardId === card.cardId && i.userId === userId && i.kind === 'ATTEMPT');
	const newest = (list: OutboxItem[]) => [...list].sort((a, c) => c.deviceSeq - a.deviceSeq)[0];
	const permits = card.permits || [];

	// Extra lines in the order the extras were used, then the one an approved
	// extra permit is waiting to fill. More than two never happens on paper.
	// The site keeps that order (extraAttempts); a site answer from before it
	// did falls back to attempt order.
	const extraSlots = card.attempts.filter((s) => s.extra).map((s) => s.no);
	const usedExtras = card.extraAttempts
		? card.extraAttempts.filter((no) => extraSlots.includes(no))
		: extraSlots;
	// A correction on an attempt whose extra is in force changes the extra line.
	const onExtraLine = (attemptNo: number | null) => attemptNo !== null && usedExtras.includes(attemptNo);
	const pendingExtras = mine.filter((i) => i.permit === 'EXTRA' && !usedExtras.includes(i.attemptNo!)).map((i) => i.attemptNo!);
	const waitingExtra = permits.find(
		(p) => p.purpose === 'EXTRA' && p.attemptNo && !usedExtras.includes(p.attemptNo) && !pendingExtras.includes(p.attemptNo)
	);
	const extraFor = [...usedExtras, ...pendingExtras, ...(waitingExtra ? [waitingExtra.attemptNo!] : [])].slice(0, EXTRA_LINES);
	const extraLabel = (attemptNo: number) => {
		const i = extraFor.indexOf(attemptNo);
		return i === -1 ? null : `E${i + 1}`;
	};

	// A refused time stays on the line it was typed on, also when that line now
	// shows another phone's time; the next time sent for the attempt clears it.
	// An extra whose approval is gone has no extra line left: the attempt line says it.
	const refusedOn = (attemptNo: number, kind: Row['kind']) =>
		outbox.notices.find((n) => {
			if (n.cardId !== card.cardId || n.userId !== userId || n.kind !== 'ATTEMPT' || n.attemptNo !== attemptNo) return false;
			const forExtra = n.permit === 'EXTRA' ? extraFor.includes(attemptNo) : n.permit === 'CORRECT' && onExtraLine(attemptNo);
			return forExtra === (kind === 'extra');
		});

	const attemptRows: Row[] = card.attempts.map((slot) => {
		const refused = refusedOn(slot.no, 'attempt');
		const replacedBy = extraLabel(slot.no);
		const base = {id: `a${slot.no}`, kind: 'attempt' as const, label: String(slot.no), attemptNo: slot.no, replacedBy};
		const item = newest(
			mine.filter((i) => i.attemptNo === slot.no && i.permit !== 'EXTRA' && !(i.permit === 'CORRECT' && onExtraLine(slot.no)))
		);
		const correction = permits.find((p) => p.purpose === 'CORRECT' && p.attemptNo === slot.no);
		const permit = correction && !(item && item.permit === 'CORRECT') ? ('CORRECT' as const) : null;
		if (item) return {...base, value: item.value, dnfTime: itemDnfTime(item), state: item.state === 'pending' ? 'pending' : item.state, permit, item};
		if (replacedBy && slot.extra) {
			// The site's value is the extra's; this line keeps what was written on it.
			return {...base, value: slot.original ?? null, dnfTime: slot.originalDnfTime ?? null, state: 'sent', permit: null, refused};
		}
		if (slot.value !== null) return {...base, value: slot.value, dnfTime: slot.dnfTime ?? null, state: stateOf(slot.state), permit, refused};
		return {...base, value: null, state: 'empty', permit: null, refused};
	});

	const extraRows: Row[] = Array.from({length: EXTRA_LINES}, (_, i) => {
		const attemptNo = extraFor[i] ?? null;
		const base = {id: `e${i + 1}`, kind: 'extra' as const, label: `E${i + 1}`, attemptNo, replacedBy: null};
		if (attemptNo === null) return {...base, value: null, state: 'unused', permit: null};
		const item = newest(
			mine.filter((x) => x.attemptNo === attemptNo && (x.permit === 'EXTRA' || (x.permit === 'CORRECT' && onExtraLine(attemptNo))))
		);
		// "Süre düzelt" on the extra line, approved by QR like on an attempt line.
		const correction = permits.find((p) => p.purpose === 'CORRECT' && p.attemptNo === attemptNo);
		const permit = correction && !(item && item.permit === 'CORRECT') ? ('CORRECT' as const) : null;
		if (item) return {...base, value: item.value, dnfTime: itemDnfTime(item), state: item.state === 'pending' ? 'pending' : item.state, permit, item};
		const refused = refusedOn(attemptNo, 'extra');
		const slot = card.attempts.find((s) => s.no === attemptNo);
		if (slot && slot.extra && slot.value !== null) return {...base, value: slot.value, dnfTime: slot.dnfTime ?? null, state: stateOf(slot.state), permit, refused};
		return {...base, value: null, state: 'unused', permit: 'EXTRA', refused};
	});

	// Once the cutoff attempts are in and none made it, the rest of the card is closed.
	const effective = card.attempts.map((s) => s.value);
	if (cutoffMissed(effective, card.round)) {
		for (const row of attemptRows) {
			if (row.attemptNo! > (card.round.cutoffAttempts || 0) && row.state === 'empty') row.state = 'locked';
		}
	}
	// Only the first empty attempt line takes a time; the ones after it wait.
	let firstEmptySeen = false;
	for (const row of attemptRows) {
		if (row.state !== 'empty') continue;
		if (firstEmptySeen) row.state = 'later';
		firstEmptySeen = true;
	}
	return [...attemptRows, ...extraRows];
}

/**
 * How far a card is, for the switch between the cards a judge holds at once:
 * attempt lines written (sent or waiting to be sent) out of the lines the card
 * still takes (a line closed by a missed cutoff is not owed).
 */
export function cardProgress(rows: Row[]): {written: number; total: number} {
	const attempts = rows.filter((r) => r.kind === 'attempt' && r.state !== 'locked');
	const written = attempts.filter((r) => r.state !== 'empty' && r.state !== 'later').length;
	return {written, total: attempts.length};
}
