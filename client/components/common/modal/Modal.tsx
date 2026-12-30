import React, { ReactNode, useEffect, useRef, useState } from 'react';
import CSS from 'csstype';
import { useDispatch } from 'react-redux';
import { useTranslation } from 'react-i18next';
import './Modal.scss';
import { closeModal } from '../../../actions/general';
import { CloseButton } from '../icon_button/IconButton';
import ModalHeader from './modal_header/ModalHeader';
import block from '../../../styles/bem';
import { useSwipeBack } from '../../../util/hooks/useSwipeBack';
import { useBackdropClose } from '../../../util/hooks/useBackdropClose';
import { isUiReversed } from '../../../util/reversed-ui';
import { useGeneral } from '../../../util/hooks/useGeneral';
import { isAndroidNative } from '../../../util/platform';
import { MOBILE_BREAKPOINT } from '../../../util/hooks/useIsMobile';
import { useKeyboardInset } from '../../../util/hooks/useKeyboardInset';
import { useSheetDrag } from '../../../util/hooks/useSheetDrag';

const b = block('modal');

// Open modals, oldest first. Escape closes only the newest one: modals stack (a solve card
// over the solves list, a confirm over a form) and one key press is one step back.
const openModals: symbol[] = [];

// A list, menu or picker open inside the modal takes Escape first (Radix closes its own),
// the modal waits for the next press.
const OPEN_POPUP_SELECTOR = '[data-radix-popper-content-wrapper], [role="listbox"], [role="menu"]';

const FOCUSABLE_SELECTOR =
	'a[href], button:not(:disabled), input:not(:disabled), textarea:not(:disabled), video[controls], [tabindex="0"]';

export interface IModalProps {
	onComplete?: (data?: any) => void;
	onClose?: () => void;
	width?: number;
	zIndex?: number;
	title?: string;
	description?: string;
	noPadding?: boolean;
	overFlowHidden?: boolean;
	hideCloseButton?: boolean;
	closeButtonText?: string;
	children?: ReactNode;
	fullSize?: boolean;
	compact?: boolean;
	disableBackdropClick?: boolean;
	position?: 'center' | 'bottom';
	/**
	 * On a phone every modal rises from the bottom with its own title and frame (owner,
	 * 2026-11-03). false keeps it a full screen; fullSize never rises. position 'bottom' is for
	 * a body that draws its own card.
	 */
	sheetOnPhone?: boolean;
	/** A Pro surface: the frame wears Pro's gold instead of the user's theme colour. */
	pro?: boolean;
	/**
	 * Names the window for a screen reader. A named modal is a real dialog: the focus moves into
	 * it (to the element marked data-modal-focus), Tab stays inside, and closing gives the focus
	 * back to what opened it.
	 */
	label?: string;
}

export default function Modal(props: IModalProps) {
	const {
		width,
		children,
		zIndex,
		title,
		overFlowHidden,
		fullSize,
		compact,
		description,
		hideCloseButton,
		closeButtonText,
		onClose,
		noPadding,
		onComplete,
		disableBackdropClick,
		position,
		sheetOnPhone,
		pro,
		label,
	} = props;

	const isBottomSheet = position === 'bottom';
	// Read once: a sheet does not turn into a dialog if the window is resized under it.
	const [phoneSheet] = useState(
		() =>
			sheetOnPhone !== false &&
			!fullSize &&
			!isBottomSheet &&
			typeof window !== 'undefined' &&
			window.innerWidth < MOBILE_BREAKPOINT
	);
	const centerRef = useRef<HTMLDivElement>(null);
	const keyboardInset = useKeyboardInset();

	const modalRef = useRef<HTMLDivElement>(null);
	const [active, setActive] = useState(false);
	const dispatch = useDispatch();
	const { t } = useTranslation();
	const mobileMode = useGeneral('mobile_mode');

	// Read before the blur below.
	const [openedFrom] = useState(() => (typeof document !== 'undefined' ? document.activeElement : null));

	useEffect(() => {
		(document.activeElement as any)?.blur();

		setTimeout(() => {
			setActive(true);
		}, 100);
	}, []);

	function clickComplete(data) {
		if (onComplete) {
			setTimeout(() => {
				onComplete(data);
			});
		}

		dispatch(closeModal());
	}

	function clickClose() {
		dispatch(closeModal());

		if (onClose) {
			onClose();
		}
	}

	// Escape closes the modal the way its close button does. Not for a modal that turned the
	// casual ways out off (no close button, or a backdrop that does not close it).
	const escapeClosableRef = useRef(false);
	escapeClosableRef.current = !hideCloseButton && !disableBackdropClick;
	const clickCloseRef = useRef(clickClose);
	clickCloseRef.current = clickClose;

	// Mounted once: the place in the stack is the order the modals opened in.
	useEffect(() => {
		const token = Symbol('modal');
		openModals.push(token);

		function onKeyDown(event: KeyboardEvent) {
			if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing) return;
			if (!escapeClosableRef.current || openModals[openModals.length - 1] !== token) return;
			if (document.querySelector(OPEN_POPUP_SELECTOR)) return;
			clickCloseRef.current();
		}

		document.addEventListener('keydown', onKeyDown);
		return () => {
			document.removeEventListener('keydown', onKeyDown);
			const index = openModals.indexOf(token);
			if (index !== -1) openModals.splice(index, 1);
		};
	}, []);

	useEffect(() => {
		const center = centerRef.current;
		if (!label || !center) return undefined;
		(center.querySelector<HTMLElement>('[data-modal-focus]') || center).focus({ preventScroll: true });

		return () => {
			if (openedFrom instanceof HTMLElement && openedFrom.isConnected) openedFrom.focus({ preventScroll: true });
		};
	}, []);

	function keepFocusInside(event: React.KeyboardEvent) {
		if (event.key !== 'Tab') return;
		const items = [...centerRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)].filter(
			(item) => item.getClientRects().length > 0
		);
		const edge = event.shiftKey ? items[0] : items[items.length - 1];
		if (!edge || (document.activeElement !== edge && document.activeElement !== centerRef.current)) return;
		event.preventDefault();
		(event.shiftKey ? items[items.length - 1] : items[0]).focus();
	}

	const dialogProps = label
		? { role: 'dialog', 'aria-modal': true, 'aria-label': label, tabIndex: -1, onKeyDown: keepFocusInside }
		: null;

	const { translateX: swipeX, progress: swipeProgress, phase: swipePhase } = useSwipeBack({
		containerRef: modalRef,
		onSwipeBack: clickClose,
		// Reversed use turns the modal 180°, so the physical left edge and translateX would
		// move the content against the finger. Closing still works through the backdrop/handle.
		disabled: !mobileMode || isAndroidNative() || isUiReversed(),
		edgeWidth: 24,
		threshold: 100,
	});

	// The handle replaces the close button on a phone, so a modal that had either way out (button or backdrop)
	// gets it. Only a modal with neither (a running Bluetooth scan) stays shut.
	useSheetDrag(centerRef, clickClose, (phoneSheet || isBottomSheet) && !(hideCloseButton && disableBackdropClick));

	const backdropClose = useBackdropClose(() => {
		if (!disableBackdropClick) {
			clickClose();
		}
	});

	const centerStyle: CSS.Properties = {};
	if (width) {
		centerStyle.maxWidth = width + 'px';
	}

	if (overFlowHidden) {
		centerStyle.overflow = 'hidden';
	}

	if (noPadding) {
		centerStyle.padding = '0';
	}

	if (phoneSheet && keyboardInset) {
		centerStyle.marginBottom = keyboardInset + 'px';
	}

	if (swipePhase !== 'idle') {
		centerStyle.transform = `translateX(${swipeX}px)`;
		centerStyle.opacity = String(1 - swipeProgress * 0.3);
		centerStyle.transition = swipePhase === 'swiping'
			? 'none'
			: 'transform 0.25s ease, opacity 0.25s ease';
	}

	const style: CSS.Properties = {};
	if (zIndex) {
		style.zIndex = zIndex;
	}

	let closeButton = closeButtonText ? (
		<button
			className={b('close-button', { text: true })}
			type="button"
			onClick={clickClose}
		>
			{closeButtonText}
		</button>
	) : (
		<CloseButton className={b('close-button')} onClick={clickClose} />
	);

	// A phone sheet closes by its handle, so it carries no second close, X or written.
	if (hideCloseButton || phoneSheet) {
		closeButton = null;
	}

	return (
		<div ref={modalRef} className={b({ active, fullSize, compact, 'position-bottom': isBottomSheet, sheet: phoneSheet, pro })} style={style} {...backdropClose}>
			<div ref={centerRef} className={b('center')} style={centerStyle} onClick={(e) => e.stopPropagation()} {...dialogProps}>
				{/* A real button: it is the sheet's only close, for a screen reader too. */}
				{phoneSheet ? <button type="button" className={b('grabber')} data-sheet-handle aria-label={t('common.close')} /> : null}
				{/* Close before the header: on phones it floats right and stays sticky, and a
				    float only sits beside the content that follows it. */}
				{!isBottomSheet && closeButton}
				{!isBottomSheet && <ModalHeader title={title} description={description} />}
				{React.isValidElement(children) && typeof (children as any).type !== 'string'
					? React.cloneElement(children as any, {
						onClose: clickClose,
						onComplete: clickComplete,
					})
					: children}
			</div>
		</div>
	);
}
