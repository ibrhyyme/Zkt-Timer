/**
 * CaseInspector: one case up close. Its picture, the algorithm studied for it with the other ones
 * to choose from, its times, and its mark. Beside the table on a wide screen; CaseSheet carries it
 * on the rest.
 */
import React, {useEffect, useMemo, useState} from 'react';
import {useTranslation} from 'react-i18next';
import {useDispatch} from 'react-redux';
import {CaretDown, CaretUp, Check, Plus, X} from 'phosphor-react';
import block from '../../../../styles/bem';
import {gqlQueryTyped} from '../../../api';
import {TrainerAlternativesDocument} from '../../../../@types/generated/graphql';
import {useMe} from '../../../../util/hooks/useMe';
import {useTrainerDb} from '../../../../util/hooks/useTrainerDb';
import {algToId, isLLCategory} from '../../../../util/trainer/algorithm_engine';
import {findLibraryCase, mergeCaseAlternatives, sameVariant} from '../../../../util/trainer/case_alternatives';
import {getAlgNotation} from '../../../../util/trainer/trainer_library';
import {trainerAlgText} from '../../../../util/trainer/set_queue';
import {caseRows, formatCaseTime} from '../../../../util/trainer/case_rows';
import type {CaseRow} from '../../../../util/trainer/case_rows';
import {subsetLabel} from '../../../../util/trainer/subset_label';
import {formatLastUsed} from '../../../settings/cubes/cube_labels';
import Button from '../../../common/button/Button';
import {openAddToSet} from '../../sets/AddToSetSheet';
import {toAddItems} from '../../sets/add_items';
import CasePattern from '../../common/CasePattern';
import {
	averageOfTwelve,
	deleteCustomAlternative,
	fetchLibraryCategory,
	getCustomAlternatives,
	getEffectiveTime,
	getLastTimes,
	saveAlgorithm,
	setLearnedStatus,
} from '../../hooks/useAlgorithmData';
import type {AlgorithmEntry, CubeFace, LearnedStatus} from '../../types';
import './CasePage.scss';

const b = block('trainer-cases');

/** By LearnedStatus: what the mark of a case says. */
export const MARK_LABELS = ['trainer.sets.flag_none', 'trainer.sets.flag_learning', 'trainer.sets.flag_learned'] as const;
const MARK_CHOICES = ['trainer.cases.unmarked', MARK_LABELS[1], MARK_LABELS[2]] as const;
const SHOWN_SOLVES = 10;

function openLogin() {
	window.location.href = '/login?redirect=' + encodeURIComponent(window.location.pathname + window.location.search);
}

/** The algorithms known for the case: library, shared pool, and the ones added on this device. */
function Alternatives({row, onPick}: {row: CaseRow; onPick: (algorithm: string) => void}) {
	const {t} = useTranslation();
	const {category, subset, name, algorithm} = row;
	const dbVersion = useTrainerDb();
	const signedIn = !!useMe();
	const [entry, setEntry] = useState<AlgorithmEntry | null>(null);
	const [pool, setPool] = useState<string[]>([]);

	// Signing in swaps the public alternatives for the full list.
	useEffect(() => {
		let alive = true;
		fetchLibraryCategory(category).then(
			(subsets) => alive && setEntry(findLibraryCase({[category]: subsets}, category, name)?.entry ?? null),
			() => {}
		);
		if (signedIn && isLLCategory(category)) {
			gqlQueryTyped(TrainerAlternativesDocument, {category, caseName: name}).then(
				(res) => alive && setPool((res?.data?.trainerAlternatives || []).map((alt) => alt.original_input)),
				() => {}
			);
		}
		return () => {
			alive = false;
		};
	}, [category, name, signedIn]);

	const own = useMemo(() => getCustomAlternatives(category, subset, name), [category, subset, name, dbVersion]);
	if (!entry) return null;

	const known = mergeCaseAlternatives({primary: entry.algorithm, library: entry.alternatives, pool});
	const listed = mergeCaseAlternatives({library: known, guest: own});
	// The one in use stays in sight even when the library no longer has it.
	const all = listed.some((alg) => sameVariant(alg, algorithm)) ? listed : [algorithm, ...listed];
	const locked = signedIn ? 0 : Math.max(0, (entry.alternativeCount || 0) - (entry.alternatives?.length || 0));

	return (
		<div className={b('alts')}>
			{all.map((alg) => {
				const used = sameVariant(alg, algorithm);
				const written = getAlgNotation(category, alg);
				const removable = !known.some((other) => sameVariant(other, alg)) && own.some((other) => sameVariant(other, alg));
				return (
					<div key={alg} className={b('alt-row')}>
						<button type="button" aria-pressed={used} className={b('alt', {used})} onClick={() => onPick(alg)}>
							<span className={b('alt-text')}>
								<code>{alg}</code>
								{written ? <span className={b('alt-written')}>{written}</span> : null}
							</span>
							{used ? <Check size={14} weight="bold" aria-hidden="true" /> : null}
						</button>
						{removable ? (
							<button
								type="button"
								className={b('alt-delete')}
								aria-label={`${t('trainer.sets.delete')}: ${alg}`}
								onClick={() => deleteCustomAlternative(category, subset, name, alg)}
							>
								<X size={14} />
							</button>
						) : null}
					</div>
				);
			})}
			{locked > 0 ? (
				<button type="button" className={b('link')} onClick={openLogin}>
					{t('trainer.alg_detail_locked', {count: locked})}
				</button>
			) : null}
		</div>
	);
}

function LastSolves({algId}: {algId: string}) {
	const {t} = useTranslation();
	const times = getLastTimes(algId).slice(-SHOWN_SOLVES).map(getEffectiveTime);
	const finished = times.filter((time): time is number => time !== null);
	const most = Math.max(...finished);
	const best = Math.min(...finished);
	return (
		<div className={b('solves', {empty: !times.length})}>
			<p className={b('solves-title')}>{t('trainer.cases.last_ten')}</p>
			<div className={b('bars')}>
				{times.map((time, i) => (
					<span
						key={i}
						className={b('bar', {best: time === best, dnf: time === null})}
						style={time === null ? undefined : {height: `${(time / most) * 100}%`}}
						title={time === null ? 'DNF' : formatCaseTime(time)}
					/>
				))}
			</div>
		</div>
	);
}

interface Props {
	row: CaseRow;
	topFace: CubeFace;
	frontFace: CubeFace;
	/** The case has a new algorithm (already saved), as the trainer writes it. */
	onAlgorithm: (algorithm: string) => void;
}

export default function CaseInspector({row, topFace, frontFace, onAlgorithm}: Props) {
	const {t, i18n} = useTranslation();
	const [choosing, setChoosing] = useState(false);
	const {category, subset, name, algorithm, algId, status} = row;
	const written = getAlgNotation(category, algorithm);

	const pick = (alg: string) => {
		setChoosing(false);
		if (sameVariant(alg, algorithm)) return;
		saveAlgorithm(category, subset, name, alg);
		onAlgorithm(trainerAlgText(alg));
	};

	const about = [row.slot && t(`trainer.f2l_slot_${row.slot}`), subsetLabel(t, subset), formatLastUsed(row.last, i18n.language)];
	const stats: [string, string | number][] = [
		[t('trainer.card_best'), formatCaseTime(row.best)],
		[t('trainer.card_ao5'), formatCaseTime(row.ao5)],
		['Ao12', formatCaseTime(averageOfTwelve(algId))],
		[t('trainer.cases.solves'), row.solves],
	];

	return (
		<>
			<div className={b('about')}>
				<span className={b('about-pic')}>
					<CasePattern category={category} algorithm={algorithm} topFace={topFace} frontFace={frontFace} fit />
				</span>
				<div className={b('about-body')}>
					<h2 className={b('about-name')}>{row.label}</h2>
					<p className={b('about-detail')}>{about.filter(Boolean).join(', ')}</p>
				</div>
			</div>
			<div className={b('part')}>
				<p className={b('case-alg')}>
					<code>{algorithm}</code>
					{written ? <span className={b('alt-written')}>{written}</span> : null}
				</p>
				<button type="button" className={b('other')} aria-expanded={choosing} onClick={() => setChoosing(!choosing)}>
					{t('trainer.cases.other_alg')}
					{choosing ? <CaretUp size={12} weight="bold" /> : <CaretDown size={12} weight="bold" />}
				</button>
				{choosing ? <Alternatives row={row} onPick={pick} /> : null}
			</div>
			<dl className={b('part', {stats: true})}>
				{stats.map(([label, value]) => (
					<div key={label} className={b('stat')}>
						<dt>{label}</dt>
						<dd>{value}</dd>
					</div>
				))}
			</dl>
			<div className={b('part')}>
				<LastSolves algId={algId} />
			</div>
			<div className={b('part', {marks: true})} role="group" aria-label={t('trainer.card_learned_status')}>
				{MARK_CHOICES.map((label, i) => (
					<button
						key={label}
						type="button"
						aria-pressed={status === i}
						className={b('mark-choice', {on: status === i})}
						onClick={() => setLearnedStatus(algId, i as LearnedStatus)}
					>
						{t(label)}
					</button>
				))}
			</div>
		</>
	);
}

interface SheetProps extends Props {
	checked: boolean;
	onCheck: (on: boolean) => void;
	/** Injected by Modal. */
	onClose?: () => void;
}

/** The case in a sheet. It opens outside the trainer's context, so it keeps its own copy of the case. */
export function CaseSheet({row: opened, checked: initially, onCheck, onAlgorithm, ...view}: SheetProps) {
	const {t} = useTranslation();
	const reduxDispatch = useDispatch();
	const signedIn = !!useMe();
	useTrainerDb();
	const [algorithm, setAlgorithm] = useState(opened.algorithm);
	const [checked, setChecked] = useState(initially);
	const [row] = caseRows([{...opened, algorithm, algId: algToId(algorithm)}]);

	return (
		<div className={b('sheet')}>
			<CaseInspector
				{...view}
				row={row}
				onAlgorithm={(next) => {
					setAlgorithm(next);
					onAlgorithm(next);
				}}
			/>
			<div className={b('sheet-actions')}>
				{signedIn ? (
					<Button
						fullWidth
						iconFirst
						icon={<Plus weight="bold" />}
						text={t('trainer.sets.add_to.button')}
						onClick={() => openAddToSet(reduxDispatch, t, toAddItems([row]))}
					/>
				) : null}
				<Button
					primary
					fullWidth
					iconFirst
					icon={checked ? <Check weight="bold" /> : undefined}
					text={checked ? t('trainer.sets.picker.remove') : t('trainer.cases.select')}
					onClick={() => {
						setChecked(!checked);
						onCheck(!checked);
					}}
				/>
			</div>
		</div>
	);
}
