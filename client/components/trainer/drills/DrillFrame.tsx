/**
 * DrillFrame: what the smart cube practices share. The study screen's header, strip and three
 * columns; the middle is the running case, the wait for a cube or the summary.
 */
import React from 'react';
import type {CSSProperties, ReactNode} from 'react';
import {useTranslation} from 'react-i18next';
import block from '../../../styles/bem';
import {useWakeLock} from '../../../util/hooks/useWakeLock';
import {DEFAULT_TRAINER_OPTIONS} from '../../../util/trainer/trainer_options_sync';
import TrainerModeHeader from '../common/TrainerModeHeader';
import type {TrainerCrumb} from '../common/TrainerModeHeader';
import CubeConnectButton from '../hub/CubeConnectButton';
import TrainerSettingsButton from '../hub/TrainerSettingsButton';
import CaseCube from '../common/CaseCube';
import {useTrainerContext} from '../TrainerContext';
import type {DrillMode} from '../types';
import {drillTitle} from './drill_modes';
import DrillSettings from './DrillSettings';
import type {DrillSettingsProps} from './DrillSettings';
import '../panels/training_area/Study.scss';
import './Drill.scss';

const b = block('trainer-drill');
const bt = block('trainer');

/** connect: no cube and nothing solved yet. */
export type DrillStage = 'connect' | 'run' | 'done';

interface Props extends DrillSettingsProps {
	mode: DrillMode;
	/** What stands between the menu and this practice; back goes to the last of it. */
	above?: TrainerCrumb[];
	stage: DrillStage;
	/** Solved something already: the settings give way to the times. */
	started: boolean;
	/** Name of the case; the phone has it beside the back arrow. */
	name?: string;
	/** A case to look at until a cube is connected, null while it is read. */
	picture: {category: string; algorithm: string} | null;
	/** Absent while there is nothing to sum up. */
	onFinish?: () => void;
	strip: ReactNode;
	times: ReactNode;
	recent: ReactNode;
	/** The running case, or the summary. */
	children: ReactNode;
}

export default function DrillFrame(props: Props) {
	const {mode, above = [], settings, onChange, stage, started, name, picture, onFinish, strip, times, recent, children} = props;
	const {t} = useTranslation();
	const {state, dispatch} = useTrainerContext();
	const {options, smartConnected} = state;
	const toMenu = () => dispatch({type: 'SET_VIEW', payload: 'landing'});

	useWakeLock(options.wakeLockEnabled && smartConnected && stage === 'run');

	return (
		<div className={`${bt('study')} ${b({f2l: mode === 'endless-f2l'})}`}>
			<TrainerModeHeader
				trail={[{label: t('trainer.title'), onClick: toMenu}, ...above, {label: drillTitle(mode, t)}]}
				onBack={above[above.length - 1]?.onClick ?? toMenu}
				center={
					stage === 'run' ? (
						<div className={b('head')}>
							{name && <span className={b('head-name')}>{name}</span>}
							{onFinish && (
								<button type="button" className={bt('study-btn')} onClick={onFinish}>
									{t('trainer.drill.finish')}
								</button>
							)}
						</div>
					) : null
				}
				actions={
					<>
						{stage === 'connect' ? null : <CubeConnectButton />}
						<TrainerSettingsButton drill={{mode, settings, onChange}} />
					</>
				}
			/>
			<div className={bt('training-area')}>
				{strip}
				<div
					className={bt('study-columns')}
					style={{'--study-cube-scale': options.cubeSize / DEFAULT_TRAINER_OPTIONS.cubeSize} as CSSProperties}
				>
					<div className={bt('training-main')}>
						{stage === 'connect' ? (
							<div className={b('connect')}>
								{picture ? (
									<CaseCube
										category={picture.category}
										algorithm={picture.algorithm}
										topFace={options.topFace}
										frontFace={options.frontFace}
										className={b('connect-cube')}
									/>
								) : (
									<div className={b('connect-cube')} />
								)}
								<h2 className={b('connect-title')}>{t('trainer.drill.connect_title')}</h2>
								<p className={b('connect-text')}>{t('trainer.drill.connect_text')}</p>
								<CubeConnectButton main />
							</div>
						) : (
							children
						)}
					</div>
					<section className={bt('stats', {case: true})}>
						{started ? (
							times
						) : (
							<>
								<h2 className={bt('stats-title')}>{t('trainer.settings')}</h2>
								<DrillSettings mode={mode} settings={settings} onChange={onChange} />
							</>
						)}
					</section>
					<section className={bt('stats', {recent: true})}>{recent}</section>
				</div>
			</div>
		</div>
	);
}
