import React, {ReactNode, useEffect, useState} from 'react';
import {useTranslation} from 'react-i18next';
import {hasGuestAds} from '../../../../shared/guest_ads';
import {useMe} from '../../../util/hooks/useMe';
import {useSiteConfig} from '../../../util/hooks/useSiteConfig';
import {isNative} from '../../../util/platform';
import {askGuestAds, pageNonce} from './ad_loader';
import {useAdPreview} from './ad_preview';
import {AD_CLIENT, AD_UNITS, AdUnit} from './ad_units';

interface Props {
	unit: AdUnit;
	children: ReactNode;
}

/** Its children only for someone who gets the ad: a signed-out visitor on the web, or an admin's preview. */
export default function GuestAdGate({unit, children}: Props) {
	const preview = useAdPreview();
	// After mount: the server's markup never has the ad in it.
	const [possible, setPossible] = useState(false);
	useEffect(() => {
		setPossible(!isNative() && !!AD_CLIENT && !!AD_UNITS[unit] && !!pageNonce());
	}, [unit]);

	if (preview) return <>{children}</>;
	return possible ? <Visitor>{children}</Visitor> : null;
}

// A component of its own, so a page without the ad's policy does not even follow the switch.
function Visitor({children}: {children: ReactNode}) {
	const me = useMe();
	const config = useSiteConfig();
	const {i18n} = useTranslation();
	const wanted =
		!me && !!config?.guest_ads_enabled && !config.maintenance_mode && hasGuestAds(i18n.language);

	const [allowed, setAllowed] = useState(false);
	useEffect(() => {
		if (!wanted) return undefined;
		let current = true;
		askGuestAds().then((answer) => {
			if (current) setAllowed(answer);
		});
		return () => {
			current = false;
		};
	}, [wanted]);

	return wanted && allowed ? <>{children}</> : null;
}
