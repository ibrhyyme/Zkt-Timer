// Shared edge drawer primitive — sag (navigation) ve sol (settings) drawer'larin
// ortak gesture/state/portal/Android gesture exclusion logic'i.
//
// Architecture: BottomSheetNav (right) ve LeftSettingsDrawer (left) bu component'i
// thin wrapper olarak sarmalar. Sign-flip noktalari `side` prop'una gore branch'lenir
// (notch open-swipe dx, drawer close-swipe dx, translateX yonu).
//
// Bagimsiz localStorage: her side kendi `storageKeyY`'si ve DRAWER_USED_KEYS kaydi ile gelir.
// __notchTouchingLeft / __notchTouchingRight globalleri ayri tutulur (Android back).

import React, {useState, useEffect, useRef} from 'react';
import useIsomorphicLayoutEffect from '../../../../util/hooks/useIsomorphicLayoutEffect';
import ReactDOM, {unstable_batchedUpdates} from 'react-dom';
import {useSelector} from 'react-redux';
import {useGeneral} from '../../../../util/hooks/useGeneral';
import {isNative} from '../../../../util/platform';
import {isUiReversed, toReaderPoint} from '../../../../util/reversed-ui';
import {setEdgeNotch} from './gesture_exclusion';
import {EdgeSide, labelOffset} from '../../../../lib/first_run/first_run';
import {
	DRAWER_USED_KEYS,
	EDGE_LABEL_EVENT,
	EdgeLabelDetail,
	isDrawerUsed,
	noteDrawerOpen,
} from '../../../../lib/first_run/store';
import block from '../../../../styles/bem';
import './EdgeDrawer.scss';

const b = block('edge-drawer');

// How long the drawer's name stays beside the notch (lib/first_run decides when).
const LABEL_MS = 4000;

interface Props {
	side: EdgeSide;
	storageKeyY: string;
	/** Drawn on the notch, which is a wider tab until the drawer has been opened once. */
	tabIcon: React.ReactNode;
	/** The drawer's name, shown beside the notch once to a newcomer. */
	labelText: string;
	// Centige "iceride yeni bir sey var" noktasi koyar. Centik 8px genisliginde,
	// oraya rakam sigmaz; sayi cekmece acildiginda ilgili oge uzerinde gosterilir.
	notchBadge?: boolean;
	/** Told each time the drawer opens, e.g. to warm data behind one of its links. */
	onOpen?: () => void;
	children: React.ReactNode;
}

function loadNotchY(key: string): number {
	try {
		const v = localStorage.getItem(key);
		if (!v) return 50;
		const n = parseFloat(v);
		// Bozuk/NaN deger UI'yi kirmasin (top: NaN%); 10-90 araligina clamp
		if (Number.isNaN(n)) return 50;
		return Math.max(10, Math.min(90, n));
	} catch {
		return 50;
	}
}

export default function EdgeDrawer(props: Props) {
	const {side, storageKeyY, tabIcon, labelText, notchBadge, children} = props;
	const isLeft = side === 'left';

	const [open, setOpen] = useState(false);
	const [swipeOffset, setSwipeOffset] = useState<number | null>(null);
	const [notchY, setNotchY] = useState(() => loadNotchY(storageKeyY));
	const [repositioning, setRepositioning] = useState(false);
	// Until the drawer has been opened once, the notch is a tab with an icon: a thin bare bar
	// told a newcomer nothing, and the text boxes and wobble that made up for it covered the
	// digits (owner, 2026-12-17). Never opened = still a tab, however long that takes.
	const [used, setUsed] = useState(() => isDrawerUsed(side));
	// The label's distance from the notch's middle in px, null while it is not shown.
	const [labelAt, setLabelAt] = useState<number | null>(null);

	// Drawer acikken dikey pozisyonu (spacer yuksekligi) sabitlenir. Boylece
	// icerik degisince (ornek: Hizli Ayarlar'da toggle on/off → ExtrasTab yuksekligi
	// degisir) panel yukari/asagi KAYMAZ. Sadece [open, notchY] degisince yeniden olculur.
	const [lockedTop, setLockedTop] = useState<number | null>(null);

	function markNotchUsed() {
		if (used) return;
		setUsed(true);
		try { localStorage.setItem(DRAWER_USED_KEYS[side], '1'); } catch {}
	}

	const mobileMode = useGeneral('mobile_mode');

	// Timer calisirken (sure baslamis) notch'lari gizle — solve sirasinda dikkat
	// dagitmasin / yanlislikla tutulmasin. Inspection dahil DEGIL (sadece solving).
	const solving = useSelector((s: any) => s?.timer?.solving) as boolean;

	const drawerRef = useRef<HTMLDivElement>(null);
	const notchRef = useRef<HTMLDivElement>(null);
	const startX = useRef(0);
	const startY = useRef(0);
	const locked = useRef(false);
	const horizontal = useRef(false);
	const longPressTimer = useRef<any>(null);
	const openedBySwipe = useRef(false);
	// Reversed use (util/reversed-ui.ts) draws the notch and the panel rotated 180°. Read once
	// per gesture so a gesture's start and moves are in the same frame.
	const reversedGesture = useRef(false);
	// edgeDrawerClosed event'i sadece gercek open->close gecisinde firlasin
	// (mount'ta open=false oldugu icin yanlis erken dispatch'i onler)
	const wasOpened = useRef(false);
	const swiping = swipeOffset !== null;

	// Touch flag globali — App.tsx Android back-button listener bu globalleri
	// okur. Sol/sag ayri tutulur ki ikisi de izlenebilsin.
	const notchTouchingFlag = isLeft ? '__notchTouchingLeft' : '__notchTouchingRight';

	// Touch point in the drawer's own frame, which is mirrored in reversed use.
	function readerPoint(t: Touch): [number, number] {
		return toReaderPoint(t.clientX, t.clientY, window.innerWidth, window.innerHeight, reversedGesture.current);
	}

	function gridWidth() {
		return drawerRef.current?.querySelector(`.${b('grid')}`)?.clientWidth || 250;
	}

	// Grid Y pozisyonu — centik konumuna gore, ekran disina tasmaz.
	function gridTop(): number {
		if (typeof window === 'undefined') return 200;
		const vh = window.innerHeight;
		const gridEl = drawerRef.current?.querySelector(`.${b('grid')}`);
		const gridH = gridEl?.clientHeight ?? 310;
		const pad = 20;
		const center = (notchY / 100) * vh;
		return Math.max(pad, Math.min(vh - gridH - pad, center - gridH / 2));
	}

	// Drawer acildiginda spacer yuksekligini bir kere olc + kilitle. Icerik
	// degisikligi (toggle vb.) yeniden olcmeyi tetiklemez — sadece open/notchY.
	useIsomorphicLayoutEffect(() => {
		if (open) {
			setLockedTop(gridTop());
		} else {
			setLockedTop(null);
		}
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [open, notchY]);

	// Re-measure when the open drawer's content grows/shrinks (e.g. the
	// slam-stop slider expanding under its toggle). The lockedTop freeze was
	// meant for tiny toggle height changes; a large addition would otherwise
	// push the panel off-screen (bottom items unreachable). gridTop() clamps
	// to the viewport, so re-measuring keeps the panel fully visible.
	useEffect(() => {
		if (!open || typeof ResizeObserver === 'undefined') return;
		const gridEl = drawerRef.current?.querySelector(`.${b('grid')}`);
		if (!gridEl) return;
		const ro = new ResizeObserver(() => setLockedTop(gridTop()));
		ro.observe(gridEl);
		return () => ro.disconnect();
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [open, notchY]);

	// --- Click to close ---
	useEffect(() => {
		if (!open) return;

		const handleClose = (e: Event) => {
			const target = e.target as HTMLElement;
			if (target?.closest(`.${b('grid')}`)) return;
			if (notchRef.current?.contains(target)) return;
			setOpen(false);
		};

		const timer = setTimeout(() => {
			document.addEventListener('click', handleClose, true);
		}, 100);

		return () => {
			clearTimeout(timer);
			document.removeEventListener('click', handleClose, true);
		};
	}, [open]);

	// --- Timer interaction close ---
	useEffect(() => {
		if (!open) return;
		const close = () => setOpen(false);
		window.addEventListener('timerInteractionStart', close);
		return () => window.removeEventListener('timerInteractionStart', close);
	}, [open]);

	// --- Drawer kapanis sinyali — children'in ic state'ini sifirlamasi icin
	// (ornek: sol drawer extras view'dan grid view'a geri donsun)
	// Sadece gercek open->close gecisinde dispatch (mount'taki open=false atlanir)
	useEffect(() => {
		if (open) {
			wasOpened.current = true;
			props.onOpen?.();
		} else if (wasOpened.current) {
			window.dispatchEvent(new CustomEvent('edgeDrawerClosed', {detail: {side}}));
		}
	}, [open, side]);

	// --- First-run label ---
	useEffect(() => {
		const show = (e: Event) => {
			const {side: wanted, digits} = (e as CustomEvent<EdgeLabelDetail>).detail;
			if (wanted === side) setLabelAt(labelOffset((notchY / 100) * window.innerHeight, digits));
		};
		window.addEventListener(EDGE_LABEL_EVENT, show);
		return () => window.removeEventListener(EDGE_LABEL_EVENT, show);
	}, [side, notchY]);

	useEffect(() => {
		if (labelAt === null) return;
		// Opening the drawer or starting a solve takes the screen back at once.
		if (open || solving) {
			setLabelAt(null);
			return;
		}
		const timer = setTimeout(() => setLabelAt(null), LABEL_MS);
		return () => clearTimeout(timer);
	}, [labelAt, open, solving]);

	useEffect(() => {
		noteDrawerOpen(side, open);
		return () => noteDrawerOpen(side, false);
	}, [side, open]);

	// --- Android gesture exclusion: centik bolgesini geri hareketinden muaf tut ---
	// Maps the notch to its physical edge, which swaps in reversed use (gesture_exclusion.ts).
	useEffect(() => {
		setEdgeNotch(side, notchY);
		return () => setEdgeNotch(side, null);
	}, [side, notchY]);

	// --- Notch touch: tap to open, swipe to open, long-press to reposition ---
	useEffect(() => {
		const notch = notchRef.current;
		if (!notch) return;

		function clearNotchFlag() {
			(window as any)[notchTouchingFlag] = false;
		}

		function onStart(e: TouchEvent) {
			// Timer'in inspection/cozum baslatmasini engelle
			e.stopPropagation();
			e.preventDefault();

			// Android back gesture'u engellemek icin flag
			(window as any)[notchTouchingFlag] = true;
			// Guvenlik: touchend/touchcancel firlamazsa 2s sonra temizle
			setTimeout(clearNotchFlag, 2000);

			reversedGesture.current = isUiReversed();
			const [x, y] = readerPoint(e.touches[0]);
			startX.current = x;
			startY.current = y;
			locked.current = false;
			horizontal.current = false;

			longPressTimer.current = setTimeout(() => {
				setRepositioning(true);
			}, 400);
		}

		function onMove(e: TouchEvent) {
			e.stopPropagation();

			// Swipe ile acildiysa sonraki hareketleri yoksay
			if (openedBySwipe.current) return;

			const [tx, ty] = readerPoint(e.touches[0]);

			// Repositioning mode — surukle yukari/asagi
			if (repositioning) {
				e.preventDefault();
				const newY = Math.max(10, Math.min(90, (ty / window.innerHeight) * 100));
				setNotchY(newY);
				return;
			}

			// Swipe detection — SIDE-AWARE
			// Sag drawer: parmak SOLA giderse (tx < startX) drawer acilir → dx = startX - tx
			// Sol drawer: parmak SAGA giderse (tx > startX) drawer acilir → dx = tx - startX
			const dx = isLeft ? (tx - startX.current) : (startX.current - tx);
			const dy = Math.abs(ty - startY.current);

			if (!locked.current) {
				// A resting finger is not perfectly still. onStart's preventDefault turns off
				// Chromium's touch slop suppression, so Android delivers every jitter of a held
				// finger as a touchmove; iOS holds them back. Only movement past this threshold
				// may cancel the long-press, or it can never fire on Android.
				if (Math.abs(dx) < 10 && dy < 10) return;
				locked.current = true;
				horizontal.current = dx > 0 && Math.abs(dx) > dy;
				if (longPressTimer.current) {
					clearTimeout(longPressTimer.current);
					longPressTimer.current = null;
				}
			}

			if (!horizontal.current) return;
			e.preventDefault();

			// Esige ulasinca hemen ac, parmagi takip etmeyi birak
			if (dx > gridWidth() * 0.25) {
				markNotchUsed();
				openedBySwipe.current = true;
				locked.current = false;
				unstable_batchedUpdates(() => {
					setSwipeOffset(null);
					setOpen(true);
				});
				return;
			}

			setSwipeOffset(Math.max(0, dx));
		}

		function onEnd(e: TouchEvent) {
			e.stopPropagation();
			clearNotchFlag();

			if (longPressTimer.current) {
				clearTimeout(longPressTimer.current);
				longPressTimer.current = null;
			}

			if (repositioning) {
				setRepositioning(false);
				try { localStorage.setItem(storageKeyY, String(notchY)); } catch {}
				return;
			}

			// Swipe mid-gesture acildiysa sadece flag temizle
			if (openedBySwipe.current) {
				openedBySwipe.current = false;
				return;
			}

			// Esige ulasmadan birakildi — drawer'i geri kapat
			if (swipeOffset !== null) {
				setSwipeOffset(null);
				locked.current = false;
				return;
			}

			// Tap (ne swipe ne long-press)
			if (!locked.current) {
				markNotchUsed();
				setOpen(true);
			}
			locked.current = false;
		}

		// The OS took the touch away. No touchend follows, so everything the gesture armed
		// has to be released here; otherwise the long-press still fires after the finger is
		// gone and leaves the notch stuck in reposition mode.
		function onCancel() {
			clearNotchFlag();
			if (longPressTimer.current) {
				clearTimeout(longPressTimer.current);
				longPressTimer.current = null;
			}
			if (repositioning) {
				setRepositioning(false);
				try { localStorage.setItem(storageKeyY, String(notchY)); } catch {}
			}
			openedBySwipe.current = false;
			locked.current = false;
			setSwipeOffset(null);
		}

		const opts = {passive: false} as AddEventListenerOptions;
		notch.addEventListener('touchstart', onStart, opts);
		notch.addEventListener('touchmove', onMove, opts);
		notch.addEventListener('touchend', onEnd, opts);
		notch.addEventListener('touchcancel', onCancel);

		return () => {
			notch.removeEventListener('touchstart', onStart);
			notch.removeEventListener('touchmove', onMove);
			notch.removeEventListener('touchend', onEnd);
			notch.removeEventListener('touchcancel', onCancel);
		};
	});

	// Unmount only. The listener effect above re-runs on every render, so anything torn down
	// in its cleanup dies with any render that lands mid-gesture: the long-press timer and
	// the Android back-button guard must both survive those.
	useEffect(() => () => {
		(window as any)[notchTouchingFlag] = false;
		if (longPressTimer.current) {
			clearTimeout(longPressTimer.current);
		}
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, []);

	// --- Drawer: swipe to CLOSE ---
	useEffect(() => {
		const drawer = drawerRef.current;
		if (!drawer || !open) return;

		function onStart(e: TouchEvent) {
			// Centik swipe'indan acildiysa bu dokunusu yoksay (parmak hala ekranda)
			if (openedBySwipe.current) return;

			reversedGesture.current = isUiReversed();
			const [x, y] = readerPoint(e.touches[0]);
			startX.current = x;
			startY.current = y;
			locked.current = false;
			horizontal.current = false;

			// Yatay slider (orn. hassasiyet bari) uzerinde baslayan gesture'i
			// close-swipe sayma — locked + !horizontal ile onMove tamamen pasif
			// kalir, preventDefault cagrilmaz, slider native suruklenir.
			if ((e.target as HTMLElement)?.closest?.('input[type="range"]')) {
				locked.current = true;
			}
		}

		function onMove(e: TouchEvent) {
			if (openedBySwipe.current) return;

			// Close-swipe yonu drawer side'in tersi:
			// Sag drawer: parmak SAGA giderse (tx > startX) kapanir → dx = tx - startX
			// Sol drawer: parmak SOLA giderse (tx < startX) kapanir → dx = startX - tx
			const [tx, ty] = readerPoint(e.touches[0]);
			const dx = isLeft ? (startX.current - tx) : (tx - startX.current);
			const dy = Math.abs(ty - startY.current);

			if (!locked.current) {
				if (Math.abs(dx) < 10 && dy < 10) return;
				locked.current = true;
				horizontal.current = dx > 0 && Math.abs(dx) > dy;
			}

			if (!horizontal.current) return;
			e.preventDefault();
			setSwipeOffset(Math.max(0, dx));
		}

		function onEnd() {
			// Centik swipe flag'ini temizle — sonraki dokunuslar normal calismali
			if (openedBySwipe.current) {
				openedBySwipe.current = false;
				return;
			}

			if (swipeOffset !== null && swipeOffset > gridWidth() * 0.25) {
				setOpen(false);
			}
			setSwipeOffset(null);
			locked.current = false;
		}

		const opts = {passive: false} as AddEventListenerOptions;
		drawer.addEventListener('touchstart', onStart, opts);
		drawer.addEventListener('touchmove', onMove, opts);
		drawer.addEventListener('touchend', onEnd, opts);

		return () => {
			drawer.removeEventListener('touchstart', onStart);
			drawer.removeEventListener('touchmove', onMove);
			drawer.removeEventListener('touchend', onEnd);
		};
	});

	// --- Transform — SIDE-AWARE ---
	// Sag drawer: closed=translateX(100%), open=translateX(0), mid-swipe artar
	// Sol drawer: closed=translateX(-100%), open=translateX(0), mid-swipe negatif
	let transform: string;
	let noTransition = false;

	const sign = isLeft ? -1 : 1;
	const offset = swipeOffset ?? 0;

	if (swiping) {
		noTransition = true;
		if (open) {
			// open + swiping = swipe-to-close: translateX(sign * offset)
			transform = `translateX(${sign * offset}px)`;
		} else {
			// closed + swiping = swipe-to-open: translateX(sign * (100% - offset))
			transform = isLeft
				? `translateX(calc(-100% + ${offset}px))`
				: `translateX(calc(100% - ${offset}px))`;
		}
	} else if (open) {
		transform = 'translateX(0)';
	} else {
		transform = isLeft ? 'translateX(-100%)' : 'translateX(100%)';
	}

	const backdropOpacity = swiping
		? (open ? Math.max(0, 1 - offset / gridWidth()) : Math.min(1, offset / gridWidth()))
		: open ? 1 : 0;

	// Centik native uygulamada + mobil tarayicida gorunur, masaustu tarayicida gizli
	if (!isNative() && !mobileMode) return null;

	const sideMod = isLeft ? 'left' : 'right';
	// Drawer acikken kilitli top (icerik degisiminde kaymaz), aksi halde anlik hesap
	const spacerTop = open && lockedTop !== null ? lockedTop : gridTop();

	return (
		<>
			{ReactDOM.createPortal(
				<>
					<div
						ref={notchRef}
						className={b('notch', {hidden: open || solving, repositioning, tab: !used, [sideMod]: true})}
						style={{'--zt-notch-y': `${notchY}%`} as React.CSSProperties}
						onClick={() => {
							if (repositioning) return;
							markNotchUsed();
							setOpen(true);
						}}
					>
						{notchBadge && <span className={b('notch-dot', {[sideMod]: true})} />}
						{!used && <span className={b('notch-icon')}>{tabIcon}</span>}
						{labelAt !== null && !open && (
							<span className={b('notch-label', {[sideMod]: true})} style={{top: `calc(50% + ${labelAt}px)`}}>
								{labelText}
							</span>
						)}
					</div>

					<div
						className={b('backdrop', {visible: open || swiping})}
						style={{opacity: backdropOpacity}}
					/>

					<div
						ref={drawerRef}
						className={b('drawer', {open: open && !swiping, 'no-transition': noTransition, [sideMod]: true})}
						style={swiping ? {transform} : undefined}
					>
						{/* No height transition — the drawer must open directly at its final
					    position. A transition makes content/view changes (e.g. switching to
					    the Hizli Ayarlar extras view, which is taller) visibly drag upward.
					    Re-measure (ResizeObserver) still keeps the panel on-screen. */}
					<div style={{height: spacerTop, flexShrink: 0}} />
						<div className={b('grid')}>
							{children}
						</div>
					</div>
				</>,
				document.body,
			)}
		</>
	);
}
