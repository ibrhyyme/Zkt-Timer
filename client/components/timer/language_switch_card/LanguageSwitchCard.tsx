import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
// The feature tip's card, unchanged: same place, same look.
import '../feature_tip/FeatureTip.scss';
import block from '../../../styles/bem';
import Button from '../../common/button/Button';
import { CloseButton } from '../../common/icon_button/IconButton';
import { useGeneral } from '../../../util/hooks/useGeneral';
import { FALLBACK_LANGUAGE, LANGUAGE_INFO, matchSupportedLanguage } from '../../../../shared/i18n_language';
import { clearLanguageSwitchNotice, readLanguageSwitchNotice } from '../../../i18n/language_switch';
import {
	announcementShownThisLoad,
	featureTipShownThisLoad,
	noteLanguageSwitchCardShown,
	welcomeCardShownThisLoad,
} from '../../../lib/feature_tips/store';

const b = block('feature-tip');

// After the page settles, before a feature tip would (4 s): this card takes the open.
const SHOW_DELAY_MS = 1500;
// Unanswered, it leaves on its own like a feature tip, and does not come back.
const VISIBLE_MS = 15000;

interface Props {
	/** A solve or inspection is running, or the screen is not the plain timer. */
	blocked: boolean;
}

/**
 * Tells a visitor, once, in their new language, that the app moved off English for them
 * (shared/language_switch.ts), with a way back. "English" is a deliberate pick: the switch
 * is recorded as done, so it never comes back.
 */
export default function LanguageSwitchCard({ blocked }: Props) {
	const { t, i18n } = useTranslation();
	const modals = useGeneral('modals');
	const [shown, setShown] = useState(false);

	const blockedRef = useRef(blocked);
	blockedRef.current = blocked;
	const modalOpenRef = useRef(false);
	modalOpenRef.current = Array.isArray(modals) && modals.length > 0;

	useEffect(() => {
		if (!readLanguageSwitchNotice()) return undefined;
		const timer = setTimeout(() => {
			const notice = readLanguageSwitchNotice();
			if (!notice) return;
			// The user changed the language before seeing this: nothing left to tell.
			if (matchSupportedLanguage(i18n.language) !== notice) {
				clearLanguageSwitchNotice();
				return;
			}
			if (blockedRef.current || modalOpenRef.current) return;
			if (featureTipShownThisLoad() || welcomeCardShownThisLoad() || announcementShownThisLoad()) return;
			clearLanguageSwitchNotice();
			noteLanguageSwitchCardShown();
			setShown(true);
		}, SHOW_DELAY_MS);
		return () => clearTimeout(timer);
	}, []);

	useEffect(() => {
		if (!shown) return undefined;
		const timer = setTimeout(() => setShown(false), VISIBLE_MS);
		return () => clearTimeout(timer);
	}, [shown]);

	// A solve starting takes the screen back at once.
	useEffect(() => {
		if (blocked) setShown(false);
	}, [blocked]);

	if (!shown) return null;

	function backToEnglish() {
		setShown(false);
		// The server copy (settings.locale) follows through client/i18n/server-locale-sync.ts.
		i18n.changeLanguage(FALLBACK_LANGUAGE);
	}

	return (
		<div className={b()} role="status">
			<div className={b('body')}>
				<strong className={b('title')}>{t('language_switch.title')}</strong>
				<span className={b('text')}>{t('language_switch.text')}</span>
				<div className={b('actions')}>
					<Button small gray text={LANGUAGE_INFO.en.nativeName} onClick={backToEnglish} />
				</div>
			</div>
			<CloseButton size="sm" className={b('close')} onClick={() => setShown(false)} />
		</div>
	);
}
