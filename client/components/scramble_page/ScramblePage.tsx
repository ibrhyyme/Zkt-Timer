import React, {useEffect, useState} from 'react';
import {useTranslation} from 'react-i18next';
import {useHistory, useLocation} from 'react-router-dom';
import './ScramblePage.scss';
import '../common/info_sections/InfoSections.scss';
import block from '../../styles/bem';
import {menuPath} from '../../../shared/seo_language';
import {getSubsetsForCube} from '../../util/cubes/scramble_subsets';
import {timerPath} from '../../util/timer_path';
import Button from '../common/button/Button';
import InfoSections from '../common/info_sections/InfoSections';
import PageTitle from '../common/page_title/PageTitle';
import ScrambleLines from '../common/scramble_lines/ScrambleLines';
import SelectMenu from '../common/select_menu/SelectMenu';
import ScrambleVisual from '../modules/scramble/ScrambleVisual';
import {carryScrambleToTimer} from '../timer/helpers/carried_scramble';
import {getNewScrambleAsync} from '../timer/helpers/scramble';

const b = block('scramble-page');

const CUBE_TYPE = 'wca';
const PUZZLES = getSubsetsForCube(CUBE_TYPE).map(({id, label}) => ({value: id, label}));

/** /scramble: a scramble and its picture for each WCA puzzle, without opening the timer. */
export default function ScramblePage() {
	const {t, i18n} = useTranslation();
	const history = useHistory();
	const {search} = useLocation();

	const [puzzle, setPuzzle] = useState(PUZZLES[0].value);
	const [round, setRound] = useState(0);
	const [drawn, setDrawn] = useState({puzzle: '', scramble: ''});

	useEffect(() => {
		let current = true;
		getNewScrambleAsync(CUBE_TYPE, puzzle)
			.then((scramble) => {
				if (current) setDrawn({puzzle, scramble});
			})
			.catch((e) => {
				console.error('[scramble page] scramble failed:', e);
			});
		return () => {
			current = false;
		};
	}, [puzzle, round]);

	// The last scramble stays up while the next one is made, but never under another puzzle.
	const scramble = drawn.puzzle === puzzle ? drawn.scramble : '';

	function openInTimer() {
		carryScrambleToTimer(CUBE_TYPE, puzzle, scramble);
		history.push(menuPath(timerPath(), search, i18n.language));
	}

	return (
		<div className={b()}>
			<PageTitle desktop pageName={t('scramble_page.heading')} />
			<p className={b('intro')}>{t('scramble_page.intro')}</p>

			<div className={b('tool')}>
				<div className={b('puzzle')}>
					<span className={b('label')}>{t('scramble_page.puzzle_label')}</span>
					<SelectMenu
						value={puzzle}
						onChange={setPuzzle}
						options={PUZZLES}
						ariaLabel={t('scramble_page.puzzle_label')}
					/>
				</div>
				<div className={b('scramble', {[puzzle]: true})} aria-live="polite">
					{scramble ? <ScrambleLines scramble={scramble} /> : t('mobile_scramble.loading_scramble')}
				</div>
				<div className={b('picture')}>
					{scramble && <ScrambleVisual key={puzzle} cubeType={puzzle} scramble={scramble} />}
				</div>
				<div className={b('actions')}>
					<Button primary text={t('timer_modules.new_scramble')} onClick={() => setRound((n) => n + 1)} />
					<Button gray text={t('scramble_page.open_timer')} disabled={!scramble} onClick={openInTimer} />
				</div>
			</div>

			<InfoSections sections={t('scramble_page.sections', {returnObjects: true})} />
		</div>
	);
}
