// Welcome cards: a signed-out visitor is greeted bit by bit as they solve, not with a tour on
// arrival (growth plan 2026-12-14, owner-approved shape). After the 1st solve a word on where
// their times live and a sign-up button, around the 5th one feature, around the 20th the phone
// app (web only). Each card shows once; they share the feature tip's card on the timer
// (timer/welcome_card/WelcomeCard.tsx). Pure, so the picking rule is tested in node.

export type WelcomeCardAction = 'signup' | 'trainer' | 'app';

export interface WelcomeCard {
	id: string;
	/** Shown after the solve that brings the device's visitor solve count to this number. */
	atSolves: number;
	titleKey: string;
	textKey: string;
	action: WelcomeCardAction;
	/** Not inside the native app (the app card). */
	webOnly?: boolean;
}

export const WELCOME_CARDS: WelcomeCard[] = [
	{
		id: 'saved_here',
		atSolves: 1,
		titleKey: 'welcome_cards.saved_here_title',
		textKey: 'welcome_cards.saved_here',
		action: 'signup',
	},
	{
		id: 'trainer',
		atSolves: 5,
		titleKey: 'welcome_cards.trainer_title',
		textKey: 'welcome_cards.trainer',
		action: 'trainer',
	},
	{
		id: 'app',
		atSolves: 20,
		titleKey: 'welcome_cards.app_title',
		textKey: 'welcome_cards.app',
		action: 'app',
		webOnly: true,
	},
];

export interface WelcomeCardContext {
	native: boolean;
	/** The Play app strip is already on screen (Android browser): the app card would repeat it. */
	appStripShown: boolean;
}

function isEligible(card: WelcomeCard, ctx: WelcomeCardContext): boolean {
	if (card.webOnly && ctx.native) return false;
	if (card.action === 'app' && ctx.appStripShown) return false;
	return true;
}

/**
 * The card due at this solve count, or null. Only the latest stage counts: a visitor who
 * already has 30 solves (from before the cards shipped) gets the 20-solve card, not a
 * "welcome" for a first solve long gone. A card seen once never returns.
 */
export function pickWelcomeCard(
	cards: WelcomeCard[],
	solveCount: number,
	seen: string[],
	ctx: WelcomeCardContext
): WelcomeCard | null {
	let due: WelcomeCard | null = null;
	for (const card of cards) {
		if (!isEligible(card, ctx)) continue;
		if (solveCount >= card.atSolves && (!due || card.atSolves >= due.atSolves)) due = card;
	}
	if (!due || seen.includes(due.id)) return null;
	return due;
}

/** Anything unreadable starts over rather than throwing. */
export function parseWelcomeCardsSeen(raw: string | null | undefined): string[] {
	if (!raw) return [];
	try {
		const parsed = JSON.parse(raw);
		return Array.isArray(parsed) ? parsed.filter((id: unknown) => typeof id === 'string') : [];
	} catch {
		return [];
	}
}
