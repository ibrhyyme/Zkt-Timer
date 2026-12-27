/**
 * CspTraceRoot: Square-1 CSP trace (/trainer/csp-trace), opened from the Square-1 tab of the
 * algorithm catalog. The user's own scramble (typed, or opened from a ?scramble= link) is
 * traced at once; without one a random-state scramble waits for an Even / Odd guess. The
 * puzzle is shown in the hold the trainer's CSP set uses, each piece numbered in counting
 * order, with the six groups and the set's algorithm. The count start can be moved per
 * layer and the top / bottom colours picked, as the user's own method needs. Open to
 * visitors: nothing is saved but the colours (the user's Square-1 colour setting), the
 * score lives for the visit.
 */
import React, {useCallback, useEffect, useMemo, useState} from 'react';
import {useHistory, useLocation} from 'react-router-dom';
import {useTranslation} from 'react-i18next';
import {CaretLeft, CaretRight} from 'phosphor-react';
import block from '../../../styles/bem';
import TrainerModeHeader from '../common/TrainerModeHeader';
import Sq1Renderer from '../../modules/scramble/Sq1Renderer';
import Button from '../../common/button/Button';
import LoadingIcon from '../../common/LoadingIcon';
import {useCubePalette} from '../../../util/cube_colors/useCubePalette';
import {DEFAULT_SQ1_COLORS, SQ1_FACES} from '../../../util/cube_colors/palette';
import {setSetting} from '../../../db/settings/update';
import {sq1PieceFaces, isSq1Sequence} from '../../../util/sq1/sq1_state';
import {buildCspHolds, traceCsp, CSP_CATEGORY, CspHold, CspOffset} from '../../../util/sq1/csp_trace';
import {fetchLibraryMains} from '../../../util/trainer/trainer_library';
import {generateScrambleAsync} from '../../../util/scramble-worker-manager';
import {ALGORITHMS_BASE, HUB_PATH} from '../../../util/trainer/url/trainer_url';
import './CspTrace.scss';

const b = block('trainer-csp');

type Answer = 'even' | 'odd';
type Layer = keyof CspOffset;
type FaceColour = 'yellow' | 'white' | 'black';

interface Round {
	scramble: string;
	/** A practice scramble waits for the guess; the user's own is shown answered. */
	practice: boolean;
	guess: Answer | null;
}

const U = SQ1_FACES.indexOf('U');
const D = SQ1_FACES.indexOf('D');

// Black is a dark grey: the pieces are outlined in black, and on a pure black face the
// borders between them would vanish.
const FACE_HEX: Record<FaceColour, string> = {yellow: DEFAULT_SQ1_COLORS[U], white: DEFAULT_SQ1_COLORS[D], black: '#303030'};
const PRESETS: [FaceColour, FaceColour][] = [
	['yellow', 'white'],
	['white', 'yellow'],
	['black', 'white'],
	['white', 'black'],
	['black', 'yellow'],
	['yellow', 'black'],
];

const NO_OFFSET: CspOffset = {top: 0, bottom: 0};
const MAX_OFFSET = 11;

const scrambleParam = (search: string) => new URLSearchParams(search).get('scramble')?.trim() || '';

export default function CspTraceRoot() {
	const {t} = useTranslation();
	const history = useHistory();
	const location = useLocation();
	const palette = useCubePalette();

	const [holds, setHolds] = useState<Map<string, CspHold> | null>(null);
	const [loadFailed, setLoadFailed] = useState(false);
	const [round, setRound] = useState<Round | null>(null);
	const [score, setScore] = useState({correct: 0, total: 0});
	const [ownScramble, setOwnScramble] = useState(() => scrambleParam(location.search));
	const [ownInvalid, setOwnInvalid] = useState(false);
	const [offset, setOffset] = useState<CspOffset>(NO_OFFSET);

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

	const trace = useMemo(() => (holds && round ? traceCsp(round.scramble, holds, offset) : null), [holds, round, offset]);

	const nextScramble = useCallback(() => {
		if (!holds) return;
		// A practice scramble is not the linked one any more.
		if (scrambleParam(history.location.search)) history.replace({search: ''});
		generateScrambleAsync('sqrs').then((scramble) => setRound({scramble, practice: true, guess: null}));
	}, [holds, history]);

	// The first round: the linked scramble when it reads, else a practice one.
	useEffect(() => {
		if (!holds || round) return;
		const linked = scrambleParam(location.search);
		if (linked && isSq1Sequence(linked) && traceCsp(linked, holds)) {
			setRound({scramble: linked, practice: false, guess: null});
		} else {
			if (linked) setOwnInvalid(true);
			nextScramble();
		}
	}, [holds, round, location.search, nextScramble]);

	const colors = useMemo(() => {
		const out: Record<string, string> = {};
		SQ1_FACES.forEach((face, i) => {
			out[face] = palette.sq1[i];
		});
		return out;
	}, [palette]);

	const labels = useMemo(() => {
		if (!trace) return undefined;
		const out: Record<number, string> = {};
		trace.topOrder.forEach((slot, i) => (out[slot] = String(i + 1)));
		trace.bottomOrder.forEach((slot, i) => (out[slot] = String(i + 1)));
		return out;
	}, [trace]);

	// The URL sync puts the Algorithm Trainer back in its study mode on the catalog.
	const goCatalog = () => history.push(ALGORITHMS_BASE);

	const answer = (guess: Answer) => {
		if (!round || !trace || round.guess) return;
		const right = (guess === 'odd') === trace.odd;
		setRound({...round, guess});
		setScore((s) => ({correct: s.correct + (right ? 1 : 0), total: s.total + 1}));
	};

	const showOwn = (e: React.FormEvent) => {
		e.preventDefault();
		const scramble = ownScramble.trim();
		if (!holds || !scramble) return;
		const valid = isSq1Sequence(scramble) && !!traceCsp(scramble, holds);
		setOwnInvalid(!valid);
		if (!valid) return;
		setRound({scramble, practice: false, guess: null});
		// The address carries the scramble, so the page can be shared or bookmarked.
		history.replace({search: `?scramble=${encodeURIComponent(scramble)}`});
	};

	const stepOffset = (layer: Layer, by: number) =>
		setOffset((o) => ({...o, [layer]: Math.max(-MAX_OFFSET, Math.min(MAX_OFFSET, o[layer] + by))}));

	const pickColours = (top: FaceColour, bottom: FaceColour) => {
		const next = [...palette.sq1];
		next[U] = FACE_HEX[top];
		next[D] = FACE_HEX[bottom];
		setSetting('sq1_face_colors', next);
	};

	const parityWord = (odd: boolean) => t(odd ? 'trainer.csp_trace.odd' : 'trainer.csp_trace.even');
	const colourWord = (c: FaceColour) => t(`trainer.csp_trace.color_${c}`);
	const shifted = offset.top !== 0 || offset.bottom !== 0;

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

	const ownForm = (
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
	);

	const controls = (
		<div className={b('controls')}>
			<div className={b('control')}>
				<span className={b('eyebrow')}>{t('trainer.csp_trace.counting')}</span>
				<div className={b('steppers')}>
					{(['top', 'bottom'] as Layer[]).map((layer) => (
						<div key={layer} className={b('stepper')}>
							<span className={b('stepper-label')}>{t(`trainer.csp_trace.${layer}`)}</span>
							<button
								type="button"
								className={b('step')}
								onClick={() => stepOffset(layer, -1)}
								aria-label={`${t(`trainer.csp_trace.${layer}`)} -1`}
							>
								<CaretLeft weight="bold" />
							</button>
							<span className={b('step-value')} aria-live="polite">
								{offset[layer]}
							</span>
							<button
								type="button"
								className={b('step')}
								onClick={() => stepOffset(layer, 1)}
								aria-label={`${t(`trainer.csp_trace.${layer}`)} +1`}
							>
								<CaretRight weight="bold" />
							</button>
						</div>
					))}
					{shifted ? (
						<button type="button" className={b('reset')} onClick={() => setOffset(NO_OFFSET)}>
							{t('trainer.csp_trace.counting_reset')}
						</button>
					) : null}
				</div>
			</div>
			<div className={b('control')}>
				<span className={b('eyebrow')}>{t('trainer.csp_trace.colors')}</span>
				<div className={b('presets')}>
					{PRESETS.map(([top, bottom]) => {
						const active = palette.sq1[U] === FACE_HEX[top] && palette.sq1[D] === FACE_HEX[bottom];
						const name = `${colourWord(top)} / ${colourWord(bottom)}`;
						return (
							<button
								key={`${top}-${bottom}`}
								type="button"
								className={b('preset', {active})}
								onClick={() => pickColours(top, bottom)}
								aria-pressed={active}
								aria-label={name}
								title={name}
							>
								<span className={b('preset-half')} style={{background: FACE_HEX[top]}} />
								<span className={b('preset-half')} style={{background: FACE_HEX[bottom]}} />
							</button>
						);
					})}
				</div>
			</div>
		</div>
	);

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
				{ownForm}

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
							{controls}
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
								<span className={b('eyebrow')}>{t('trainer.csp_trace.algorithm', {parity: parityWord(trace.setOdd)})}</span>
								<span className={b('alg')}>{trace.algorithm}</span>
							</div>
						) : (
							<p className={b('note')}>
								{trace.cubeShape && !trace.setOdd
									? t('trainer.csp_trace.cube_shape')
									: t('trainer.csp_trace.no_algorithm', {parity: parityWord(trace.setOdd)})}
							</p>
						)}
						{shifted ? <p className={b('note')}>{t('trainer.csp_trace.counting_note')}</p> : null}
					</section>
				) : null}

				<div className={b('actions')}>
					<Button primary large text={t('trainer.csp_trace.next')} onClick={nextScramble} />
				</div>
			</>
		);
	}

	return (
		<>
			<TrainerModeHeader
				trail={[{label: t('trainer.title'), onClick: () => history.push(HUB_PATH)}, {label: 'Square-1', onClick: goCatalog}, {label: t('trainer.csp_trace.title')}]}
				onBack={goCatalog}
			/>
			<div className={b()}>
				<div className={b('column')}>{body}</div>
			</div>
		</>
	);
}
