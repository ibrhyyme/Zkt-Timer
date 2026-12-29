/** What lies around the 3D cube of the study screen and the practices: the camera pad and the line that says how to hold the cube. */
import React, {useState} from 'react';
import {useTranslation} from 'react-i18next';
import block from '../../../../styles/bem';
import type {HoldingAsk} from '../../types';

const b = block('trainer');

interface CameraPadProps {
	/** Under a second cube. */
	low: boolean;
	/** How far from its middle it is touched, -0.5 to 0.5. */
	onTurn: (x: number, y: number) => void;
}

export function CameraPad({low, onTurn}: CameraPadProps) {
	const [isDragging, setIsDragging] = useState(false);
	const release = () => setIsDragging(false);

	return (
		<div
			className={b('smart-camera-pad', {low})}
			onPointerDown={(e) => {
				setIsDragging(true);
				(e.target as HTMLElement).setPointerCapture(e.pointerId);
			}}
			onPointerMove={(e) => {
				if (!isDragging) return;
				const rect = e.currentTarget.getBoundingClientRect();
				onTurn((e.clientX - rect.left) / rect.width - 0.5, (e.clientY - rect.top) / rect.height - 0.5);
			}}
			onPointerUp={release}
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
