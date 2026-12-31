import React, { useContext, useRef, useState } from 'react';
import ReactDOM from 'react-dom';
import {useTranslation} from 'react-i18next';
import { Check, Copy, FloppyDisk, PencilSimple, X } from 'phosphor-react';
import { copyText } from '../common/copy_text/CopyText';
import { TimerContext } from './Timer';
import { useSettings } from '../../util/hooks/useSettings';
import { useFitTextToBox } from '../../util/hooks/useFitTextToBox';
import { smartCubeSelected } from './helpers/util';
import SmartScramble from './time_display/timer_scramble/smart_scramble/SmartScramble';
import block from '../../styles/bem';
import './MobileTimerScramble.scss';
import { useScrambleForBucket } from './helpers/scramble_navigation';
import { setTimerParams } from './helpers/params';
import { timerPageOffset } from './helpers/space_target';
import { hapticImpact } from '../../util/native-plugins';
import { useBackdropClose } from '../../util/hooks/useBackdropClose';
import ScrambleLines from '../common/scramble_lines/ScrambleLines';

const b = block('mobile-timer-scramble');

/** A 7x7 or Megaminx scramble asks for enough height to be drawn at this size (px). */
const READABLE_SCRAMBLE_PX = 11;
/** The box's floor in MobileTimerScramble.scss. A scramble that fits it asks for nothing. */
const SCRAMBLE_BOX_FLOOR_PX = 60;

/**
 * Simplified scramble component for mobile.
 * Shows text only, copies on click.
 * All buttons (Edit, +2, DNF, Lock, Refresh) moved to TimerControls.
 */
export default function MobileTimerScramble() {
    const {t} = useTranslation();
    const context = useContext(TimerContext);
    const cubeType = context.cubeType;
    const isMegaminx = cubeType === 'minx';
    const [copied, setCopied] = useState(false);
    const [expanded, setExpanded] = useState(false);
    const [expandedCopied, setExpandedCopied] = useState(false);
    const [editMode, setEditMode] = useState(false);
    const [editValue, setEditValue] = useState('');
    const editTextareaRef = useRef<HTMLTextAreaElement>(null);

    // Long-press state: tap (short) opens modal, long press copies
    const longPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const longPressFired = useRef(false);
    const touchStartPos = useRef<{ x: number; y: number } | null>(null);
    const touchStartOffset = useRef(0);

    const timerScrambleSize = useSettings('timer_scramble_size');

    const { hideScramble, scrambleLocked } = context;
    let scramble = context.scramble;
    const scrambleMonospace = useSettings('scramble_monospace');
    const scrambleAlignment = useSettings('scramble_alignment');

    const isSmart = smartCubeSelected(context);

    // Generate scramble when cube type or subset changes. Shared with the desktop layout,
    // so a tablet rotating across 1024px keeps the scramble it already has.
    useScrambleForBucket(context);

    if (hideScramble) {
        scramble = '';
    } else if (isMegaminx && scramble) {
        // Only break lines in Pochmann notation scrambles (WCA/Carrot/OldStyle — contains "++").
        // 2-gen R,U / Random-state / S2L subsets don't have "++", so this split is skipped.
        if (!scramble.includes('\n') && scramble.includes('++')) {
            scramble = scramble.replace(/ (U'?)( |$)/g, ' $1\n').trim();
        }
    }

    // SQ1: "/" stays on same line, new line starts with "("
    if (cubeType === 'sq1' && scramble) {
        scramble = scramble.replace(/ \/ /g, ' / ');
    }

    // Auto-shrink font size if scramble doesn't fit the container (canvas-measured, no DOM flash)
    const { containerRef, textRef, fontSize, overflowing, comfortHeight } = useFitTextToBox({
        text: scramble,
        maxFontSize: timerScrambleSize,
        minFontSize: 8,
        lineHeightRatio: 1.4,
        enabled: !!scramble,
        comfortFontSize: isSmart ? undefined : READABLE_SCRAMBLE_PX,
        comfortKey: `${cubeType}|${context.scrambleSubset || ''}`,
        // scrambleMonospace switches the typeface, and the fit is measured against
        // whichever one is live — without it here, changing the setting leaves the
        // size that was computed for the other font.
        deps: [cubeType, isSmart, scrambleMonospace],
    });

    // Copy scramble (long press)
    function handleCopy(showInExpanded = false) {
        if (!scramble) return;
        copyText(scramble);
        hapticImpact('medium');
        if (showInExpanded) {
            setExpandedCopied(true);
            setTimeout(() => setExpandedCopied(false), 1500);
        } else {
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
        }
    }

    // Open fullscreen modal (short tap)
    function openExpanded() {
        if (!scramble) return;
        setExpanded(true);
    }

    function closeExpanded() {
        setExpanded(false);
        setEditMode(false);
    }

    const expandedBackdrop = useBackdropClose(() => {
        if (!editMode) closeExpanded();
    });

    function enterEditMode() {
        setEditValue(context.scramble || '');
        setEditMode(true);
        hapticImpact('light');
        setTimeout(() => {
            editTextareaRef.current?.focus();
        }, 50);
    }

    function saveEdit() {
        const trimmed = editValue.trim();
        if (!trimmed) {
            setEditMode(false);
            return;
        }
        setTimerParams({ scramble: trimmed, originalScramble: trimmed, smartTurnOffset: 0 });
        setEditMode(false);
        hapticImpact('medium');
    }

    // Tap/long-press detection (mobile)
    function handleTouchStart(e: React.TouchEvent) {
        if (!scramble) return;
        longPressFired.current = false;
        touchStartPos.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
        touchStartOffset.current = timerPageOffset();

        longPressTimer.current = setTimeout(() => {
            longPressFired.current = true;
            handleCopy(false);
        }, 500);
    }

    function handleTouchMove(e: React.TouchEvent) {
        if (!touchStartPos.current) return;
        const dx = Math.abs(e.touches[0].clientX - touchStartPos.current.x);
        const dy = Math.abs(e.touches[0].clientY - touchStartPos.current.y);
        if ((dx > 10 || dy > 10) && longPressTimer.current) {
            clearTimeout(longPressTimer.current);
            longPressTimer.current = null;
        }
    }

    function handleTouchEnd() {
        if (longPressTimer.current) {
            clearTimeout(longPressTimer.current);
            longPressTimer.current = null;
        }
        // A finger that scrolled the page is not a tap.
        if (!longPressFired.current && touchStartPos.current && timerPageOffset() === touchStartOffset.current) {
            openExpanded();
        }
        touchStartPos.current = null;
    }

    function handleTouchCancel() {
        if (longPressTimer.current) {
            clearTimeout(longPressTimer.current);
            longPressTimer.current = null;
        }
        touchStartPos.current = null;
    }

    // Desktop: open modal via onClick
    function handleClick(e: React.MouseEvent) {
        // Touch events already handled, let this run on desktop
        if ('ontouchstart' in window) return;
        e.stopPropagation();
        openExpanded();
    }

    // If smart cube, show SmartScramble
    if (isSmart && scramble) {
        return (
            <div className={b({ smart: true, overflow: overflowing })} ref={containerRef}>
                <div
                    // Keyed by the scramble string: a real replacement remounts this
                    // (and plays the CSS fade-in on insertion); a cube move does not
                    // touch `scramble` at all (only match/turn state does), so the
                    // per-move animations inside ScrambleMoveList are untouched.
                    key={scramble}
                    className={b('smart-scramble')}
                    ref={textRef}
                    style={{
                        fontSize: fontSize + 'px',
                        lineHeight: fontSize * 1.4 + 'px',
                        // Without this the moves inherit the body font while the plain
                        // scramble below honours the setting, so the same scramble looked
                        // smaller the moment a smart cube was selected.
                        fontFamily: scrambleMonospace ? "'Roboto Mono', monospace" : 'inherit',
                    }}
                >
                    <SmartScramble />
                </div>
            </div>
        );
    }

    // After an abort the scramble is empty until the cube is solved again. The box
    // stays, empty: it holds a share of the free height, and dropping it slid the cube,
    // the time and everything below up the screen until the next scramble arrived
    // (feedback 2.3-a). The mismatch banner says what to do (AbortSolveOverlay).
    if (isSmart && !scramble) {
        return <div className={b({ smart: true })} ref={containerRef} aria-hidden="true" />;
    }

    const expandedOverlay = expanded && scramble && typeof document !== 'undefined'
        ? ReactDOM.createPortal(
            <div className={b('expanded')} {...expandedBackdrop}>
                <button
                    className={b('expanded-close')}
                    onClick={(e) => { e.stopPropagation(); closeExpanded(); }}
                    aria-label={t('mobile_scramble.close')}
                    type="button"
                >
                    <X size={24} weight="bold" />
                </button>
                {editMode ? (
                    <textarea
                        ref={editTextareaRef}
                        className={b('expanded-edit', { megaminx: isMegaminx })}
                        value={editValue}
                        onChange={(e) => setEditValue(e.target.value)}
                        onClick={(e) => e.stopPropagation()}
                    />
                ) : (
                    <div
                        className={b('expanded-text', { megaminx: !!scramble && scramble.includes('\n') })}
                        onClick={(e) => e.stopPropagation()}
                    >
                        <ScrambleLines scramble={scramble} />
                    </div>
                )}
                <div className={b('expanded-actions')} onClick={(e) => e.stopPropagation()}>
                    {!editMode && (
                        <button
                            className={b('expanded-copy', { copied: expandedCopied })}
                            onClick={(e) => { e.stopPropagation(); handleCopy(true); }}
                            type="button"
                        >
                            {expandedCopied ? <Check size={20} weight="bold" /> : <Copy size={20} weight="bold" />}
                            <span>{expandedCopied ? t('mobile_scramble.copied') : t('mobile_scramble.copy')}</span>
                        </button>
                    )}
                    {editMode ? (
                        <button
                            className={b('expanded-save')}
                            onClick={(e) => { e.stopPropagation(); saveEdit(); }}
                            type="button"
                        >
                            <FloppyDisk size={20} weight="bold" />
                            <span>{t('mobile_scramble.save')}</span>
                        </button>
                    ) : (
                        <button
                            className={b('expanded-edit-btn')}
                            onClick={(e) => { e.stopPropagation(); enterEditMode(); }}
                            type="button"
                        >
                            <PencilSimple size={20} weight="bold" />
                            <span>{t('mobile_scramble.edit')}</span>
                        </button>
                    )}
                </div>
            </div>,
            document.body,
        )
        : null;

    return (
        <div
            className={b({ overflow: overflowing })}
            ref={containerRef}
            style={
                {
                    '--zt-scramble-room': comfortHeight > SCRAMBLE_BOX_FLOOR_PX ? `${comfortHeight}px` : undefined,
                    // The same height without the floor, for Streamer Mode's one line box.
                    '--zt-scramble-lines': comfortHeight ? `${comfortHeight}px` : undefined,
                } as React.CSSProperties
            }
        >
            <div
                // Same reasoning as the smart-cube branch above: keyed by the scramble
                // string so only a real replacement remounts and fades this in.
                // expandedOverlay sits outside this element (sibling below), so opening
                // the fullscreen modal or saving an edit there never retriggers it.
                key={scramble}
                className={b('text', { megaminx: isMegaminx, copied })}
                ref={textRef}
                style={{
                    fontSize: fontSize + 'px',
                    lineHeight: fontSize * 1.4 + 'px',
                    fontFamily: scrambleMonospace ? "'Roboto Mono', monospace" : 'inherit',
                    textAlign: scrambleAlignment,
                }}
                onClick={handleClick}
                onTouchStart={handleTouchStart}
                onTouchMove={handleTouchMove}
                onTouchEnd={handleTouchEnd}
                onTouchCancel={handleTouchCancel}
                title={t('mobile_scramble.tap_hint')}
            >
                {scramble ? <ScrambleLines scramble={scramble} /> : t('mobile_scramble.loading_scramble')}
                {copied && <Check className={b('copied-icon')} weight="bold" />}
            </div>
            {expandedOverlay}
        </div>
    );
}
