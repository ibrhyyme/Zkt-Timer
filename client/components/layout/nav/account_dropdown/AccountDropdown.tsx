// Avatar dropdown — Radix Popover + FancyDropdown estetigi.
// Mevcut Dropdown (legacy) yerine fancy panel: blur + soft border + stagger entrance,
// hover sol-stripe + translateX, Pro item icin koyu mor glow korunur.

import React, { useEffect, useRef, useState } from 'react';
import * as Popover from '@radix-ui/react-popover';
import { useHistory } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Gear, Crown, User, IdentificationCard, ShieldStar, SignOut, Question } from 'phosphor-react';
import block from '../../../../styles/bem';
import AvatarImage from '../../../common/avatar/avatar_image/AvatarImage';
import { logOut } from '../../../../util/auth/logout';
import { useMe } from '../../../../util/hooks/useMe';
import { isPro } from '../../../../lib/pro';
import useExclusiveDropdown from '../../../../util/hooks/useExclusiveDropdown';
import { inReversedFrame, reversedPlacement } from '../../../../util/reversed-ui';
import { preloadProfile } from '../../../profile/profile_bundle';
import { useBattleLaunch } from '../../../battle/useBattleLaunch';
import './AccountDropdown.scss';

const b = block('nav-account-dropdown');

interface Item {
	key: string;
	label: string;
	icon?: React.ReactNode;
	link?: string;
	onClick?: () => void;
	pro?: boolean;
	// Opens a new block in the list: a separator above this row.
	startsBlock?: boolean;
}

export default function AccountDropdown() {
	const me = useMe();
	const history = useHistory();
	const { t } = useTranslation();
	// useExclusiveDropdown: opening this closes any other header dropdown.
	const [open, setOpen] = useExclusiveDropdown();

	// Timer baslarsa paneli kapat (header dropdown'lariyla ayni davranis)
	useEffect(() => {
		if (!open) return;
		const close = () => setOpen(false);
		window.addEventListener('timerInteractionStart', close);
		return () => window.removeEventListener('timerInteractionStart', close);
	}, [open]);

	// Reversed use (util/reversed-ui.ts): on the 180° rotated timer the popover opens in
	// physical coordinates, so it is placed on the reader's side and its list is turned.
	// Above the early return: `me` arrives after mount on native (no SSR), and a hook below
	// the return then throws "Rendered more hooks than during the previous render".
	const triggerRef = useRef<HTMLButtonElement>(null);
	const [reversed, setReversed] = useState(false);
	const battleLaunch = useBattleLaunch();

	if (!me) {
		return null;
	}

	const userIsPro = isPro(me);
	const items: Item[] = [];

	// Profil her iki platformda da burada. Mobilde sag drawer'dan cikarildi: avatar
	// zaten profilin kendisi ve cekmecedeki yeri Mesajlar'a devredildi.
	items.push({
		key: 'profile',
		label: t('account_dropdown.profile'),
		icon: <User weight="bold" />,
		link: `/user/${me.username}`,
	});
	items.push({
		key: 'pro',
		label: userIsPro ? t('account_dropdown.pro_subscription') : t('account_dropdown.pro_subscription_cta'),
		icon: <Crown weight="fill" />,
		link: '/pro',
		pro: true,
	});
	items.push({
		key: 'account',
		label: t('account_dropdown.account'),
		icon: <IdentificationCard weight="bold" />,
		// /account is the section index. On mobile that shows the section list;
		// on desktop the route mounts the same child as /account/personal-info,
		// so the desktop view is unchanged.
		link: '/account',
	});
	items.push({
		key: 'settings',
		label: t('account_dropdown.general_settings'),
		icon: <Gear weight="bold" />,
		// /settings is the section index, same shape as /account above.
		link: '/settings',
		startsBlock: true,
	});
	// The only in-app entry point to /help; the landing footer is the other one, and
	// a signed-in user never sees that footer.
	items.push({
		key: 'help',
		label: t('account_dropdown.help'),
		icon: <Question weight="bold" />,
		link: '/help',
	});
	if (me.admin) {
		items.push({
			key: 'admin',
			label: t('account_dropdown.admin'),
			icon: <ShieldStar weight="fill" />,
			link: '/admin/dashboard',
		});
	}
	items.push({
		key: 'logout',
		label: t('account_dropdown.logout'),
		icon: <SignOut weight="bold" />,
		onClick: logOut,
		startsBlock: true,
	});

	function handleOpenChange(next: boolean) {
		if (next) {
			setReversed(inReversedFrame(triggerRef.current));
			// The profile is the first row here: load it while the menu is open, so picking it
			// opens a drawn page instead of a spinner (profile_bundle.ts).
			preloadProfile(me.username, {open: !!battleLaunch?.open, viewerId: me.id});
		}
		setOpen(next);
	}
	const placement = reversedPlacement('bottom', 'end', reversed);

	function handleItemClick(item: Item) {
		setOpen(false);
		if (item.onClick) {
			item.onClick();
		} else if (item.link) {
			history.push(item.link);
		}
	}

	return (
		<Popover.Root open={open} onOpenChange={handleOpenChange}>
			<Popover.Trigger asChild>
				<button ref={triggerRef} type="button" className={b('handle')}>
					<div className={b('pfp')}>
						<AvatarImage user={me} profile={me.profile} />
					</div>
					<span className={b('username', { mobile: 'hide' })}>{me.username}</span>
				</button>
			</Popover.Trigger>

			<Popover.Portal>
				<Popover.Content
					className={b('panel')}
					side={placement.side}
					align={placement.align}
					sideOffset={4}
					collisionPadding={12}
				>
					<div className={b('options', { reversed })}>
						{items.map((item) => (
							<React.Fragment key={item.key}>
								{item.startsBlock && <div className={b('separator')} role="separator" />}
								<button
									type="button"
									className={b('option', { pro: !!item.pro })}
									onClick={() => handleItemClick(item)}
								>
									{item.icon && <span className={b('option-icon')}>{item.icon}</span>}
									<span className={b('option-label')}>{item.label}</span>
								</button>
							</React.Fragment>
						))}
					</div>
				</Popover.Content>
			</Popover.Portal>
		</Popover.Root>
	);
}
