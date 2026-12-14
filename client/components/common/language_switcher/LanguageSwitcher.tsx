import React from 'react';
import { useTranslation } from 'react-i18next';
import { FlagSvg, FlagCode } from './flag-icons.generated';
import FancyDropdown, { FancyDropdownOption } from '../../timer/header_control/FancyDropdown';
import { LANGUAGE_INFO, SUPPORTED_LANGUAGES } from '../../../../shared/i18n_language';

interface Props {
	// Which edge of the panel lines up with the trigger. 'end' (default) opens
	// leftward, which is right for a switcher sitting at the right of a bar. A
	// switcher on the LEFT must pass 'start', or the panel runs off the screen —
	// on a phone that means it is simply not reachable.
	align?: 'start' | 'end';
}

// Every shipped language with its own name and flag (shared/i18n_language.ts). The hand-written
// five keep their place on top; the rest follow in the table's order.
export const LANG_OPTIONS: { code: string; flag: FlagCode; label: string }[] = SUPPORTED_LANGUAGES.map((code) => ({
	code,
	flag: LANGUAGE_INFO[code].country as FlagCode,
	label: LANGUAGE_INFO[code].nativeName,
}));

const FLAG_SIZE = 18;

// Fixed-size circular wrapper around the inline flag <svg>. The svg fills 100%
// and `overflow:hidden + border-radius:50%` clips it to a circle.
export function FlagIcon({ code, size = FLAG_SIZE }: { code: FlagCode; size?: number }) {
	return (
		<span
			style={{
				display: 'inline-flex',
				alignItems: 'center',
				justifyContent: 'center',
				width: size,
				height: size,
				flexShrink: 0,
				overflow: 'hidden',
				borderRadius: '50%',
				lineHeight: 0,
			}}
		>
			<FlagSvg code={code} />
		</span>
	);
}

export default function LanguageSwitcher(props: Props = {}) {
	const {align = 'end'} = props;
	const { t, i18n } = useTranslation();

	// The server copy (settings.locale) follows through client/i18n/server-locale-sync.ts.
	function changeLanguage(lng: string) {
		i18n.changeLanguage(lng);
	}

	const currentLang = LANG_OPTIONS.find((s) => i18n.language?.startsWith(s.code)) ?? LANG_OPTIONS[1];

	const options: FancyDropdownOption[] = LANG_OPTIONS.map((lang) => ({
		value: lang.code,
		label: lang.label,
		icon: <FlagIcon code={lang.flag} />,
	}));

	return (
		<FancyDropdown
			value={currentLang.code}
			onValueChange={changeLanguage}
			options={options}
			triggerIcon={<FlagIcon code={currentLang.flag} />}
			ariaLabel={t('nav.language')}
			align={align}
			triggerMinWidth={56}
			columns={3}
		/>
	);
}
