import React, {ReactNode, useEffect} from 'react';
import HeaderNav from '../header_nav/HeaderNav';
import './Wrapper.scss';
import {ToastContainer} from 'react-toastify';
import block, {blockNamespace} from '../../../styles/bem';
import {useGeneral} from '../../../util/hooks/useGeneral';
import {useSettings} from '../../../util/hooks/useSettings';
import {updateThemeColors} from '../themes';
import ScrollReset from '../scroll_reset/ScrollReset';
import ChatBubbles from '../../messages/chat_bubbles/ChatBubbles';
import {useLocation} from 'react-router-dom';
import AnonTransferPrompt from '../anon/AnonTransferPrompt';
import BannerSlot from '../app_banner/BannerSlot';
import PageAd from '../guest_ad/PageAd';
import {isTimerPath} from '../../../util/timer_path';

const b = block('body');

interface Props {
	noPadding?: boolean;
	hideTopNav?: boolean;
	children: ReactNode;
}

export default function Wrapper(props: Props) {
	const {hideTopNav, noPadding} = props;

	const appLoaded = useGeneral('app_loaded');
	const mobileMode = useGeneral('mobile_mode');
	const primaryColor = useSettings('primary_color');
	const secondaryColor = useSettings('secondary_color');
	const backgroundColor = useSettings('background_color');
	const moduleColor = useSettings('module_color');
	const buttonColor = useSettings('button_color');
	const textColor = useSettings('text_color');
	const solveTimeColor = useSettings('solve_time_color');
	const solvePbColor = useSettings('solve_pb_color');
	const {pathname} = useLocation();
	// The phone timer is a fixed full-screen layer that covers this slot, so it hosts the
	// strip inside its own layout (same `mobile_mode` flag as Timer.tsx).
	const timerHostsBanner = mobileMode && isTimerPath(pathname);

	useEffect(() => {
		if (!appLoaded || typeof document === 'undefined') {
			return;
		}

		updateThemeColors();
	}, [appLoaded, buttonColor, primaryColor, secondaryColor, backgroundColor, moduleColor, textColor, solveTimeColor, solvePbColor]);

	let headerNav = <HeaderNav />;
	if (hideTopNav) {
		headerNav = null;
	}

	return (
		<div className={blockNamespace}>
			<ToastContainer />
			<AnonTransferPrompt />
			<ScrollReset />
			{headerNav}
			<div
				className={b({
					mobile: mobileMode,
					noPadding,
				})}
			>
				<div className={b('content')}>
					{/* The strip slot (see BannerSlot). The transfer prompt only shows when a
					    signed-in session finds solves left behind in the anonymous database. */}
					{!timerHostsBanner && <BannerSlot />}
					{props.children}
					{/* The trainer's pages scroll inside their own frame and have it there. */}
					{!pathname.startsWith('/trainer') && <PageAd />}
				</div>
			</div>
			{/* Lives at the layout level so a message can reach you on any screen,
			    including the timer. Hides itself while a solve is running. */}
			<ChatBubbles />
		</div>
	);
}
