/**
 * AlgSetCard: one set in My Sets and in Community Sets (trainer-sets 7.1), a category card of the
 * menu with the set's first four cases. My Sets shows how much of the set is learned on this device
 * and, for the user's own, who can see it; the rest shows its owner. Long press, right click or
 * "..." opens the card's actions when the list gives some (holding "..." itself does not start a
 * long press).
 */
import React from 'react';
import {Link} from 'react-router-dom';
import {useTranslation} from 'react-i18next';
import {DotsThreeVertical, EyeSlash} from 'phosphor-react';
import block from '../../../styles/bem';
import {useTrainerDb} from '../../../util/hooks/useTrainerDb';
import {algToId} from '../../../util/trainer/algorithm_engine';
import {trainerAlgText} from '../../../util/trainer/set_queue';
import {buildSetPath} from '../../../util/trainer/url/trainer_url';
import {anchorOf, type ActionMenuAnchor} from '../../common/action_menu/ActionMenu';
import {getLearnedStatus} from '../hooks/useAlgorithmData';
import CaseThumb from '../menu/CaseThumb';
import {OwnerChip, VisibilityTag, useLongPress} from './parts';
import {progressCounts} from './set_ui';
import type {AlgSetSummaryData} from '../../../lib/alg_sets/types';
import '../menu/TrainerMenu.scss';
import './AlgSets.scss';

const b = block('alg-sets');
const card = block('trainer-menu');

interface Props {
	set: AlgSetSummaryData;
	variant: 'mine' | 'saved' | 'community';
	onMenu?: (set: AlgSetSummaryData, anchor: ActionMenuAnchor) => void;
}

function Learned({algorithms}: {algorithms: string[]}) {
	useTrainerDb();
	const {learned, learning} = progressCounts(
		algorithms.map((algorithm) => algToId(trainerAlgText(algorithm))),
		getLearnedStatus
	);
	const share = (count: number) => ({width: `${(count / algorithms.length) * 100}%`});
	return (
		<span className={card('category-progress')}>
			<span className={card('bar')}>
				<span className={card('bar-learned')} style={share(learned)} />
				<span className={card('bar-learning')} style={share(learning)} />
			</span>
			<span className={card('category-count')}>
				{learned}/{algorithms.length}
			</span>
		</span>
	);
}

export default function AlgSetCard({set, variant, onMenu}: Props) {
	const {t} = useTranslation();
	const openMenu = onMenu ? (anchor: ActionMenuAnchor) => onMenu(set, anchor) : null;
	const {handlers, consumeClick} = useLongPress(openMenu);
	const mine = variant === 'mine';
	const about = [t('trainer.sets.count', {count: set.item_count}), set.categories.join(', ')].filter(Boolean).join(': ');

	return (
		<div className={b('card', {menu: !!openMenu})} {...handlers}>
			<Link
				className={card('category')}
				to={buildSetPath(set)}
				onClick={(e) => {
					if (consumeClick()) e.preventDefault();
				}}
			>
				<span className={b('four')} aria-hidden="true">
					{[0, 1, 2, 3].map((i) => {
						const item = set.preview[i];
						return item ? (
							<CaseThumb
								key={i}
								info={{category: item.category, algorithm: trainerAlgText(item.algorithm)}}
								className={b('four-case')}
							/>
						) : (
							<span key={i} className={b('four-case', {empty: true})} />
						);
					})}
				</span>
				<span className={card('category-body')}>
					<span className={b('card-name')} title={set.name}>
						{set.name}
					</span>
					<span className={b('card-about')} title={about}>
						{about}
					</span>
					{variant !== 'community' && set.algorithms?.length ? <Learned algorithms={set.algorithms} /> : null}
					<span className={b('meta')}>
						{mine ? <VisibilityTag visibility={set.visibility} /> : <OwnerChip owner={set.owner} plain />}
						{variant === 'community' || (mine && set.visibility !== 'private') ? (
							<span>{t('trainer.sets.saves_count', {count: set.save_count})}</span>
						) : null}
						{set.hidden ? (
							<span className={b('hidden-tag')}>
								<EyeSlash size={13} weight="bold" aria-hidden="true" />
								{t('trainer.sets.hidden_tag')}
							</span>
						) : null}
					</span>
				</span>
			</Link>
			{openMenu ? (
				<button
					type="button"
					className={b('card-menu')}
					onClick={(e) => openMenu(anchorOf(e.currentTarget))}
					onTouchStart={(e) => e.stopPropagation()}
					onContextMenu={(e) => e.stopPropagation()}
					aria-label={t('trainer.sets.more_actions')}
					title={t('trainer.sets.more_actions')}
				>
					<DotsThreeVertical size={20} weight="bold" />
				</button>
			) : null}
		</div>
	);
}
