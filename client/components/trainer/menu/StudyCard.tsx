/**
 * StudyCard: the menu's top card for someone who has studied here. The study left last with its
 * next cases, the slowest cases, and the last seven days.
 *
 * The parts keep their size while the numbers are read (menu_data.ts), so nothing below moves.
 */
import React, {useState} from 'react';
import {useHistory, useLocation} from 'react-router-dom';
import {useTranslation} from 'react-i18next';
import {Check, Play} from 'phosphor-react';
import block from '../../../styles/bem';
import Button from '../../common/button/Button';
import {useIsMobile} from '../../../util/hooks/useIsMobile';
import {getTimeString} from '../../../util/time';
import {formatInteger, intlLocale} from '../../../util/locale_format';
import {formatLastUsed} from '../../settings/cubes/cube_labels';
import {menuStudyMode} from '../../../util/trainer/study_mode';
import {canStudyWithSmartCube, startSetStudyPayload} from '../../../util/trainer/set_queue';
import {isRoundDone, startStudyPayload} from '../../../util/trainer/last_study';
import type {LastStudy} from '../../../util/trainer/last_study';
import {caseTitle} from '../../../util/trainer/case_rows';
import {cardOf} from '../../../util/trainer/study_summary';
import type {LibraryCase} from '../../../util/trainer/study_summary';
import {categoryDisplayName} from '../../../util/trainer/catalog';
import {buildAlgorithmsPath, buildSetPath, keepLanguageParam} from '../../../util/trainer/url/trainer_url';
import {categoryToSlug} from '../../../util/trainer/url/category_slug';
import {loadSetForStudy} from '../../../lib/alg_sets/types';
import {useTrainerContext} from '../TrainerContext';
import {getBestTime} from '../hooks/useAlgorithmData';
import type {StartStudyPayload} from '../types';
import CaseThumb from './CaseThumb';
import type {MenuData} from './menu_data';
import './TrainerMenu.scss';

const b = block('trainer-menu');

/** Case pictures of a round: the last solved ones, then the next ones, this many together. */
const ROUND_THUMBS = 8;
const DONE_THUMBS = 5;
const NAMED_NEXT = 3;
const SLOW_CASES = 4;

/** Opens the study screen with these cases, in the mode picked on the menu when the cube can run them. */
function useStartStudy() {
	const {state, dispatch} = useTrainerContext();
	return (study: StartStudyPayload) => {
		const mode = study.items.every((card) => canStudyWithSmartCube(card.category)) ? menuStudyMode(state) : 'standard';
		dispatch({type: 'SET_STUDY_MODE', payload: mode, remember: false});
		dispatch({type: 'START_STUDY', payload: study});
	};
}

function LastStudyPart({study, data}: {study: LastStudy; data: MenuData}) {
	const {t, i18n} = useTranslation();
	const history = useHistory();
	const {state, dispatch} = useTrainerContext();
	const startStudy = useStartStudy();
	const [loading, setLoading] = useState(false);

	const {order, index, solved} = study.round;
	const over = isRoundDone(study.round);
	const cases = (keys: string[]) => keys.map(data.caseOf).filter((info): info is LibraryCase => !!info);
	const done = cases(over ? order : order.filter((key) => key in solved));
	const next = over ? [] : cases(order.slice(index).filter((key) => !(key in solved)));
	const shownDone = done.slice(over ? -ROUND_THUMBS : -DONE_THUMBS);
	const shownNext = next.slice(0, ROUND_THUMBS - shownDone.length);

	const name = study.set?.name || categoryDisplayName(study.category);
	const when = formatLastUsed(study.at, i18n.language);
	const title = over
		? name
			? t('trainer.menu.last_study_named', {name})
			: t('trainer.menu.last_study')
		: name
			? t('trainer.menu.left_off_named', {name})
			: t('trainer.menu.left_off');

	const go = async () => {
		if (!study.set) {
			startStudy(startStudyPayload(study, (key) => {
				const info = data.caseOf(key);
				return info && cardOf(info);
			}));
			return;
		}
		const {code} = study.set;
		setLoading(true);
		const set = await loadSetForStudy(code).catch(() => null);
		if (!set) {
			// Its page says why the set cannot be opened.
			history.push(buildSetPath({code}));
			return;
		}
		dispatch({type: 'SET_STUDY_MODE', payload: menuStudyMode(state), remember: false});
		dispatch({
			type: 'START_SET_STUDY',
			payload: {...startSetStudyPayload(set, getBestTime, study.items), resume: over ? undefined : study.round},
		});
	};

	return (
		<>
			<h2 className={b('part-title')}>{title}</h2>
			<p className={b('part-note')}>
				{when}
				{': '}
				{over
					? t('trainer.sets.picker.case_count', {count: order.length})
					: t('trainer.menu.round_progress', {
							done: Object.keys(solved).length,
							total: order.length,
							left: order.slice(index).filter((key) => !(key in solved)).length,
						})}
			</p>
			<div className={b('round')}>
				{shownDone.map((info) => (
					<CaseThumb key={info.name + info.category} info={info} className={b('round-case')}>
						<span className={b('round-tick')}>
							<Check size={9} weight="bold" />
						</span>
					</CaseThumb>
				))}
				{shownDone.length && shownNext.length ? <span className={b('round-divider')} /> : null}
				{shownNext.map((info) => (
					<CaseThumb key={info.name + info.category} info={info} className={b('round-case')} />
				))}
			</div>
			{next.length ? (
				<p className={b('part-next')}>
					{t('trainer.menu.next_cases', {names: next.slice(0, NAMED_NEXT).map((info) => caseTitle(info.name, t)).join(', ')})}
				</p>
			) : null}
			<div className={b('part-action')}>
				<Button
					primary
					iconFirst
					icon={<Play weight="fill" />}
					text={over ? t('trainer.menu.study_again') : t('trainer.menu.continue')}
					loading={loading}
					onClick={go}
				/>
			</div>
		</>
	);
}

/** Solves from before the menu kept the last study: the category solved last. */
function LastCategoryPart({data}: {data: MenuData}) {
	const {t, i18n} = useTranslation();
	const {state} = useTrainerContext();
	const {search} = useLocation();
	const [category, last] = Object.entries(data.summary.categories).reduce<[string, number]>(
		(found, [name, {lastStudied}]) => (lastStudied !== null && lastStudied > found[1] ? [name, lastStudied] : found),
		['', 0]
	);
	if (!category) return null;
	const {cover, total} = data.categories[category];
	const name = categoryDisplayName(category);
	return (
		<>
			<h2 className={b('part-title')}>{t('trainer.menu.last_study_named', {name})}</h2>
			<p className={b('part-note')}>
				{formatLastUsed(last, i18n.language)}
				{': '}
				{t('trainer.catalog.progress', {learned: data.summary.categories[category].learned, total})}
			</p>
			<div className={b('round')}>
				<CaseThumb info={{category, algorithm: cover}} className={b('round-case')} />
			</div>
			<div className={b('part-action')}>
				<Button
					primary
					text={t('trainer.menu.open_category', {name})}
					to={keepLanguageParam(
						buildAlgorithmsPath(null, {cat: categoryToSlug(category), mode: menuStudyMode(state)}),
						search
					)}
				/>
			</div>
		</>
	);
}

function SlowPart({data}: {data: MenuData | null}) {
	const {t} = useTranslation();
	const {state} = useTrainerContext();
	const startStudy = useStartStudy();
	const phone = useIsMobile();
	const smart = menuStudyMode(state) === 'smart';
	const slow = (data?.summary.slow ?? [])
		.filter(({card}) => !smart || canStudyWithSmartCube(card.category))
		.slice(0, SLOW_CASES);

	return (
		<div className={b('part', {slow: true})}>
			<h2 className={b('part-title')}>{t('trainer.menu.slowest')}</h2>
			{data && !(phone && slow.length) ? (
				<p className={b('part-note')}>{slow.length ? t('trainer.menu.slowest_desc') : t('trainer.menu.slowest_none')}</p>
			) : null}
			{slow.length ? (
				<div className={b('slow-row')}>
					<div className={b('slow')}>
						{slow.map(({card, ao5}) => (
							<div key={card.category + card.name} className={b('slow-case')}>
								<CaseThumb info={card} className={b('slow-pic')} />
								<span className={b('slow-name')}>{caseTitle(card.name, t)}</span>
								<span className={b('slow-time')}>{getTimeString(ao5 / 1000)}</span>
							</div>
						))}
					</div>
					<div className={b('part-action')}>
						<Button
							text={phone ? t('trainer.sets.study') : t('trainer.menu.study_these')}
							title={phone ? t('trainer.menu.study_these') : undefined}
							onClick={() => startStudy({items: slow.map(({card}) => card), category: ''})}
						/>
					</div>
				</div>
			) : null}
		</div>
	);
}

export function WeekPart({data}: {data: MenuData | null}) {
	const {t, i18n} = useTranslation();
	const days = data?.summary.days ?? [];
	const total = days.reduce((sum, count) => sum + count, 0);
	const most = Math.max(1, ...days);
	const weekday = new Intl.DateTimeFormat(intlLocale(i18n.language), {weekday: 'short'});
	const today = new Date();

	return (
		<div className={b('part')}>
			<h2 className={b('part-title')}>{t('trainer.menu.week')}</h2>
			{data ? (
				<>
					<p className={b('part-note')}>
						{t('sessions.solve_count', {
							count: total,
							countText: formatInteger(total, i18n.language) + (data.summary.daysAtLeast ? '+' : ''),
						})}
					</p>
					<div className={b('week')} aria-hidden="true">
						{days.map((count, i) => {
							const day = new Date(today.getFullYear(), today.getMonth(), today.getDate() - (days.length - 1 - i));
							return (
								<span key={i} className={b('day')}>
									<span className={b('day-track')}>
										<span
											className={b('day-bar', {empty: count === 0})}
											style={count ? {height: `${(count / most) * 100}%`} : undefined}
										/>
									</span>
									<span className={b('day-name')}>{weekday.format(day)}</span>
								</span>
							);
						})}
					</div>
					<p className={b('part-total')}>
						{t('trainer.sets.progress', {learned: data.summary.learned, learning: data.summary.learning})}
					</p>
				</>
			) : null}
		</div>
	);
}

export default function StudyCard({data, week}: {data: MenuData | null; week: boolean}) {
	return (
		<div className={b('card', {top: true})}>
			<div className={b('part')}>
				{data?.lastStudy ? <LastStudyPart study={data.lastStudy} data={data} /> : data ? <LastCategoryPart data={data} /> : null}
			</div>
			<SlowPart data={data} />
			{week ? <WeekPart data={data} /> : null}
		</div>
	);
}
