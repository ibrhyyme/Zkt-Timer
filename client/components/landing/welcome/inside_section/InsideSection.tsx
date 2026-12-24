import React, {useRef, useState} from 'react';
import {useTranslation} from 'react-i18next';
import block from '../../../../styles/bem';
import {SUPPORTED_SMART_CUBE_BRANDS} from '../../../timer/smart_cube/bluetooth/supported_cubes';
import {SUPPORTED_LANGUAGES} from '../../../../../shared/i18n_language';
import {STICKER, Face, stickerTint} from '../landing-data';
import NotationHeading from '../notation_heading/NotationHeading';
import {useBattleLaunch} from '../../../battle/useBattleLaunch';
import {usePinnedSteps} from '../pinned/usePinnedSteps';
import StepTabs from '../pinned/StepTabs';
import './InsideSection.scss';

const b = block('welcome-inside');

interface Group {
	id: string;
	face: Face;
	items: {key: string; pro?: boolean}[];
}

// Every line was checked against the app (the help page and the code behind it) on
// 2026-09-30. Pro flags follow the gates in the app, so the list never offers a Pro
// feature as if it came with every account.
const GROUPS: Group[] = [
	{
		id: 'timer',
		face: 'U',
		items: [
			{key: 'inspection'},
			{key: 'inputs'},
			{key: 'scrambles'},
			{key: 'solvers'},
			{key: 'layout'},
			{key: 'background'},
			{key: 'background_video', pro: true},
			{key: 'drop', pro: true},
		],
	},
	{
		id: 'smart',
		face: 'F',
		items: [
			{key: 'brands'},
			{key: 'mirror'},
			{key: 'auto'},
			{key: 'scramble'},
			{key: 'phases', pro: true},
			{key: 'cases', pro: true},
		],
	},
	{
		id: 'training',
		face: 'L',
		items: [
			{key: 'modes'},
			{key: 'sets'},
			{key: 'puzzles'},
			{key: 'weak'},
			{key: 'quest'},
			{key: 'smart', pro: true},
			{key: 'pdf', pro: true},
		],
	},
	{
		id: 'stats',
		face: 'D',
		items: [
			{key: 'averages'},
			{key: 'charts'},
			{key: 'sessions'},
			{key: 'goals'},
			{key: 'import'},
			{key: 'sync'},
		],
	},
	{
		id: 'together',
		face: 'B',
		items: [{key: 'rooms'}, {key: 'battle'}, {key: 'messages'}, {key: 'profile'}],
	},
	{
		id: 'competitions',
		face: 'R',
		items: [
			{key: 'upcoming'},
			{key: 'live'},
			{key: 'groups'},
			{key: 'persons'},
			{key: 'records'},
			{key: 'alerts', pro: true},
		],
	},
];

/** "GAN, MoYu and QiYi" in the reader's language, from the scanner's own brand table. */
function brandList(lang: string): string {
	const brands = SUPPORTED_SMART_CUBE_BRANDS.map((entry) => entry.brand);
	const ListFormat = (Intl as any).ListFormat;
	if (!ListFormat) return brands.join(', ');
	try {
		return new ListFormat(lang, {style: 'long', type: 'conjunction'}).format(brands);
	} catch {
		return brands.join(', ');
	}
}

/**
 * Everything in the app, as six cards (one per area).
 *
 * Wide screens: the section pins like the chapters above it, and each wheel tick slides
 * the row of cards one card to the left (usePinnedSteps). The card in front is full
 * size with a field in its sticker colour behind it; the next ones wait at the right.
 * Phones and tablets: a row of cards you swipe sideways (native scroll snapping).
 */
export default function InsideSection() {
	const {t, i18n} = useTranslation();
	const vars = {brands: brandList(i18n.language || 'en')};
	// The battle line tells about Online Battle only once it is public (ranking-battle 7.4).
	const launched = useBattleLaunch()?.launched === true;
	const itemKey = (key: string) => (launched && key === 'battle' ? 'battle_online' : key);

	const [active, setActive] = useState(0);
	const trackRef = useRef<HTMLDivElement>(null);
	const pinRef = useRef<HTMLDivElement>(null);
	const {goTo} = usePinnedSteps({trackRef, pinRef, count: GROUPS.length, active, onChange: setActive});

	const stateOf = (i: number) => (i === active ? 'active' : i < active ? 'before' : 'after');

	return (
		<section className={b()}>
			<div
				ref={trackRef}
				className={b('track')}
				style={{'--count': GROUPS.length} as React.CSSProperties}
			>
				<div ref={pinRef} className={b('pin')}>
					<div className={b('scene')}>
						<header className={b('header')}>
							<NotationHeading className={b('title')} text={t('welcome_inside.title')} />
							<p className={b('lede')}>{t('welcome_inside.lede')}</p>
						</header>

						<div className={b('viewport')}>
							<ul className={b('cards')} style={{'--active': active} as React.CSSProperties}>
								{GROUPS.map((group, i) => (
									<li
										key={group.id}
										className={b('card', {state: stateOf(i)})}
										style={
											{
												'--face': STICKER[group.face],
												'--tint': stickerTint(group.face),
											} as React.CSSProperties
										}
									>
										{/* A sibling under the body, not a pseudo-element: the card scales, and a
										    transform would lift a pseudo-element over the card's own white. */}
										<span className={b('field')} aria-hidden="true" />
										<div className={b('card-body')}>
											<h3 className={b('group-title')}>
												<span className={b('sticker')} aria-hidden="true" />
												{t(`welcome_inside.${group.id}.title`)}
											</h3>
											<ul className={b('items')}>
												{group.items.map((item, k) => (
													<li
														key={item.key}
														className={b('item')}
														style={{'--i': k} as React.CSSProperties}
													>
														<span>{t(`welcome_inside.${group.id}.${itemKey(item.key)}`, vars)}</span>
														{item.pro && <span className={b('pro')}>Pro</span>}
													</li>
												))}
											</ul>
										</div>
									</li>
								))}
							</ul>
						</div>

						<StepTabs
							className={b('steps')}
							items={GROUPS.map((group) => ({
								key: group.id,
								label: t(`welcome_inside.${group.id}.title`),
								color: STICKER[group.face],
							}))}
							active={active}
							onSelect={goTo}
							label={t('welcome_inside.title')}
						/>

						<p className={b('platforms')}>{t('welcome_inside.platforms', {languages: SUPPORTED_LANGUAGES.length})}</p>
					</div>
				</div>
			</div>
		</section>
	);
}
