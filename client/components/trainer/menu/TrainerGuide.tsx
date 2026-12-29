/** TrainerGuide: what each part of the trainer is for. The question mark in the menu's header opens it. */
import React from 'react';
import {useDispatch} from 'react-redux';
import {useTranslation} from 'react-i18next';
import {Question} from 'phosphor-react';
import block from '../../../styles/bem';
import {openModal} from '../../../actions/general';
import './TrainerMenu.scss';

const b = block('trainer-menu');
const bh = block('trainer-header');

/** In the menu's order. A part carries the name its section has there. */
const PARTS: {title: string; text: string}[] = [
	{title: 'trainer.menu.learn', text: 'trainer.guide.learn'},
	{title: 'trainer.menu.endless', text: 'trainer.guide.endless'},
	{title: 'trainer.menu.attack', text: 'trainer.guide.attack'},
	{title: 'trainer.guide.eye_cross_title', text: 'trainer.guide.eye_cross'},
	{title: 'trainer.menu.sets', text: 'trainer.guide.sets'},
	{title: 'trainer.guide.modes_title', text: 'trainer.guide.modes'},
];

function TrainerGuide() {
	const {t} = useTranslation();
	return (
		<dl className={b('guide')}>
			{PARTS.map(({title, text}) => (
				<div key={title} className={b('guide-part')}>
					<dt>{t(title)}</dt>
					<dd>{t(text)}</dd>
				</div>
			))}
		</dl>
	);
}

export default function TrainerGuideButton() {
	const {t} = useTranslation();
	const dispatch = useDispatch();
	const label = t('trainer.guide.button');
	return (
		<button
			type="button"
			className={bh('btn')}
			title={label}
			aria-label={label}
			onClick={() => dispatch(openModal(<TrainerGuide />, {title: t('trainer.guide.title'), width: 560, compact: true}))}
		>
			<Question size={20} />
		</button>
	);
}
