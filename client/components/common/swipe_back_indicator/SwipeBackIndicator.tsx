import React, {useRef} from 'react';
import {useHistory, useLocation} from 'react-router-dom';
import {CaretLeft} from 'phosphor-react';
import './SwipeBackIndicator.scss';
import {useSwipeBack} from '../../../util/hooks/useSwipeBack';
import {useGeneral} from '../../../util/hooks/useGeneral';
import {useIsMobile} from '../../../util/hooks/useIsMobile';
import {isAndroidNative} from '../../../util/platform';
import block from '../../../styles/bem';
import {isTimerPath} from '../../../util/timer_path';

const b = block('swipe-back-indicator');

export default function SwipeBackIndicator() {
	const history = useHistory();
	const location = useLocation();
	const mobileMode = useGeneral('mobile_mode');
	const modals = useGeneral('modals');
	const isMobile = useIsMobile();
	const indicatorRef = useRef<HTMLDivElement>(null);

	const isTimerPage = isTimerPath(location.pathname);
	const hasOpenModal = modals.length > 0;
	const isRootPage = location.pathname === '/' || location.pathname === '/timer';

	// An open phone thread has its own swipe back that moves the thread with the finger
	// (messages/useThreadSwipeBack.ts); two gestures on one edge would go back twice.
	const isPhoneThread = isMobile && /^\/messages\/[^/]+/.test(location.pathname);

	const disabled = !mobileMode || isTimerPage || hasOpenModal || isRootPage || isPhoneThread || isAndroidNative();

	const {progress, phase} = useSwipeBack({
		containerRef: indicatorRef,
		onSwipeBack: () => history.goBack(),
		disabled,
		edgeWidth: 36,
		threshold: 120,
		useWindow: true,
	});

	if (disabled || phase === 'idle') return null;

	return (
		<div ref={indicatorRef} className={b()}>
			<div
				className={b('arrow')}
				style={{
					opacity: Math.min(progress * 1.5, 1),
					transform: `translateY(-50%) translateX(${progress * 16}px) scale(${0.6 + progress * 0.4})`,
				}}
			>
				<CaretLeft size={20} weight="bold" />
			</div>
		</div>
	);
}
