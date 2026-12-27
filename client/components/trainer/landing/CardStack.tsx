/**
 * CardStack: the phone layout of the Battle landing. The same cards as the desktop grid
 * (LandingCard), full width, one under the other.
 *
 * No line clamp anywhere: a long language adds a line instead of being cut.
 */
import React from 'react';
import block from '../../../styles/bem';
import LandingCard from './LandingCard';
import type {CardView} from './card_view';
import './CardStack.scss';

const b = block('trainer-stack');

interface Props {
	cards: CardView[];
}

export default function CardStack({cards}: Props) {
	return (
		<div className={b()}>
			{cards.map((card) => (
				<LandingCard key={card.id} card={card} className={b('card').toString()} />
			))}
		</div>
	);
}
