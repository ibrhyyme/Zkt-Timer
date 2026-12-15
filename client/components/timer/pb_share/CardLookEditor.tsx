import React from 'react';
import { useTranslation } from 'react-i18next';
import block from '../../../styles/bem';
import ChoiceGroup from '../../common/choice_group/ChoiceGroup';
import Input from '../../common/inputs/input/Input';
import { PRESET_BACKGROUND_IDS, PresetBackgroundId } from '../timer_background/presets/preset_shaders';
import {
	PB_CARD_ACCENT_SWATCHES,
	PB_CARD_BG_SWATCHES,
	PB_CARD_FONT_FAMILY,
	PB_CARD_FONTS,
	PB_CARD_TEMPLATE_NAME_MAX,
	PB_CARD_TEXT_SWATCHES,
	PbCardBackground,
	PbCardFont,
	PbCardStyle,
} from '../../../lib/pb_share/card_style';
import ColorRow from './ColorRow';
import type { CardTemplateDraft } from './useCardTemplates';
import type { useCardLook } from './useCardLook';

const b = block('pb-share');

interface Props {
	draft: CardTemplateDraft;
	look: ReturnType<typeof useCardLook>;
	onRename: (name: string) => void;
	onUpdate: (patch: Partial<PbCardStyle>) => void;
}

/**
 * The part of the template editor every share card has: the template's name, the ground, the
 * scene, the face and the three colours. What a card shows (its own switches) follows it.
 */
export default function CardLookEditor({ draft, look, onRename, onUpdate }: Props) {
	const { t } = useTranslation();
	const style = draft.style;

	const backgroundOptions: { value: PbCardBackground; label: string }[] = [
		{ value: 'theme', label: t('pb_share.bg_theme') },
		{ value: 'preset', label: t('pb_share.bg_preset') },
	];
	if (look.upload) backgroundOptions.push({ value: 'photo', label: t('pb_share.bg_photo') });

	return (
		<>
			<div className={b('group')}>
				<Input
					legend={t('pb_share.template_name')}
					value={draft.name}
					maxLength={PB_CARD_TEMPLATE_NAME_MAX}
					fullWidth
					noMargin
					onChange={(e) => onRename(e.target.value)}
				/>
			</div>

			<div className={b('group')}>
				<div className={b('label')}>{t('pb_share.background')}</div>
				<ChoiceGroup<PbCardBackground>
					label={t('pb_share.background')}
					value={look.background}
					onChange={(value) => onUpdate({ background: value })}
					options={backgroundOptions}
				/>
			</div>

			{look.background === 'preset' && (
				<div className={b('group')}>
					<div className={b('label')}>{t('pb_share.scene')}</div>
					<ChoiceGroup<PresetBackgroundId>
						label={t('pb_share.scene')}
						value={look.presetId}
						onChange={(value) => onUpdate({ preset: value })}
						options={PRESET_BACKGROUND_IDS.map((id) => ({ value: id, label: t(`appearance.preset_bg_${id}`) }))}
					/>
				</div>
			)}

			{look.background === 'theme' && (
				<ColorRow
					label={t('pb_share.bg_color')}
					value={style.bgColor}
					fallback={look.themeBg}
					swatches={PB_CARD_BG_SWATCHES}
					onChange={(hex) => onUpdate({ bgColor: hex })}
				/>
			)}

			<div className={b('group')}>
				<div className={b('label')}>{t('pb_share.font')}</div>
				<ChoiceGroup<PbCardFont>
					label={t('pb_share.font')}
					value={look.font}
					onChange={(value) => onUpdate({ font: value })}
					options={PB_CARD_FONTS.map((id) => ({
						value: id,
						label: <span style={{ fontFamily: PB_CARD_FONT_FAMILY[id] }}>{t(`pb_share.font_${id}`)}</span>,
					}))}
				/>
			</div>

			<ColorRow
				label={t('pb_share.text_color')}
				value={style.textColor}
				fallback={look.autoText}
				swatches={PB_CARD_TEXT_SWATCHES}
				onChange={(hex) => onUpdate({ textColor: hex })}
			/>

			<ColorRow
				label={t('pb_share.accent_color')}
				value={style.accentColor}
				fallback={look.themeAccent}
				swatches={PB_CARD_ACCENT_SWATCHES}
				onChange={(hex) => onUpdate({ accentColor: hex })}
			/>
		</>
	);
}
