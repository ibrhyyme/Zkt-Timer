/**
 * CspTraceRoot: Square-1 CSP trace practice (/trainer/csp-trace), opened from the Square-1 tab
 * of the algorithm catalog. A random-state scramble is shown in the hold the trainer's CSP set
 * uses, each piece numbered in counting order; the user traces it, answers even or odd, and
 * sees the six groups and the set's algorithm for the answer. A pasted scramble skips the
 * question. Open to visitors: nothing is saved, the score lives for the visit.
 */
import React, {useCallback, useEffect, useMemo, useState} from 'react';
import {useHistory} from 'react-router-dom';
import {useTranslation} from 'react-i18next';
import block from '../../../styles/bem';
import TrainerModeHeader from '../common/TrainerModeHeader';
import Sq1Renderer from '../../modules/scramble/Sq1Renderer';
import Button from '../../common/button/Button';
import LoadingIcon from '../../common/LoadingIcon';
import {useCubePalette} from '../../../util/cube_colors/useCubePalette';
import {SQ1_FACES} from '../../../util/cube_colors/palette';
import {sq1PieceFaces, isSq1Sequence} from '../../../util/sq1/sq1_state';
import {buildCspHolds, traceCsp, CSP_CATEGORY, CspHold, CspTrace} from '../../../util/sq1/csp_trace';
import {fetchLibraryMains} from '../../../util/trainer/trainer_library';
import {generateScrambleAsync} from '../../../util/scramble-worker-manager';
import {ALGORITHMS_BASE} from '../../../util/trainer/url/trainer_url';
import './CspTrace.scss';

const b = block('trainer-csp');

type Answer = 'even' | 'odd';

interface Round {
	scramble: string;
	trace: CspTrace | null;
	/** A pasted scramble is shown answered; a practice one waits for the guess. */
	practice: boolean;
	guess: Answer | null;
}

export default function CspTraceRoot() {
	const {t} = useTranslation();
	const history = useHistory();
	const palette = useCubePalette();

	const [holds, setHolds] = useState<Map<string, CspHold> | null>(null);
	const [loadFailed, setLoadFailed] = useState(false);
	const [round, setRound] = useState<Round | null>(null);
	const [score, setScore] = useState({correct: 0, total: 0});
	const [ownScramble, setOwnScramble] = useState('');
	const [ownInvalid, setOwnInvalid] = useState(false);

	useEffect(() => {
		let alive = true;
		fetchLibraryMains()
			.then((library) => {
				if (!alive) return;
				const cases = (library[CSP_CATEGORY] || []).flatMap((sub) => sub.algorithms || []);
				setHolds(buildCspHolds(cases));
			})
			.catch(() => alive && setLoadFailed(true));
		return () => {
			alive = false;
		};
	}, []);

	const nextScramble = useCallback(() => {
		if (!holds) return;
		generateScrambleAsync('sqrs').then((scramble) => {
			setRound({scramble, trace: traceCsp(scramble, holds), practice: true, guess: null});
		});
	}, [holds]);

	useEffect(() => {
		if (holds && !round) nextScramble();
	}, [holds, round, nextScramble]);

	const colors = useMemo(() => {
		const out: Record<string, string> = {};
		SQ1_FACES.forEach((face, i) => {
			out[face] = palette.sq1[i];
		});
		return out;
	}, [palette]);

	const labels = useMemo(() => {
		if (!round?.trace) return undefined;
		const out: Record<number, string> = {};
		round.trace.topOrder.forEach((slot, i) => (out[slot] = String(i + 1)));
		round.trace.bottomOrder.forEach((slot, i) => (out[slot] = String(i + 1)));
		return out;
	}, [round]);

	// The URL sync puts the Algorithm Trainer back in its study mode on the catalog.
	const goCatalog = () => history.push(ALGORITHMS_BASE);

	const answer = (guess: Answer) => {
		if (!round?.trace || round.guess) return;
		const right = (guess === 'odd') === round.trace.odd;
		setRound({...round, guess});
		setScore((s) => ({correct: s.correct + (right ? 1 : 0), total: s.total + 1}));
	};

	const showOwn = (e: React.FormEvent) => {
		e.preventDefault();
		if (!holds || !ownScramble.trim()) return;
		const trace = isSq1Sequence(ownScramble) ? traceCsp(ownScramble, holds) : null;
		setOwnInvalid(!trace);
		if (trace) setRound({scramble: ownScramble.trim(), trace, practice: false, guess: null});
	};

	const parityWord = (odd: boolean) => t(odd ? 'trainer.csp_trace.odd' : 'trainer.csp_trace.even');

	const renderChip = (piece: number, colourOnly: boolean, key: number) => {
		const faces = sq1PieceFaces(piece);
		const shown = colourOnly ? [faces[0]] : faces.slice(1);
		return (
			<span key={key} className={b('chip', {corner: !colourOnly && shown.length === 2})}>
				{shown.map((face, i) => (
					<span key={i} className={b('chip-part')} style={{background: colors[face]}} />
				))}
			</span>
		);
	};

	const trace = round?.trace ?? null;
	const revealed = !!round && (!round.practice || !!round.guess);

	let body: React.ReactNode;
	if (loadFailed) {
		body = <p className={b('note')}>{t('trainer.csp_trace.load_error')}</p>;
	} else if (!holds || !round) {
		body = (
			<div className={b('loading')}>
				<LoadingIcon />
			</div>
		);
	} else {
		body = (
			<>
				<section className={b('puzzle')}>
					<p className={b('scramble')}>{round.scramble.replace(/`/g, '')}</p>
					{trace ? (
						<>
							<div className={b('hold')}>
								<span className={b('eyebrow')}>{t('trainer.csp_trace.hold')}</span>
								{trace.flipped ? <span className={b('tag')}>z2</span> : null}
								<span className={b('tag')}>{`(${trace.twist[0]},${trace.twist[1]})`}</span>
								<span className={b('shape')}>{trace.shape}</span>
							</div>
							<div className={b('figure')}>
								<Sq1Renderer scramble="" state={trace.held} traceLabels={labels} baseWidth={34} />
							</div>
							<p className={b('note')}>{t('trainer.csp_trace.how')}</p>
						</>
					) : null}
				</section>

				{trace && round.practice ? (
					<section className={b('question')}>
						<div className={b('answers')}>
							{(['even', 'odd'] as Answer[]).map((a) => {
								const isTruth = (a === 'odd') === trace.odd;
								const state = !round.guess ? undefined : isTruth ? 'right' : round.guess === a ? 'wrong' : undefined;
								return (
									<button
										key={a}
										type="button"
										className={b('answer', {[state || 'idle']: true})}
										onClick={() => answer(a)}
										disabled={!!round.guess}
									>
										{parityWord(a === 'odd')}
									</button>
								);
							})}
						</div>
						{score.total > 0 ? (
							<span className={b('score')}>{t('trainer.csp_trace.score', {correct: score.correct, total: score.total})}</span>
						) : null}
					</section>
				) : null}

				{trace && revealed ? (
					<section className={b('result')}>
						<table className={b('groups')}>
							<tbody>
								{trace.groups.map((g) => (
									<tr key={g.id}>
										<th scope="row">{t(`trainer.csp_trace.groups.${g.id}`)}</th>
										<td>
											<div className={b('chips')}>
												{g.pieces.map((p, i) => renderChip(p, g.id === 'corner_colors' || g.id === 'edge_colors', i))}
											</div>
										</td>
										<td className={b('parity', {odd: g.odd})}>{parityWord(g.odd)}</td>
									</tr>
								))}
								<tr className={b('total')}>
									<th scope="row">{t('trainer.csp_trace.title')}</th>
									<td />
									<td className={b('parity', {odd: trace.odd})}>{parityWord(trace.odd)}</td>
								</tr>
							</tbody>
						</table>
						{trace.algorithm ? (
							<div className={b('algorithm')}>
								<span className={b('eyebrow')}>{t('trainer.csp_trace.algorithm', {parity: parityWord(trace.odd)})}</span>
								<span className={b('alg')}>{trace.algorithm}</span>
							</div>
						) : (
							<p className={b('note')}>
								{trace.cubeShape && !trace.odd
									? t('trainer.csp_trace.cube_shape')
									: t('trainer.csp_trace.no_algorithm', {parity: parityWord(trace.odd)})}
							</p>
						)}
					</section>
				) : null}

				<div className={b('actions')}>
					<Button primary large text={t('trainer.csp_trace.next')} onClick={nextScramble} />
				</div>

				<form className={b('own')} onSubmit={showOwn}>
					<label className={b('eyebrow')} htmlFor="csp-own-scramble">
						{t('trainer.csp_trace.own_scramble')}
					</label>
					<div className={b('own-row')}>
						<input
							id="csp-own-scramble"
							className={b('input', {invalid: ownInvalid})}
							value={ownScramble}
							onChange={(e) => {
								setOwnScramble(e.target.value);
								setOwnInvalid(false);
							}}
							placeholder="(1,0)/ (-1,-1)/ (3,0)/"
							spellCheck={false}
							autoCapitalize="off"
							autoCorrect="off"
						/>
						<Button gray type="submit" text={t('trainer.csp_trace.show')} />
					</div>
					{ownInvalid ? <p className={b('error')}>{t('trainer.csp_trace.invalid')}</p> : null}
				</form>
			</>
		);
	}

	return (
		<>
			<TrainerModeHeader
				kind="csp-trace"
				trail={[{label: t('trainer.mode_header.algorithms'), onClick: goCatalog}, {label: t('trainer.csp_trace.title'), icon: true}]}
				onBack={goCatalog}
			/>
			<div className={b()}>
				<div className={b('column')}>{body}</div>
			</div>
		</>
	);
}
