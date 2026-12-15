import React from 'react';
import { useTranslation } from 'react-i18next';
import { Check, Plus } from 'phosphor-react';
import block from '../../../styles/bem';
import { isLightRgb } from '../timer_background/presets/theme_colors';

const b = block('pb-share');

export function hexToRgbTriplet(hex: string): [number, number, number] {
	const n = parseInt(hex.slice(1), 16);
	return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

interface Props {
	label: string;
	value: string | undefined;
	/** What an unset value draws, shown on the "Theme" option. */
	fallback: string;
	swatches: string[];
	onChange: (hex: string | undefined) => void;
}

/** One colour of a share card: the theme's, a ready swatch, or any colour from the picker. */
export default function ColorRow({ label, value, fallback, swatches, onChange }: Props) {
	const { t } = useTranslation();
	const custom = !!value && !swatches.includes(value);

	return (
		<div className={b('group')}>
			<div className={b('label')}>{label}</div>
			<div className={b('swatches')} role="radiogroup" aria-label={label}>
				<button
					type="button"
					role="radio"
					aria-checked={!value}
					className={b('theme-chip', { selected: !value })}
					onClick={() => onChange(undefined)}
				>
					<span className={b('theme-dot')} style={{ background: fallback }} />
					{t('pb_share.color_theme')}
				</button>
				{swatches.map((hex) => (
					<button
						key={hex}
						type="button"
						role="radio"
						aria-checked={value === hex}
						aria-label={hex}
						className={b('swatch', { selected: value === hex })}
						style={{ background: hex }}
						onClick={() => onChange(hex)}
					>
						{value === hex && (
							<Check weight="bold" style={{ color: isLightRgb(hexToRgbTriplet(hex)) ? '#111111' : '#ffffff' }} />
						)}
					</button>
				))}
				<label
					className={b('swatch', { custom: true, selected: custom })}
					style={custom ? { background: value } : undefined}
					title={t('pb_share.color_custom')}
				>
					{custom ? (
						<Check weight="bold" style={{ color: isLightRgb(hexToRgbTriplet(value)) ? '#111111' : '#ffffff' }} />
					) : (
						<Plus weight="bold" />
					)}
					<input
						type="color"
						aria-label={t('pb_share.color_custom')}
						value={value || fallback}
						onChange={(e) => onChange(e.target.value.toLowerCase())}
					/>
				</label>
			</div>
		</div>
	);
}
