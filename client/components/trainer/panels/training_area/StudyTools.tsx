/**
 * The study screen's buttons: the smart cube's own (again, gyro, camera, solved) and hiding the moves. The
 * place under the time stays quiet: beside the case (from $bp-lg) they stand by name under the last
 * solves, StudyTools; in one column StudyIcons shows three bare icons, and what an icon alone does
 * not tell is behind "...", by name.
 */
import React from 'react';
import {useTranslation} from 'react-i18next';
import {ArrowCounterClockwise, CheckSquare, Compass, Crosshair, DotsThree, Eye, EyeSlash} from 'phosphor-react';
import block from '../../../../styles/bem';
import {anchorOf, useActionMenu} from '../../../common/action_menu/ActionMenu';
import type {ActionMenuItem} from '../../../common/action_menu/ActionMenu';
import {shownCubeView} from '../../../../util/trainer/cube_view';
import {followsSmartCube} from '../../../../util/trainer/study_mode';
import {useTrainerContext} from '../../TrainerContext';

const b = block('trainer');

export interface StudyTool extends ActionMenuItem {
	/** Switched on: the moves are hidden, the camera pad is open. */
	on?: boolean;
}

export function useMaskTool(): StudyTool {
	const {t} = useTranslation();
	const {state, dispatch} = useTrainerContext();
	const masked = state.isMoveMasked;

	return {
		id: 'mask',
		label: masked ? t('trainer.show_moves') : t('trainer.hide_moves'),
		icon: masked ? <EyeSlash size={20} /> : <Eye size={20} />,
		on: masked,
		disabled: state.timerState === 'RUNNING',
		onSelect: () => dispatch({type: 'SET_MOVE_MASKED', payload: !masked}),
	};
}

type CubeTools = Record<'retry' | 'gyro' | 'camera' | 'solved', StudyTool>;

/** The camera pad turns the 3D cube: no button for it without one. */
const useCamera = () => shownCubeView(useTrainerContext().state, 'study') === '3d';

function useStudyTools(): {mask: StudyTool; cube: CubeTools | null} {
	const {t} = useTranslation();
	const {state, dispatch} = useTrainerContext();
	const mask = useMaskTool();

	return {
		mask,
		cube: followsSmartCube(state)
			? {
					retry: {
						id: 'retry',
						label: t('trainer.smart_retry'),
						icon: <ArrowCounterClockwise size={20} />,
						onSelect: () => window.dispatchEvent(new CustomEvent('trainer:smart-reset')),
					},
					gyro: {
						id: 'gyro',
						label: t('trainer.smart_reset_gyro'),
						icon: <Compass size={20} />,
						onSelect: () => window.dispatchEvent(new CustomEvent('trainer:smart-gyro-reset')),
					},
					camera: {
						id: 'camera',
						label: t('trainer.smart_camera_angle'),
						icon: <Crosshair size={20} />,
						on: state.showCameraPad,
						onSelect: () => dispatch({type: 'SET_CAMERA_PAD', payload: !state.showCameraPad}),
					},
					// A cube that reports a wrong state is scrambled to wrong cases until it is told.
					solved: {
						id: 'solved',
						label: t('smart_cube.mark_as_solved'),
						icon: <CheckSquare size={20} />,
						disabled: state.timerState === 'RUNNING',
						onSelect: () => window.dispatchEvent(new CustomEvent('trainer:smart-mark-solved')),
					},
			  }
			: null,
	};
}

/** Icon and name, one under the other. */
export function ToolList({tools}: {tools: StudyTool[]}) {
	return (
		<div className={b('study-tools')}>
			{tools.map((tool) => (
				<button
					key={tool.id}
					type="button"
					className={b('study-tool', {on: tool.on})}
					onClick={tool.onSelect}
					disabled={tool.disabled}
				>
					<span aria-hidden="true">{tool.icon}</span>
					{tool.label}
				</button>
			))}
		</div>
	);
}

interface ToolIconsProps {
	tools: StudyTool[];
	/** The ones behind "...". */
	hidden?: StudyTool[];
	running: boolean;
}

/** Bare icons under the time. */
export function ToolIcons({tools, hidden, running}: ToolIconsProps) {
	const {t} = useTranslation();
	const menu = useActionMenu();
	const more = t('trainer.sets.more_actions');

	return (
		<div className={b('study-icons', {running})}>
			{tools.map((tool) => (
				<button
					key={tool.id}
					type="button"
					className={b('study-icon', {on: tool.on})}
					onClick={tool.onSelect}
					disabled={tool.disabled}
					aria-label={tool.label}
					title={tool.label}
				>
					{tool.icon}
				</button>
			))}
			{hidden && (
				<button
					type="button"
					className={b('study-icon')}
					onClick={(e) => menu.open({...anchorOf(e.currentTarget), title: more, items: hidden})}
					aria-haspopup="menu"
					aria-label={more}
					title={more}
				>
					<DotsThree size={24} weight="bold" />
				</button>
			)}
			{menu.element}
		</div>
	);
}

export function StudyTools() {
	const {mask, cube} = useStudyTools();
	const camera = useCamera();
	return (
		<ToolList
			tools={cube ? [cube.retry, cube.gyro, ...(camera ? [cube.camera] : []), cube.solved, mask] : [mask]}
		/>
	);
}

export function StudyIcons() {
	const {state} = useTrainerContext();
	const {mask, cube} = useStudyTools();
	const camera = useCamera();
	return (
		<ToolIcons
			tools={cube ? [cube.retry, mask] : [mask]}
			hidden={cube ? [cube.gyro, ...(camera ? [cube.camera] : []), cube.solved] : undefined}
			running={state.timerState === 'RUNNING'}
		/>
	);
}
