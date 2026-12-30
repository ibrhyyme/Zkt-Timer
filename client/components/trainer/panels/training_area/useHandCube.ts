/**
 * The 3D cube that stands as the one in the hand does, for the study screen and the practices: the
 * renderer in its place, its size, the back view, the user's colours and the angle it is seen from.
 * What is on the cube and how it stands comes from the screen.
 */
import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import type {MutableRefObject, RefObject} from 'react';
import * as THREE from 'three';
import {isAppVisible, onVisibilityChange} from '../../../../util/app-visibility';
import {useCubePalette} from '../../../../util/cube_colors/useCubePalette';
import {CubeRenderer} from '../../../timer/smart_cube/cube_view/render/cube_renderer';
import type {BackView} from '../../../timer/smart_cube/cube_view/render/stage';
import {keepViewAngle, readViewAngle, TRAINER_VIEW} from '../../../../util/trainer/view_angle';
import type {ViewAngle} from '../../../../util/trainer/view_angle';
import type {CameraPadProps} from './HandCubeParts';

const DEG = Math.PI / 180;

const viewFrom = ({tilt, turn}: ViewAngle) => new THREE.Quaternion().setFromEuler(new THREE.Euler(tilt * DEG, -turn * DEG, 0));

export interface HandCube {
	containerRef: RefObject<HTMLDivElement | null>;
	/** Null before it is built, and without WebGL. */
	cubeRef: MutableRefObject<CubeRenderer | null>;
	/** How the cube stands (as drawn before any reading), without the angle it is seen from. */
	stanceRef: MutableRefObject<THREE.Quaternion>;
	/** The renderer eases towards it, a quarter of the way per frame. */
	stand: (stance: THREE.Quaternion) => void;
	/** `beside`: a second cube, larger than the setting's, for what is solved in the back. */
	showBack: (back: BackView) => void;
	secondCube: boolean;
	/** For the camera pad. The angle it gives is kept, for every smart cube page of the trainer. */
	pad: Omit<CameraPadProps, 'low'>;
}

/** `draw` puts the case on a cube that was just built. None is built while it is not `wanted`. */
export function useHandCube(draw: (cube: CubeRenderer) => void, wanted = true): HandCube {
	const containerRef = useRef<HTMLDivElement>(null);
	const cubeRef = useRef<CubeRenderer | null>(null);
	const stanceRef = useRef(new THREE.Quaternion());
	const [first] = useState(readViewAngle);
	const angleRef = useRef(first);
	const backRef = useRef<BackView>('none');
	const [secondCube, setSecondCube] = useState(false);
	const drawRef = useRef(draw);
	drawRef.current = draw;

	// The user's sticker colours, as on the timer's live cube.
	const cubeColors = useCubePalette();
	const faceColorsRef = useRef(cubeColors.nxn);
	faceColorsRef.current = cubeColors.nxn;
	const paletteKey = cubeColors.nxn.join(',');

	const seen = () => viewFrom(angleRef.current).multiply(stanceRef.current);

	const stand = useCallback((stance: THREE.Quaternion) => {
		stanceRef.current.copy(stance);
		cubeRef.current?.setOrientation(seen());
	}, []);

	const pad = useMemo(() => {
		const see = (angle: ViewAngle) => {
			angleRef.current = angle;
			cubeRef.current?.setOrientation(seen());
		};
		return {
			// The pad's middle is the trainer's own angle.
			onTurn: (x: number, y: number) => see({tilt: TRAINER_VIEW.tilt - y * 90, turn: TRAINER_VIEW.turn - x * 120}),
			onTurned: () => keepViewAngle(angleRef.current),
			onHome: () => {
				see(TRAINER_VIEW);
				keepViewAngle(null);
			},
		};
	}, []);

	/** Its place is sized by the stylesheet, from the cube size option and the room on the screen. */
	const fit = useCallback(() => {
		const canvas = cubeRef.current?.canvas;
		if (canvas) cubeRef.current?.resize(Math.max(1, Math.min(canvas.clientWidth, canvas.clientHeight)));
	}, []);

	/**
	 * For a second cube beside the first the canvas reaches over the edges of its place, up to the
	 * width of the study screen's middle (100cqw, Study.scss), so nothing around it moves and nothing
	 * is cut off. That size, a little lower, keeps the second cube off the buttons above and the first
	 * off the line below.
	 */
	const showBack = useCallback((back: BackView) => {
		backRef.current = back;
		const cube = cubeRef.current;
		if (!cube) return;
		const beside = back === 'beside';
		cube.setBackView(back);
		setSecondCube(back !== 'none');
		const {style} = cube.canvas;
		const side = beside ? 'min(143%, 100cqw)' : '100%';
		if (style.width === side) return;
		style.width = style.height = side;
		style.margin = beside ? `calc((100% - ${side}) / 2 + 2%) calc((100% - ${side}) / 2) 0` : '';
		fit();
	}, [fit]);

	// Built when it is wanted, on the client. It draws only when something changes (a turn, the gyro, the
	// case), so a cube lying still costs nothing; the gyro eases in the renderer, a quarter of
	// the way per frame, as the old loop did.
	useEffect(() => {
		const container = containerRef.current;
		if (!wanted || !container) return undefined;
		let cube: CubeRenderer;
		try {
			cube = new CubeRenderer({
				size: 3,
				faceColors: faceColorsRef.current,
				tableTilt: TRAINER_VIEW.tilt * DEG,
				orientation: seen(),
			});
		} catch (error) {
			// No WebGL (blocked, lost, very old device): matching and the timer still work.
			console.error('[TrainerSmartCube] 3D view unavailable:', error);
			return undefined;
		}
		cubeRef.current = cube;
		drawRef.current(cube);
		cube.setOrientation(seen(), true);
		container.appendChild(cube.canvas);
		showBack(backRef.current);
		fit();
		const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(fit) : null;
		if (observer) observer.observe(container);
		else window.addEventListener('resize', fit);

		cube.setActive(isAppVisible());
		const unsubVisibility = onVisibilityChange((visible: boolean) => cube.setActive(visible));

		return () => {
			if (observer) observer.disconnect();
			else window.removeEventListener('resize', fit);
			unsubVisibility();
			cube.dispose();
			if (cubeRef.current === cube) cubeRef.current = null;
		};
	}, [wanted, showBack, fit]);

	useEffect(() => {
		cubeRef.current?.setFaceColors(faceColorsRef.current);
	}, [paletteKey]);

	return {containerRef, cubeRef, stanceRef, stand, showBack, secondCube, pad};
}
