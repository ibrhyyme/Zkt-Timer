import React from 'react';
import {Info, Sparkle, Warning, Wrench} from 'phosphor-react';
import {useTranslation} from 'react-i18next';
import block from '../../styles/bem';
import './AnnouncementCategory.scss';

const b = block('announcement-category');

const CATEGORIES = {
	FEATURE: {Icon: Sparkle, label: 'announcement_modal.feature'},
	BUGFIX: {Icon: Wrench, label: 'announcement_modal.bugfix'},
	IMPORTANT: {Icon: Warning, label: 'announcement_modal.important'},
	INFO: {Icon: Info, label: 'announcement_modal.info'},
};

/** What kind of news it is: the icon carries the colour, the word stays in the text colour. */
export default function AnnouncementCategory({category}: {category: string}) {
	const {t} = useTranslation();
	const known = category in CATEGORIES ? category : 'INFO';
	const {Icon, label} = CATEGORIES[known];

	return (
		<span className={b({type: known.toLowerCase()})}>
			<Icon weight="fill" aria-hidden />
			{t(label)}
		</span>
	);
}
