/**
 * card_view: what one card of the Battle landing shows, already translated. The desktop grid
 * (LandingCard) and the mobile stack (CardStack) draw the same list, so the two layouts can never
 * show different modes or texts.
 */
import type React from 'react';
import type {Icon} from 'phosphor-react';

export type ModeAccent = 'blue' | 'purple' | 'green' | 'orange';

export interface CardItem {
	text: string;
	/** Own icon and colour ; a check mark otherwise. */
	Icon?: Icon;
	accent?: ModeAccent;
}

export interface CardView {
	id: string;
	Icon: Icon;
	accent: ModeAccent;
	/** Small label in the top row ("Admin"). */
	eyebrow?: string | null;
	title: string;
	desc: string;
	groupLabel?: string | null;
	items: CardItem[];
	onSelect: () => void;
	/** Button text; the card's name when absent. */
	ctaLabel?: string;
	/** Live lines under the list (the Battle hub's rating and queue count). */
	footer?: React.ReactNode;
	/** Shown but not openable (Online Battle without a connection): no button, no click. */
	disabled?: boolean;
}
