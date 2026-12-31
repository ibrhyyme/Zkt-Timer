/**
 * Small pieces the set screens share (trainer-sets 7): the page frame, owner chip, visibility tag,
 * search box and the long press hook.
 */
import React, {useCallback, useRef} from 'react';
import type {ReactNode, RefObject} from 'react';
import {Link} from 'react-router-dom';
import {useTranslation} from 'react-i18next';
import {GlobeHemisphereWest, LinkSimple, LockSimple, CheckCircle, MagnifyingGlass, X} from 'phosphor-react';
import block from '../../../styles/bem';
import {getStorageURL} from '../../../util/storage';
import PageAd from '../../layout/guest_ad/PageAd';
import TrainerToolbar from '../toolbar/TrainerToolbar';
import type {AlgSetOwnerData} from '../../../lib/alg_sets/types';
import type {AlgSetVisibility} from '../../../../shared/trainer/alg_sets';
import '../panels/algorithm_selector/CasePage.scss';
import './AlgSets.scss';

const b = block('alg-sets');
const frame = block('trainer-cases');

export function VisibilityIcon({visibility, size = 14}: {visibility: AlgSetVisibility; size?: number}) {
	if (visibility === 'public') return <GlobeHemisphereWest size={size} weight="bold" aria-hidden="true" />;
	if (visibility === 'link') return <LinkSimple size={size} weight="bold" aria-hidden="true" />;
	return <LockSimple size={size} weight="bold" aria-hidden="true" />;
}

export function VisibilityTag({visibility}: {visibility: AlgSetVisibility}) {
	const {t} = useTranslation();
	return (
		<span className={b('visibility')}>
			<VisibilityIcon visibility={visibility} />
			<span>{t(`trainer.sets.visibility.${visibility}`)}</span>
		</span>
	);
}

export function OwnerAvatar({owner, size = 20}: {owner: AlgSetOwnerData; size?: number}) {
	const initial = (owner.username || '?').charAt(0).toUpperCase();
	const style = {width: size, height: size, fontSize: Math.round(size * 0.48)};
	if (owner.avatar_path) {
		return <img className={b('avatar')} style={style} src={getStorageURL(owner.avatar_path)} alt="" loading="lazy" />;
	}
	return (
		<span className={b('avatar', {initial: true})} style={style} aria-hidden="true">
			{initial}
		</span>
	);
}

/** Avatar and name; links to the profile unless `plain` (inside a card that is itself a button). */
export function OwnerChip({owner, plain = false}: {owner: AlgSetOwnerData; plain?: boolean}) {
	const body = (
		<>
			<OwnerAvatar owner={owner} />
			<span className={b('owner-name')}>{owner.username}</span>
			{owner.verified ? <CheckCircle className={b('owner-verified')} size={14} weight="fill" aria-hidden="true" /> : null}
		</>
	);
	if (plain || !owner.username) return <span className={b('owner')}>{body}</span>;
	return (
		<Link className={b('owner', {link: true})} to={`/user/${encodeURIComponent(owner.username)}`}>
			{body}
		</Link>
	);
}

interface SetFrameProps {
	/** The page's own buttons in the header. */
	extra?: ReactNode;
	/** The open set's name, for the title trail. */
	setName?: string;
	scrollRef?: RefObject<HTMLDivElement>;
	/** Under the scrolling part. */
	footer?: ReactNode;
	children: ReactNode;
}

/** The frame of a category's page: the header, the page scrolling under it, a bar at the bottom. */
export function SetFrame({extra, setName, scrollRef, footer, children}: SetFrameProps) {
	return (
		<div className={frame()}>
			<TrainerToolbar extra={extra} openSetName={setName} />
			<div ref={scrollRef} className={frame('scroll')}>
				<div className={frame('page')}>
					{children}
					<PageAd />
				</div>
			</div>
			{footer}
		</div>
	);
}

interface SearchBoxProps {
	value: string;
	placeholder: string;
	maxLength: number;
	disabled?: boolean;
	onChange: (value: string) => void;
	onClear: () => void;
}

export function SearchBox({value, placeholder, maxLength, disabled, onChange, onClear}: SearchBoxProps) {
	const {t} = useTranslation();
	return (
		<label className={b('search')}>
			<MagnifyingGlass size={18} aria-hidden="true" />
			<input
				type="search"
				value={value}
				maxLength={maxLength}
				placeholder={placeholder}
				aria-label={placeholder}
				disabled={disabled}
				enterKeyHint="search"
				onChange={(e) => onChange(e.target.value)}
				onKeyDown={(e) => {
					if (e.key === 'Escape') onClear();
				}}
			/>
			{value ? (
				<button type="button" className={b('search-clear')} onClick={onClear} aria-label={t('trainer.sets.clear_search')}>
					<X size={16} weight="bold" />
				</button>
			) : null}
		</label>
	);
}

export type {ActionMenuItem as SheetAction} from '../../common/action_menu/ActionMenu';

const LONG_PRESS_MS = 500;
const MOVE_TOLERANCE_PX = 10;

/**
 * Long press on touch (scrolling cancels it) and right click on desktop. The click that ends a
 * long press is swallowed, so the card does not also open.
 */
export function useLongPress(onLongPress: ((point: {x: number; y: number}) => void) | null) {
	const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
	const start = useRef<{x: number; y: number} | null>(null);
	const fired = useRef(false);

	const cancel = useCallback(() => {
		if (timer.current) clearTimeout(timer.current);
		timer.current = null;
		start.current = null;
	}, []);

	const onTouchStart = useCallback(
		(e: React.TouchEvent) => {
			if (!onLongPress) return;
			fired.current = false;
			const touch = e.touches[0];
			const point = {x: touch.clientX, y: touch.clientY};
			start.current = point;
			timer.current = setTimeout(() => {
				fired.current = true;
				timer.current = null;
				onLongPress(point);
			}, LONG_PRESS_MS);
		},
		[onLongPress]
	);

	const onTouchMove = useCallback(
		(e: React.TouchEvent) => {
			if (!start.current) return;
			const touch = e.touches[0];
			if (
				Math.abs(touch.clientX - start.current.x) > MOVE_TOLERANCE_PX ||
				Math.abs(touch.clientY - start.current.y) > MOVE_TOLERANCE_PX
			) {
				cancel();
			}
		},
		[cancel]
	);

	const onContextMenu = useCallback(
		(e: React.MouseEvent) => {
			if (!onLongPress) return;
			e.preventDefault();
			// A touch long press already opened it (mobile browsers send contextmenu too).
			if (fired.current) return;
			if (timer.current) {
				// Touch still held: this is the long press, a click may follow and is swallowed.
				cancel();
				fired.current = true;
			}
			onLongPress({x: e.clientX, y: e.clientY});
		},
		[onLongPress, cancel]
	);

	/** True once for the click that ends a long press. */
	const consumeClick = useCallback(() => {
		if (!fired.current) return false;
		fired.current = false;
		return true;
	}, []);

	return {
		handlers: {onTouchStart, onTouchMove, onTouchEnd: cancel, onTouchCancel: cancel, onContextMenu},
		consumeClick,
	};
}
