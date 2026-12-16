import React, { useContext } from 'react';
import { useTranslation } from 'react-i18next';
import { TimerContext } from '../Timer';
import { useLiveAnalysis } from '../../../util/hooks/useLiveAnalysis';
import './LiveAnalysisOverlay.scss';
import block from '../../../styles/bem';
import { useSettings } from '../../../util/hooks/useSettings';
import { useTimerStore } from '../../../util/hooks/useTimerStore';
import { is3x3CubeType } from '../helpers/util';
import { getTimeString } from '../../../util/time';
import { effectiveAnalysisMode, liveResultFromStepRows, resolveAnalysisMethod } from '../../../util/solve/live_analysis_core';
import { useSolveDb } from '../../../util/hooks/useSolveDb';
import { getSolveDb } from '../../../db/solves/init';
import { stepRowsForStoredSolve } from '../../../../shared/util/solve/solve_steps';

const b = block('live-analysis');

const F2L_PAIRS = ['f2l_1', 'f2l_2', 'f2l_3', 'f2l_4'];

// Roux and ZZ rows carry the engine's step id as their label; the per-phase breakdown
// needs a name a reader recognises.
const STEP_SHORT_NAMES: Record<string, string> = {
    fb: 'FB',
    sb: 'SB',
    cmll: 'CMLL',
    lse: 'LSE',
    eoline: 'EOLine',
    block_1: 'Block 1',
    block_2: 'Block 2',
    ll: 'LL',
};

// Row id -> the engine steps it covers. A combined row (F2L in the four-step ladder, CF and
// OP in the two-step one) covers several: it used to borrow a single step's flags, so one
// skipped fourth pair marked the whole F2L row as a skip and dropped its time from the sum.
function phaseIdToStepKeys(id: string): string[] {
    switch (id) {
        case 'Cross': return ['cross'];
        case 'F2L': return F2L_PAIRS;
        case 'F2L_1': return ['f2l_1'];
        case 'F2L_2': return ['f2l_2'];
        case 'F2L_3': return ['f2l_3'];
        case 'F2L_4': return ['f2l_4'];
        case 'OLL':
        case 'OLL_CO':
            return ['oll'];
        case 'OLL_EO': return ['eo'];
        case 'PLL':
        case 'PLL_EP':
            return ['pll'];
        case 'PLL_CP': return ['cp'];
        case 'CF': return ['cross', ...F2L_PAIRS];
        case 'OP': return ['oll', 'pll'];
        // Roux and ZZ step ids are used verbatim as row ids.
        case 'fb':
        case 'sb':
        case 'cmll':
        case 'lse':
        case 'eoline':
        case 'block_1':
        case 'block_2':
        case 'll':
            return [id];
        default: return [];
    }
}

export default function LiveAnalysisOverlay({
    startState,
    mobile,
    compact,
    turnsFrom,
}: {
    startState?: string;
    /** Phone layout: portaled under the cube, narrow. */
    mobile?: boolean;
    /** Inside the live analysis module, where the card decides the width. */
    compact?: boolean;
    /**
     * Keyboard-started solve (use_space_with_smart_cube): the stream still holds the
     * scramble turns, so only turns from this moment on are the solve. `startState` is
     * the cube's state at that same moment.
     */
    turnsFrom?: number | null;
}) {
    const { t: tr } = useTranslation();
    const { timeStartedAt, lastSmartSolveStats } = useContext(TimerContext);
    // Per-move, so not in TimerContext (see FAST_TIMER_FIELDS).
    const smartTurns = useTimerStore('smartTurns');
    // On mobile, cffffoopp wraps to 11 lines, so it is drawn as cffffop. SmartCube runs the
    // post-solve analysis through the same helper so the two cannot disagree.
    const analysisMode = effectiveAnalysisMode(useSettings('smart_cube_analysis_mode'), !!mobile);
    // Method comes from main settings (an identity written onto each solve);
    // analysisMode only controls how finely the ladder is drawn.
    const solveMethod = useSettings('smart_cube_method');
    const analysisMethod = resolveAnalysisMethod(solveMethod, analysisMode);
    const showRecognition = !!useSettings('smart_cube_show_recognition');
    const cubeType = useSettings('cube_type');
    const scrambleSubset = useSettings('scramble_subset');

    // Works for all 3x3 variants (333, 333cfop, 333roux, 333mehta, and wca+333).
    // Also active for subsets (OLL, PLL, ZBLL) — user preference: analysis on all 3x3 solves.
    const is3x3 = is3x3CubeType(cubeType, scrambleSubset);
    // Rendering bails out below when the mode is 'none', so running the analysis in
    // that case is pure waste: it re-analyses the whole solve on every move and then
    // throws the result away. Users who switch the panel off do it for performance,
    // so the setting has to actually stop the work.
    // Only while a solve is timed: that is the only moment the live result is drawn.
    // Running it on scramble moves too re-analysed every turn for nothing.
    const shouldRun = analysisMode !== 'none' && !!timeStartedAt && is3x3;

    // A ref, not state: it is only read once the timer stops, and that renders anyway. As state
    // it was written after every turn, and when a slow phone worked through a backlog of cube
    // packets React counted 50 such writes in a row as an endless loop and threw (#185) inside
    // the cube's packet handler, cutting that packet short.
    const cachedAnalysisRef = React.useRef<any>(null);

    // STICKY HISTORY: Keep completed phases visible even if user breaks them temporarily.
    // Moved to top-level to avoid "Rendered more hooks" error.
    const phaseHistory = React.useRef<Record<string, any>>({});
    // Reset during render, not in an effect: an effect runs after paint, so the first
    // frame of a new solve used to flash the previous solve's rows.
    const historyStartRef = React.useRef(timeStartedAt);
    if (timeStartedAt && timeStartedAt !== historyStartRef.current) {
        phaseHistory.current = {};
    }
    historyStartRef.current = timeStartedAt;

    // Map smartTurns to include time property (from completedAt)
    const processedTurns = React.useMemo(() => (smartTurns || [])
        .filter(t => turnsFrom == null || (t.completedAt ? new Date(t.completedAt).getTime() : 0) >= turnsFrom)
        .map(t => ({
            ...t,
            time: t.completedAt ? new Date(t.completedAt).getTime() : 0
        })), [smartTurns, turnsFrom]);

    const analysis = useLiveAnalysis(shouldRun ? processedTurns : [], startState, analysisMethod);

    // The finished solve as stored: its breakdown is the one the solve card and the phase
    // analysis module read, so the ladder draws that one too. Re-read on every solve db
    // change, which is how the server's answer (it replaces the device's rows) arrives.
    useSolveDb();
    const finishedSolveId = !timeStartedAt ? lastSmartSolveStats?.solveId : undefined;
    const storedSolve = finishedSolveId ? getSolveDb()?.findOne({ id: finishedSolveId }) : null;
    // Until the save has made the row (a few frames), the rows worked out at the stop: the
    // same rows the save stores.
    const storedRows = storedSolve ? storedSolve.solve_method_steps : lastSmartSolveStats?.stepRows;
    const finishedSource = storedSolve || (finishedSolveId ? lastSmartSolveStats?.stepSource : null);
    const storedAnalysis = React.useMemo(() => {
        if (!finishedSource || !Array.isArray(storedRows) || !storedRows.length) return null;
        // The two-look ladder splits OLL and PLL into EO/CO and CP/EP. Stored CFOP rows
        // have one row each, so that view breaks the same stored moves down with the
        // two-look steps. A display choice, never written anywhere.
        if (analysisMode === 'cffffoopp' && storedRows.every((r) => !r.method_name || r.method_name === 'cfop')) {
            try {
                const detail = liveResultFromStepRows(stepRowsForStoredSolve(finishedSource as any, 'cfop2'));
                if (detail) return detail;
            } catch {
                // Falls through to the stored one-look rows.
            }
        }
        return liveResultFromStepRows(storedRows);
        // Keyed by the moves, not the object: the save swaps the source for the stored row
        // without changing what it holds.
    }, [finishedSource?.smart_turns, finishedSource?.scramble, storedRows, analysisMode]);

    // ── DEBUG: Activated with window.__SMART_DEBUG__ = true ──
    // Dumps every analysis change during solve + correctedAnalysis when solve finishes
    const lastDebugLogRef = React.useRef<string>('');
    React.useEffect(() => {
        if (typeof window === 'undefined' || !(window as any).__SMART_DEBUG__) return;
        const target = timeStartedAt && shouldRun
            ? analysis
            : (storedAnalysis || lastSmartSolveStats?.correctedAnalysis || null);
        if (!target) return;
        const stepsActive = target.steps
            ? Object.keys(target.steps).filter(k => target.steps[k]).reduce((acc: any, k) => {
                const s = target.steps[k];
                acc[k] = { idx: s.index, side: s.side, case: s.case };
                return acc;
            }, {})
            : {};
        const snapshot = {
            src: timeStartedAt && shouldRun ? 'live' : storedAnalysis ? 'stored' : 'corrected',
            phase: target.currentPhase,
            crossSolved: target.crossSolved,
            f2lCount: target.f2lCount,
            oll: target.ollIdentified,
            pll: target.pllIdentified,
            isSolved: target.isSolved,
            steps: stepsActive,
            times: target.times,
            shouldRun,
            is3x3,
            cubeType,
            scrambleSubset,
            turns: smartTurns?.length || 0,
            startState: startState ? startState.slice(0, 20) + '...' : 'NONE'
        };
        // Log only if JSON changes (noise prevention)
        const json = JSON.stringify(snapshot);
        if (json === lastDebugLogRef.current) return;
        lastDebugLogRef.current = json;
        console.log('%c[ANALYSIS]', 'color:#E91E63;font-weight:bold', snapshot);
    }, [analysis, storedAnalysis, lastSmartSolveStats, shouldRun, is3x3, timeStartedAt]);

    // Clear cache on new start (history is reset during render above)
    React.useEffect(() => {
        if (timeStartedAt) {
            cachedAnalysisRef.current = null;
        }
    }, [timeStartedAt]);



    // Persist logic
    React.useEffect(() => {
        // CRITICAL: Only update while timer is RUNNING (timeStartedAt).
        // If we update during scrambling (timeStartedAt is null), we overwrite the previous result with empty scramble data.
        if (shouldRun && timeStartedAt && analysis.steps) {
            cachedAnalysisRef.current = analysis;
        }
    }, [analysis, timeStartedAt, shouldRun]);

    // Display Logic:
    // If Timer is RUNNING, show live 'analysis'.
    // Otherwise (Scramble/Inspection/Finished), the finished solve:
    // storedAnalysis = the stored breakdown (moves stored, Pro), the one every other place shows
    // correctedAnalysis = worked out here when the moves are not stored (linear-fit timestamps)
    // cachedAnalysis = the last live result, from raw BLE timestamps, until one of those lands
    const displayAnalysis = timeStartedAt && shouldRun
        ? analysis
        : (storedAnalysis || lastSmartSolveStats?.correctedAnalysis || cachedAnalysisRef.current);

    if (!displayAnalysis || analysisMode === 'none' || !is3x3) return null;

    // Calculate splits
    const t = displayAnalysis.times || {};
    const f2lPairs = t.f2l_pairs || [];

    // In partial-solve subsets (333cfop>oll, >pll etc.), earlier phases aren't performed,
    // so t.cross/f2l may be undefined. If using old logic (t.X && t.prev),
    // splits become null and the row doesn't render. Instead: if this phase has an absolute time,
    // take the difference from the nearest preceding existing absolute time (or 0 = start of solve).
    const splitFrom = (current: number | undefined, ...prevCandidates: (number | undefined)[]): number | undefined => {
        if (current == null) return undefined;
        for (const p of prevCandidates) {
            if (p != null) return Math.max(0, current - p);
        }
        return Math.max(0, current); // no prior time, so difference from start of solve
    };

    // Logic for different modes
    let phases: any[] = [];
    const currentPhase = displayAnalysis.currentPhase;
    // A finished result is drawn with the method it was computed with: switching the
    // method setting after a solve used to draw that solve through the wrong ladder.
    const renderMethod = displayAnalysis.method || analysisMethod;

    if (renderMethod === 'roux' || renderMethod === 'zz') {
        // Roux and ZZ render straight from the method definition: one row per step,
        // in order, each showing its own duration. No hand-written ladder needed —
        // the engine already reports these steps under their own ids.
        const order = displayAnalysis.stepOrder || [];
        const splits = displayAnalysis.stepSplits || {};
        const absolute = displayAnalysis.stepTimes || {};
        const cases = displayAnalysis.stepCases || {};
        phases = order.map((id: string) => ({
            id,
            label: id,
            done: absolute[id] != null,
            active: displayAnalysis.currentStep === id,
            info: cases[id],
            time: splits[id],
        }));

    } else if (analysisMode === 'cf_plus_op') {
        // CF + OP (2 Steps)
        // CF = Cross + F2L
        const cfTime = t.f2l;
        const cfDone = ['OLL', 'PLL', 'Solved'].includes(currentPhase);
        const cfActive = ['Cross', 'F2L'].some(p => currentPhase.startsWith(p));

        // OP = OLL + PLL (LL) — for partial LL subset, if t.f2l is absent, count from start
        const opTime = splitFrom(t.pll, t.f2l, t.cross);
        const opDone = currentPhase === 'Solved';
        const opActive = ['OLL', 'PLL'].includes(currentPhase);

        phases = [
            { id: 'CF', label: 'F2L (CF)', done: cfDone, active: cfActive, time: cfTime },
            { id: 'OP', label: 'Last Layer', done: opDone, active: opActive, time: opTime },
        ];

    } else if (analysisMode === 'cfop') {
        // Standard CFOP
        const splits = {
            cross: t.cross,
            f2l: splitFrom(t.f2l, t.cross),
            oll: splitFrom(t.oll, t.f2l, t.cross),
            pll: splitFrom(t.pll, t.oll, t.f2l, t.cross),
        };
        phases = [
            { id: 'Cross', label: 'Cross', done: displayAnalysis.crossSolved, active: currentPhase === 'Cross' || (!displayAnalysis.crossSolved && currentPhase === 'Scramble/Inspection'), time: splits.cross },
            { id: 'F2L', label: 'F2L', done: ['OLL', 'PLL', 'Solved'].includes(currentPhase), active: currentPhase.startsWith('F2L'), time: splits.f2l },
            { id: 'OLL', label: 'OLL', done: ['PLL', 'Solved'].includes(currentPhase), active: currentPhase === 'OLL', info: displayAnalysis.ollIdentified, time: splits.oll },
            { id: 'PLL', label: 'PLL', done: currentPhase === 'Solved', active: currentPhase === 'PLL', info: displayAnalysis.pllIdentified, time: splits.pll },
        ];

    } else if (analysisMode === 'cffffop') {
        // Granular F2L (Standard CFFFFOP)
        const splits = {
            cross: t.cross,
            f2l_1: splitFrom(f2lPairs[0], t.cross),
            f2l_2: splitFrom(f2lPairs[1], f2lPairs[0], t.cross),
            f2l_3: splitFrom(f2lPairs[2], f2lPairs[1], f2lPairs[0], t.cross),
            f2l_4: splitFrom(f2lPairs[3] || t.f2l, f2lPairs[2], f2lPairs[1], f2lPairs[0], t.cross),
            oll: splitFrom(t.oll, t.f2l, f2lPairs[3], f2lPairs[2], f2lPairs[1], f2lPairs[0], t.cross),
            pll: splitFrom(t.pll, t.oll, t.f2l, f2lPairs[3], f2lPairs[2], f2lPairs[1], f2lPairs[0], t.cross),
        };

        const isF2LActive = (pairIndex: number) => {
            if (!currentPhase.startsWith('F2L')) return false;
            // Map F2L phases to index
            if (currentPhase === 'F2L') return pairIndex === 0;
            if (currentPhase === 'F2L (1)') return pairIndex === 0;
            if (currentPhase === 'F2L (2)') return pairIndex === 1;
            if (currentPhase === 'F2L (3)') return pairIndex === 2;
            if (currentPhase === 'F2L (4)') return pairIndex === 3;
            return false;
        };

        phases = [
            { id: 'Cross', label: 'Cross', done: displayAnalysis.crossSolved, active: currentPhase === 'Cross' || (!displayAnalysis.crossSolved && currentPhase === 'Scramble/Inspection'), time: splits.cross },

            { id: 'F2L_1', label: '1. Pair', done: !!f2lPairs[0] || ['OLL', 'PLL', 'Solved'].includes(currentPhase), active: isF2LActive(0), time: splits.f2l_1 },
            { id: 'F2L_2', label: '2. Pair', done: !!f2lPairs[1] || ['OLL', 'PLL', 'Solved'].includes(currentPhase), active: isF2LActive(1), time: splits.f2l_2 },
            { id: 'F2L_3', label: '3. Pair', done: !!f2lPairs[2] || ['OLL', 'PLL', 'Solved'].includes(currentPhase), active: isF2LActive(2), time: splits.f2l_3 },
            { id: 'F2L_4', label: '4. Pair', done: !!f2lPairs[3] || ['OLL', 'PLL', 'Solved'].includes(currentPhase), active: isF2LActive(3), time: splits.f2l_4 },

            { id: 'OLL', label: 'OLL', done: ['PLL', 'Solved'].includes(currentPhase), active: currentPhase === 'OLL', info: displayAnalysis.ollIdentified, time: splits.oll },
            { id: 'PLL', label: 'PLL', done: currentPhase === 'Solved', active: currentPhase === 'PLL', info: displayAnalysis.pllIdentified, time: splits.pll },
        ];
    } else if (analysisMode === 'cffffoopp') {
        // Full Detail (2-Look OLL/PLL)
        // Need EO/CP times
        const eoAbs = t.oll_eo; // Absolute time when EO finished
        const ollAbs = t.oll;
        const cpAbs = t.pll_cp;
        const pllAbs = t.pll;
        const f2lAbs = t.f2l;

        // Split calc — for partial subsets where F2L/Cross may not exist, count from start
        const eoSplit = splitFrom(eoAbs, f2lAbs, f2lPairs[3], f2lPairs[2], f2lPairs[1], f2lPairs[0], t.cross);
        const coSplit = splitFrom(ollAbs, eoAbs, f2lAbs, f2lPairs[3], f2lPairs[2], f2lPairs[1], f2lPairs[0], t.cross);
        const cpSplit = splitFrom(cpAbs, ollAbs, eoAbs, f2lAbs, t.cross);
        const epSplit = splitFrom(pllAbs, cpAbs, ollAbs, eoAbs, f2lAbs, t.cross);

        // F2L Logic identical to CFFFFOP
        const splits = {
            cross: t.cross,
            f2l_1: splitFrom(f2lPairs[0], t.cross),
            f2l_2: splitFrom(f2lPairs[1], f2lPairs[0], t.cross),
            f2l_3: splitFrom(f2lPairs[2], f2lPairs[1], f2lPairs[0], t.cross),
            f2l_4: splitFrom(f2lPairs[3] || t.f2l, f2lPairs[2], f2lPairs[1], f2lPairs[0], t.cross),
        };
        const isF2LActive = (pairIndex: number) => {
            if (!currentPhase.startsWith('F2L')) return false;
            // Map F2L phases to index
            if (currentPhase === 'F2L') return pairIndex === 0;
            if (currentPhase === 'F2L (1)') return pairIndex === 0;
            if (currentPhase === 'F2L (2)') return pairIndex === 1;
            if (currentPhase === 'F2L (3)') return pairIndex === 2;
            if (currentPhase === 'F2L (4)') return pairIndex === 3;
            return false;
        };

        const eoDone = !!eoAbs || ['PLL', 'Solved'].includes(currentPhase);
        const coDone = !!ollAbs || ['PLL', 'Solved'].includes(currentPhase);
        const cpDone = !!cpAbs || currentPhase === 'Solved';
        const epDone = !!pllAbs || currentPhase === 'Solved';

        phases = [
            { id: 'Cross', label: 'Cross', done: displayAnalysis.crossSolved, active: currentPhase === 'Cross' || (!displayAnalysis.crossSolved && currentPhase === 'Scramble/Inspection'), time: splits.cross },

            { id: 'F2L_1', label: '1. Pair', done: !!f2lPairs[0] || ['OLL', 'PLL', 'Solved'].includes(currentPhase), active: isF2LActive(0), time: splits.f2l_1 },
            { id: 'F2L_2', label: '2. Pair', done: !!f2lPairs[1] || ['OLL', 'PLL', 'Solved'].includes(currentPhase), active: isF2LActive(1), time: splits.f2l_2 },
            { id: 'F2L_3', label: '3. Pair', done: !!f2lPairs[2] || ['OLL', 'PLL', 'Solved'].includes(currentPhase), active: isF2LActive(2), time: splits.f2l_3 },
            { id: 'F2L_4', label: '4. Pair', done: !!f2lPairs[3] || ['OLL', 'PLL', 'Solved'].includes(currentPhase), active: isF2LActive(3), time: splits.f2l_4 },

            { id: 'OLL_EO', label: 'OLL (EO)', done: eoDone, active: currentPhase === 'OLL' && !eoDone, time: eoSplit },
            { id: 'OLL_CO', label: 'OLL (CO)', done: coDone, active: currentPhase === 'OLL' && eoDone, info: displayAnalysis.ollIdentified, time: coSplit },

            { id: 'PLL_CP', label: 'PLL (CP)', done: cpDone, active: currentPhase === 'PLL' && !cpDone, time: cpSplit },
            { id: 'PLL_EP', label: 'PLL (EP)', done: epDone, active: currentPhase === 'PLL' && cpDone, info: displayAnalysis.pllIdentified, time: epSplit },
        ];
    }

    // Inject fields from engine: skipped + recognition/execution split into each phase.
    // Wrapper steps[stepKey] = { skipped, recognitionMs, executionMs, ... }
    // A row that covers several steps is a skip only when every step it covers that was
    // reached is one, and its split is the sum of theirs.
    phases.forEach((p) => {
        const steps = phaseIdToStepKeys(p.id)
            .map((key) => displayAnalysis.steps?.[key])
            .filter(Boolean);
        p.skipped = steps.length > 0 && steps.every((step: any) => step.skipped);
        const timed = steps.filter((step: any) => !step.skipped);
        const sum = (field: 'recognitionMs' | 'executionMs') =>
            timed.length && timed.every((step: any) => step[field] != null)
                ? timed.reduce((acc: number, step: any) => acc + step[field], 0) / 1000
                : undefined;
        p.recognitionTime = sum('recognitionMs');
        p.executionTime = sum('executionMs');
        // HTM moves in the row. Skipped steps count 0, so the whole reached set is summed;
        // the engine's counts are boundary-aware, so the rows add up to the solve's total.
        p.moves = steps.length && steps.every((step: any) => step.moveCount)
            ? steps.reduce((acc: number, step: any) => acc + step.moveCount.htm, 0)
            : undefined;
        // The label is overwritten with '=' / '+' further down; the breakdown keeps the name.
        p.name = STEP_SHORT_NAMES[p.id] || p.label;
    });

    // Update history with currently DONE phases (Using ref from top scope)
    phases.forEach(p => {
        if (p.done && p.time) {
            phaseHistory.current[p.id] = { ...p };
        }
    });

    // Merge history: If live phase is NOT done, but we have it in history, use history.
    const mergedPhases = phases.map(p => {
        if (p.done) return p; // Live data is best
        if (phaseHistory.current[p.id]) {
            return {
                ...phaseHistory.current[p.id],
                active: false // It was done, so it's not active anymore (fallback)
            };
        }
        return p;
    });

    // Visibility Guard: ONLY show if timer is running OR solved.
    // Also explicitly block Scramble/Inspection phase to catch edge cases.
    if (
        (!timeStartedAt && !displayAnalysis.isSolved) ||
        currentPhase === 'Scramble/Inspection'
    ) return null;

    // Render phases that are done. Skipped phases come with time=0; we want to show them
    // (for the badge) — but they don't affect the cumulative. A real step can also take
    // 0.00 (two phases completed by moves stamped together), so it is not filtered out.
    const renderableRows = mergedPhases.filter(p =>
        p.done && (p.skipped || (p.time != null && p.time >= 0))
    );
    // Numeric labels after filtering: labelling first let the first VISIBLE row start
    // with '+' whenever an earlier row (Cross in a subset) was filtered out.
    renderableRows.forEach((p, i) => {
        p.label = i === 0 ? '=' : '+';
    });
    let cumulative = 0;

    // Module only (desktop): each phase's own moves and TPS, under the solve's totals.
    // The full-screen display and the phone have no room for a second column.
    const breakdownRows = compact
        ? renderableRows.filter(p => !p.skipped && p.moves > 0)
        : [];

    const ladder = (
        <div className={b()}>
            <div className={b('table')} style={mobile ? {
                display: 'grid',
                gridTemplateColumns: 'max-content max-content',
                columnGap: '8px',
                rowGap: '0px',
                width: '100%',
                justifyContent: 'start',
                paddingLeft: '2px',
                justifyItems: 'start'
            } : {}}>
                {renderableRows.map((p, idx) => {
                    // A skipped row still adds its time: a stored step of one or two moves
                    // (an AUF after a PLL skip) is marked skipped but took real time, and
                    // leaving it out stopped the running total short of the solve.
                    cumulative += p.time || 0;
                    const showCumulative = idx > 0 && !p.skipped;

                    const timeStr = getTimeString(p.time || 0, 2);
                    const [sec, dec] = timeStr.split('.');

                    const cumStr = getTimeString(cumulative, 2);
                    const [cSec, cDec] = cumStr.split('.');

                    // Recognition/execution split string, when the toggle is on. Hidden on
                    // mobile only: 1.4rem rows in a narrow grid leave no room for it. The
                    // module shows it, because turning that setting on and not seeing it is
                    // the setting quietly lying.
                    const showSplit = showRecognition && !mobile && !p.skipped &&
                        p.recognitionTime != null && p.executionTime != null;
                    const splitStr = showSplit
                        ? `${tr('solve_info.recognition_short')}:${p.recognitionTime.toFixed(2)} + ${tr('solve_info.execution_short')}:${p.executionTime.toFixed(2)}`
                        : null;

                    const rowStyle: React.CSSProperties = {
                        display: 'flex',
                        flexDirection: 'row',
                        alignItems: 'baseline',
                        gap: mobile || compact ? '10px' : '16px',
                        marginBottom: mobile || compact ? '4px' : '12px',
                        whiteSpace: 'nowrap',
                        // The heads-up display is read from across the desk. In the module
                        // the size comes from the stylesheet instead, scaled to the width
                        // of the card the user sized (see LiveAnalysisSlot.scss): a fixed
                        // size looks lost in a wide column and overflows a narrow one.
                        fontSize: compact ? undefined : mobile ? '1.4rem' : '2.5rem',
                        lineHeight: '1.1',
                        fontWeight: '700',
                    };

                    const splitRowStyle: React.CSSProperties = {
                        // Relative to the row, so it follows the module's scale.
                        fontSize: compact ? '0.42em' : '0.95rem',
                        opacity: 0.65,
                        fontWeight: 500,
                        lineHeight: '1',
                        alignSelf: 'baseline',
                        marginRight: '4px',
                    };

                    // Move count beside the phase time, sized relative to the row so it
                    // follows the module's scale. A phase that took no moves shows nothing.
                    // Not on the phone: the narrow two-column grid has no room for it, and
                    // the longer rows pushed the ladder past the edge of the screen.
                    const movesTag = !mobile && !p.skipped && p.moves > 0 ? (
                        <span
                            className={b('moves')}
                            style={{ fontSize: '0.45em', fontWeight: 600, color: '#fff', marginLeft: '0.4em' }}
                        >
                            {p.moves} {tr('smart_cube.turns_label')}
                        </span>
                    ) : null;

                    const skipBadge = p.skipped ? (
                        <span className={b('skip-badge')}>{tr('solve_info.skip_badge')}</span>
                    ) : null;

                    // On mobile: 2-column grid — column 1 split, column 2 cumulative
                    if (mobile) {
                        return (
                            <React.Fragment key={p.id}>
                                <div className={b('row', { active: p.active, done: p.done, skipped: p.skipped })} style={rowStyle}>
                                    <span className={b('symbol')} style={{ color: '#fff' }}>{p.label}</span>
                                    {p.skipped ? (
                                        skipBadge
                                    ) : (
                                        <span className={b('time-val')} style={{ color: '#60a5fa' }}>
                                            <span>
                                                {sec}
                                                <span style={{ fontSize: '0.6em', opacity: 0.8 }}>.{dec}</span>
                                            </span>
                                        </span>
                                    )}
                                    {movesTag}
                                </div>
                                <div className={b('row', { done: p.done })} style={rowStyle}>
                                    {showCumulative && (
                                        <>
                                            <span className={b('symbol')} style={{ color: '#fff' }}>=</span>
                                            <span className={b('time-val')} style={{ color: '#60a5fa' }}>
                                                <span>
                                                    {cSec}
                                                    <span style={{ fontSize: '0.6em', opacity: 0.8 }}>.{cDec}</span>
                                                </span>
                                            </span>
                                        </>
                                    )}
                                </div>
                            </React.Fragment>
                        );
                    }

                    // Desktop: split (T:.. U:..) inline on left + label/time + cumulative side by side.
                    // If toggle is off, split is hidden and layout narrows.
                    return (
                        <div key={p.id} className={b('row', { active: p.active, done: p.done, skipped: p.skipped })} style={rowStyle}>
                            {splitStr && (
                                <div className={b('split-inline')} style={splitRowStyle}>{splitStr}</div>
                            )}
                            <div style={{ display: 'flex', alignItems: 'baseline' }}>
                                <span className={b('symbol')} style={{ color: '#fff' }}>
                                    {p.label}
                                </span>
                                {p.skipped ? (
                                    skipBadge
                                ) : (
                                    <span className={b('time-val')} style={{ color: '#60a5fa' }}>
                                        <span>
                                            {sec}
                                            <span style={{ fontSize: '0.6em', opacity: 0.8 }}>.{dec}</span>
                                        </span>
                                    </span>
                                )}
                                {movesTag}
                            </div>
                            {showCumulative && (
                                <div style={{
                                    display: 'flex',
                                    alignItems: 'baseline',
                                }}>
                                    <span className={b('symbol')} style={{ color: '#fff' }}>=</span>
                                    <span className={b('time-val')} style={{ color: '#60a5fa' }}>
                                        <span>
                                            {cSec}
                                            <span style={{ fontSize: '0.6em', opacity: 0.8 }}>.{cDec}</span>
                                        </span>
                                    </span>
                                </div>
                            )}
                        </div>
                    );
                })}
            </div>
        </div>
    );

    if (!breakdownRows.length) return ladder;

    return (
        <>
            {ladder}
            <div className={b('breakdown')}>
                {breakdownRows.map(p => (
                    <div key={p.id} className={b('breakdown-row')}>
                        <span className={b('breakdown-name')}>{p.name}</span>
                        <span className={b('breakdown-value')}>
                            {p.moves} <span className={b('breakdown-unit')}>{tr('smart_cube.turns_label')}</span>
                        </span>
                        <span className={b('breakdown-value')}>
                            {p.time > 0 ? (p.moves / p.time).toFixed(2) : '-'}{' '}
                            <span className={b('breakdown-unit')}>{tr('smart_cube.tps_label')}</span>
                        </span>
                    </div>
                ))}
            </div>
        </>
    );
}
