/**
 * LandingCard: one card of the Battle landing, on desktop (grid) and on the phone (CardStack).
 * The whole card is the click target; the button at the bottom is its visible target. Styles in
 * TrainerLanding.scss.
 */
import React from 'react';
import {Check, Cube} from 'phosphor-react';
import block from '../../../styles/bem';
import type {CardView} from './card_view';

const b = block('trainer');

interface Props {
	card: CardView;
	className?: string;
}

export default function LandingCard({card, className}: Props) {
	const cls = b('landing-card', {[card.accent]: true, disabled: !!card.disabled}).toString();
	const open = card.disabled ? undefined : card.onSelect;
	return (
		<div
			className={className ? `${cls} ${className}` : cls}
			onClick={open}
			role="button"
			tabIndex={card.disabled ? -1 : 0}
			aria-disabled={card.disabled || undefined}
			onKeyDown={(e) => e.key === 'Enter' && open?.()}
		>
			<span className={b('landing-card-watermark')} aria-hidden="true">
				<Cube size={150} weight="thin" />
			</span>

			<div className={b('landing-card-eyebrow-row')}>
				<span className={b('landing-card-eyebrow')}>{card.eyebrow || null}</span>
				<span className={b('landing-card-icon')}>
					<card.Icon size={24} />
				</span>
			</div>

			<h2 className={b('landing-card-name')}>{card.title}</h2>
			<p className={b('landing-card-desc')}>{card.desc}</p>

			{card.items.length ? (
				<div className={b('landing-card-groups')}>
					<div className={b('landing-card-group')}>
						{card.groupLabel ? <span className={b('landing-card-group-label')}>{card.groupLabel}</span> : null}
						<div className={b('landing-card-features')}>
							{card.items.map((item) => (
								<div key={item.text} className={b('landing-card-feature')}>
									<span className={b('landing-card-check', {[item.accent || '']: !!item.accent})}>
										{item.Icon ? <item.Icon size={16} weight="duotone" /> : <Check size={15} weight="bold" />}
									</span>
									<span className={b('landing-card-feature-text')}>{item.text}</span>
								</div>
							))}
						</div>
					</div>
				</div>
			) : null}

			{card.footer ? <div className={b('landing-card-footer')}>{card.footer}</div> : null}

			{card.disabled ? null : (
				<button type="button" className={b('landing-card-cta')} tabIndex={-1}>
					{card.ctaLabel || card.title}
				</button>
			)}
		</div>
	);
}
