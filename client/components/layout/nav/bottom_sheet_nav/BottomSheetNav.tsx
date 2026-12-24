// Sag-kenar navigation drawer — EdgeDrawer primitive'inin sag wrapper'i.
// Gesture/portal/state logic'i tamamen EdgeDrawer'da; burada sadece NAV_LINKS
// render edilir.
//
// Profil burada DEGIL: sag ustteki avatar zaten profilin kendisi, cekmecede ikinci
// kez durmasi fazlalikti.

import React from 'react';
import {Link, useLocation, useRouteMatch} from 'react-router-dom';
import {List, UserCirclePlus} from 'phosphor-react';
import {useTranslation} from 'react-i18next';
import EdgeDrawer from '../edge_drawer/EdgeDrawer';
import {NAV_LINKS, visibleNavLinks} from '../nav_links';
import {useBattleLaunch} from '../../../battle/useBattleLaunch';
import {useInbox} from '../../../../util/hooks/useInbox';
import {useMe} from '../../../../util/hooks/useMe';
import {prefetchConversations} from '../../../messages/conversation_cache';
import {hapticImpact} from '../../../../util/native-plugins';
import block from '../../../../styles/bem';
import {menuPath} from '../../../../../shared/seo_language';

const b = block('edge-drawer');

// Mobilde mesajlarin tek giris noktasi bu cekmece, dolayisiyla okunmamis sayisi da
// burada gosterilir. Centikteki nokta "bir sey var" der, buradaki sayi "kac tane".
const MESSAGES_LINK = '/messages';

export default function BottomSheetNav() {
	const match = useRouteMatch();
	const {search} = useLocation();
	const {t, i18n} = useTranslation();
	const inbox = useInbox();
	const me = useMe();
	// Sıralama joins the grid only once Online Battle is public (nav_links launchOnly).
	const links = visibleNavLinks(NAV_LINKS, useBattleLaunch()?.launched);

	// Istekler de sayilir: kimse push almadigi icin rozet onlarin tek isareti.
	const unread = inbox.unread_total + inbox.request_count;

	return (
		<EdgeDrawer
			side="right"
			storageKeyY="zkt_notch_y"
			tabIcon={<List size={18} weight="bold" />}
			labelText={t('first_run.menu')}
			notchBadge={unread > 0}
			// The messages link is one tap away: its lists load while the finger travels,
			// so the page draws its rows on arrival instead of filling in after.
			onOpen={() => prefetchConversations(me?.id)}
		>
			{/* The header with its sign-up button is not drawn on a phone, so without an account
			    this row is the only fixed way to one. */}
			{!me && (
				<Link to={menuPath('/signup', search, i18n.language)} className={b('item', {account: true})} onClick={() => hapticImpact('light')}>
					<div className={b('item-icon')}>
						<UserCirclePlus size={22} weight="regular" />
					</div>
					<span className={b('item-label')}>{t('anon.banner_cta')}</span>
				</Link>
			)}
			{links.map((link) => {
				const isActive = link.match.test(match.path);
				const showCount = link.link === MESSAGES_LINK && unread > 0;
				return (
					// A real <a href>, not a button with history.push: Google indexes mobile first,
					// and on a phone viewport this drawer is the only site nav in the DOM.
					<Link
						key={link.link}
						to={menuPath(link.link, search, i18n.language)}
						className={b('item', {active: isActive})}
						aria-current={isActive ? 'page' : undefined}
						onClick={(e) => {
							if (isActive) {
								e.preventDefault();
								return;
							}
							hapticImpact('light');
						}}
					>
						<div className={b('item-icon')}>
							{React.cloneElement(link.icon, {size: 22, weight: 'regular'})}
							{showCount && <span className={b('item-badge')}>{unread > 99 ? '99+' : unread}</span>}
						</div>
						<span className={b('item-label')}>{t(link.name)}</span>
					</Link>
				);
			})}
		</EdgeDrawer>
	);
}
