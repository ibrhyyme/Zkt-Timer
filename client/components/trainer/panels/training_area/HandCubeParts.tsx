/** What lies around the 3D cube of the study screen and the practices: the camera pad and the line that says how to hold the cube. */
import React, {useRef} from 'react';
import {useTranslation} from 'react-i18next';
import block from '../../../../styles/bem';
import type {HoldingAsk} from '../../types';

const b = block('trainer');

export interface CameraPadProps {
	/** Under a second cube. */
	low: boolean;
	/** Dragged: how far from its middle, half its width being 0.5. */
	onTurn: (x: number, y: number) => void;
	/** Let go after a drag. */
	onTurned: () => void;
	/** Its middle was tapped. */
	onHome: () => void;
}

/** A finger that rests moves less than this many px. */
const TAP_PX = 5;

export function CameraPad({low, onTurn, onTurned, onHome}: CameraPadProps) {
	/** Where it was pressed, as long as that can be a tap; `dragged` from then on. */
	const pressRef = useRef<{x: number; y: number} | 'dragged' | null>(null);
	const release = () => {
		if (pressRef.current === 'dragged') onTurned();
		pressRef.current = null;
	};

	return (
		<div
			className={b('smart-camera-pad', {low})}
			onPointerDown={(e) => {
				pressRef.current = {x: e.clientX, y: e.clientY};
				(e.target as HTMLElement).setPointerCapture(e.pointerId);
			}}
			onPointerMove={(e) => {
				const press = pressRef.current;
				if (!press) return;
				if (press !== 'dragged' && Math.hypot(e.clientX - press.x, e.clientY - press.y) < TAP_PX) return;
				pressRef.current = 'dragged';
				const rect = e.currentTarget.getBoundingClientRect();
				onTurn((e.clientX - rect.left) / rect.width - 0.5, (e.clientY - rect.top) / rect.height - 0.5);
			}}
			onPointerUp={(e) => {
				const press = pressRef.current;
				if (press && press !== 'dragged') {
					const rect = e.currentTarget.getBoundingClientRect();
					const off = Math.hypot(press.x - rect.left - rect.width / 2, press.y - rect.top - rect.height / 2);
					if (off < rect.width / 3) onHome();
				}
				release();
			}}
			onPointerCancel={release}
		>
			<div className={b('smart-camera-dot')} />
		</div>
	);
}

/** Always there, seen only when asked: nothing below moves as it comes and goes. */
export function HoldLine({hold, asked}: {hold: HoldingAsk | null; asked: boolean}) {
	const {t} = useTranslation();
	const color = (face: string) => t(`trainer.smart_hold.${face.toLowerCase()}`);
	return (
		<div className={b('smart-hold', {asked})}>
			{hold ? t('trainer.smart_hold.text', {top: color(hold.top), front: color(hold.front)}) : '\u00a0'}
		</div>
	);
}
