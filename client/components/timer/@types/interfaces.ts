import { ReactComponentElement, ReactNode } from 'react';
import { TimerModuleDropdownOptions, TimerModuleType } from './enums';
import { ITimerContext } from '../Timer';
import { TimerLayoutPosition } from '../../../db/settings/query';
import { Solve } from '../../../../server/schemas/Solve.schema';
import { LiveAnalysisResult } from '../../../util/solve/live_analysis_core';

interface TimerHeaderOptions {
	hide?: boolean; // Hides the whole header
	hideFocus?: boolean;
	hideInspection?: boolean;
	hideManualEntry?: boolean;
	hideNewSession?: boolean;
	hideCubeType?: boolean;
	hideTimerType?: boolean;
	hideSessionSelector?: boolean;
	customHeadersLeft?: ReactNode;
	customHeadersRight?: ReactNode;
}

export interface FooterModuleData {
	module: ReactNode;
	proOnly?: boolean;
}

export interface TimerCustomModuleOptions {
	customBody?: (context: ITimerContext) => FooterModuleData;
	moduleType?: TimerModuleType;
	dropdownOptions?: TimerModuleDropdownOptions[];
	skipSaveOnChange?: boolean;
	hideAllOptions?: boolean;
	additionalDropdownTypes?: Record<TimerModuleType, FooterModuleData>;
}

export interface TimerProps {
	disabled?: boolean; // Disables the timer from starting
	ignorePbEvents?: boolean;
	subTimerActions?: ReactComponentElement<any> | null;
	hideScramble?: boolean;
	hideTime?: boolean;
	inModal?: boolean;
	cubeType?: string;
	timerLayout?: TimerLayoutPosition;
	forceMobileLayout?: boolean;

	customScrambleFunc?: (context: ITimerContext) => string;
	headerOptions?: TimerHeaderOptions;
	timerCustomFooterModules?: TimerCustomModuleOptions[];

	scramble?: string;
	scrambleLocked?: boolean;
	onSolve?: ((solve: Solve) => void) | undefined;

	matchMode?: boolean;
	/** Text about the app under the timer (home_info/HomeInfo.tsx): the page scrolls while nothing runs. */
	infoBelow?: boolean;
	/** The main timer: a signed-out visitor may see the ad here (guest_ad/). */
	guestAd?: boolean;

	solvesFilter: Partial<Solve>;
	solvesSaveOverride?: Partial<Solve>;

	children?: ReactComponentElement<any> | null;
}

export interface TimerStore {
	timeStartedAt?: Date | null;
	finalTime?: number;
	/** Changes in the same write as finalTime when a delete brought an older time back: the digits roll to it (TimeDisplay). */
	timeRollId?: number;
	solving?: boolean;
	sessionSolveCount?: number;
	spaceTimerStarted?: number;
	timerDisabled?: boolean; // Silently disables the timer, unlike "disabled". Used for something like chat
	inspectionTimer?: number;
	startEnabled?: boolean;
	manualTime?: string;
	notification?: ReactComponentElement<any>;
	editScramble?: boolean;
	manualEntryErr?: string;
	inInspection?: boolean;
	scrambleLocked?: boolean;
	heightSmall?: boolean;
	dnfTime?: boolean;
	addTwoToSolve?: boolean;
	stackMatInit?: boolean;
	canStart?: boolean;
	// Multi-phase: elapsed milliseconds at each mid-solve split press, ascending.
	// Holds count-1 entries by the time the solve ends.
	phaseSplits?: number[];
	smartCubeConnecting?: boolean;
	smartCubeScanning?: boolean;
	smartCubeScanError?: string | null;
	// Devices found during a native scan, for the user-facing picker (strongest signal first).
	smartScanDevices?: { deviceId: string; name: string; rssi: number | null }[];
	smartCubeConnectStep?: 'found' | 'paired' | 'reading_service' | 'done' | null;
	smartCanStart?: boolean;
	// The cube has left the scramble's starting state: turned and not turned back. Locks
	// scramble navigation. Changes only when that flips, so it can ride in the context.
	smartScrambleStarted?: boolean;
	smartTurns?: any; // TODO fix
	smartGyroQuaternion?: { x: number; y: number; z: number; w: number } | null;
	smartGyroVelocity?: { x: number; y: number; z: number } | null;
	scramble?: string;
	scrambleSubset?: string;
	scrambleTopColor?: string | null;
	disabled?: boolean;
	smartPickUpTime?: number;
	lastSmartMoveTime?: number;
	originalScramble?: string;
	smartTurnOffset?: number;
	smartUndoMoves?: string[] | null;
	smartMatchStatus?: ('perfect' | 'half' | 'wrong' | 'pending')[];
	lastSmartSolveStats?: {
		turns: number;
		tps: number;
		/** The solve these stats belong to, so the finished ladder can read its stored breakdown. */
		solveId?: string;
		/** Moves stored: the breakdown worked out at the stop, the rows the save stores. */
		stepRows?: Solve['solve_method_steps'];
		/** What those rows were worked out from, for a view that splits the same moves finer. */
		stepSource?: { id: string; smart_turns: string; scramble: string };
		/** Only when the solve's moves are not stored (free plan): its breakdown, worked out here. */
		correctedAnalysis?: LiveAnalysisResult;
	} | null;
	smartAbortVisible?: boolean;
	smartNeedsCubeReset?: boolean;
	// Cube reports a state that is neither solved nor the current scramble target
	// (typically after reconnecting to a cube that was turned with Bluetooth off).
	smartOutOfSync?: boolean;
	/**
	 * Virtual cube: the scramble has been applied and the cube is waiting for the
	 * first move. While this is true the virtual cube owns the keyboard, so every
	 * other global key handler stands down — see helpers/virtual_cube.ts.
	 */
	virtualArmed?: boolean;
	// Scramble navigation, see helpers/scramble_history.ts. `scrambleBucket` is the
	// cube::subset the current scramble was generated for, so the layout that mounts after
	// a swap can tell its bucket is already served.
	scrambleBucket?: string | null;
	scrambleHistory?: string[];
	scrambleHistoryIndex?: number;
}

/**
 * Everything the smart cube CONNECTION owns, in its own slice.
 *
 * These used to sit in TimerStore. Leaving the timer page dispatches RESET_TIMER_PARAMS,
 * which restored the whole slice to its defaults, so a cube that was still physically
 * connected read back as disconnected the moment the user opened another page, and the
 * page then tore the link down to match. The connection outlives any page, so its state
 * has to live somewhere a page unmount cannot reach.
 *
 * Single writer: client/util/smart_cube/connection_manager.ts. Nothing else dispatches
 * SET_SMART_CUBE_PARAM, so "who changed this" has exactly one answer.
 */
export interface SmartCubeStore {
	smartCubeConnected?: boolean;
	/** True while an unexpected drop is being retried (cube powered off, out of range). */
	smartReconnecting?: boolean;
	/**
	 * BLE device id of the connected cube. The registered cube (My Cubes) is looked up by it
	 * when a solve is stamped (timer/helpers/cube_stamp.ts), so a cube registered after the
	 * connection, or only known offline, still resolves.
	 */
	smartBleDeviceId?: string;
	/** Advertised name of the connected cube, for "already connected as X" messages. */
	smartDeviceName?: string | null;
	smartCubeBatteryLevel?: number | null;
	smartGyroSupported?: boolean;
	/** 54-char facelets the cube last reported. */
	smartCurrentState?: string | null;
	/** Bumped on every accepted facelets update, so listeners can react to a repeat state. */
	smartStateSeq?: number;
	smartPhysicallySolved?: boolean;
	smartSolvedState?: string;
	/**
	 * Puzzle of the connected cube: '333', or '222' for the GAN 251 UI and the MoYu WCU_MY22.
	 * A 2x2's facelets are corners only, seen from DBL (util/smart_cube/cube2x2.ts).
	 */
	smartCubePuzzle?: '333' | '222';
}
