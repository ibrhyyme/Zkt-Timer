import { useEffect, useState } from 'react';
import { useMe } from '../../../util/hooks/useMe';
import { useGeneral } from '../../../util/hooks/useGeneral';
import { getSetting } from '../../../db/settings/query';
import { getStorageURL } from '../../../util/storage';
import { resolveTimerBackground } from '../../../../shared/timer_background';
import { isPresetBackgroundId } from '../timer_background/presets/preset_shaders';
import { isLightRgb, readThemePalette } from '../timer_background/presets/theme_colors';
import {
	PbCardBackground,
	PbCardFont,
	PbCardStyle,
	resolveCardBackground,
	resolveCardPreset,
	rgbToHex,
} from '../../../lib/pb_share/card_style';
import { loadCardFonts, loadCardImage, loadVideoFrame, renderPresetForCard } from '../../../lib/pb_share/card_assets';
import { hexToRgbTriplet } from './ColorRow';

/**
 * A look's colours, the theme's where it sets none, and the logo that reads on its text colour.
 * Shared by the share card and the solve video, which draws the same card around its footage.
 */
export function resolveCardColors(style: PbCardStyle, background: PbCardBackground) {
	const palette = readThemePalette();
	const themeBg = rgbToHex(palette.bg);
	const themeText = rgbToHex(palette.txt);
	const themeAccent = rgbToHex(palette.pri);
	const bgColor = style.bgColor || themeBg;
	// A colour picked for the ground with no text colour: the text takes whichever of ink or
	// white reads on it, since the theme's text colour was chosen for the theme's ground.
	const autoText = background === 'photo' ? '#ffffff' : style.bgColor ? (isLightRgb(hexToRgbTriplet(style.bgColor)) ? '#111111' : '#ffffff') : themeText;
	const textColor = style.textColor || autoText;
	const accentColor = style.accentColor || themeAccent;
	// The logo the site shows on a ground of that lightness: the bright one under light text.
	const logoPath = isLightRgb(hexToRgbTriplet(textColor)) ? '/public/images/zkt-logo.png?v=2' : '/public/images/zkt-logo-white.png?v=2';
	return {themeBg, themeAccent, autoText, bgColor, textColor, accentColor, logoPath};
}

/**
 * What a share card is drawn with for a look: the ground (theme colour, ready-made scene or the
 * timer's photo/video frame), the colours with the theme's as fallback, the face, the avatar and
 * the logo that reads on the text colour. Pictures load when the look needs them; `fontsReady`
 * ticks when the face is in, so the caller redraws once.
 */
export function useCardLook(style: PbCardStyle) {
	const me = useMe();
	const mobileMode = useGeneral('mobile_mode');

	const timerPresetSetting = getSetting('timer_bg_preset');
	const timerPreset = isPresetBackgroundId(timerPresetSetting) ? timerPresetSetting : null;
	const upload = resolveTimerBackground(me?.timer_background, mobileMode ? 'mobile' : 'desktop');
	const timerState = { preset: timerPreset, hasUpload: !!upload };
	const background = resolveCardBackground(style, timerState);
	const presetId = resolveCardPreset(style, timerState);
	const font: PbCardFont = style.font || 'archivo';
	const avatarPath = me?.profile?.pfp_image?.storage_path || null;

	const [assets, setAssets] = useState<{ background: CanvasImageSource | null; avatar: CanvasImageSource | null }>({
		background: null,
		avatar: null,
	});
	const [fontsReady, setFontsReady] = useState(0);

	// Pictures behind the card, loaded when the choice needs them.
	useEffect(() => {
		let cancelled = false;
		(async () => {
			let bg: CanvasImageSource | null = null;
			if (background === 'preset') {
				bg = renderPresetForCard(presetId);
			} else if (background === 'photo' && upload) {
				const url = getStorageURL(upload.storage_path);
				bg = upload.is_video ? await loadVideoFrame(url) : await loadCardImage(url);
			}
			if (!cancelled) setAssets((prev) => ({ ...prev, background: bg }));
		})();
		return () => {
			cancelled = true;
		};
	}, [background, presetId, upload?.storage_path]);

	useEffect(() => {
		let cancelled = false;
		loadCardImage(avatarPath ? getStorageURL(avatarPath) : null).then((img) => {
			if (!cancelled) setAssets((prev) => ({ ...prev, avatar: img }));
		});
		return () => {
			cancelled = true;
		};
	}, [avatarPath]);

	useEffect(() => {
		let cancelled = false;
		loadCardFonts(font).then(() => {
			if (!cancelled) setFontsReady((n) => n + 1);
		});
		return () => {
			cancelled = true;
		};
	}, [font]);

	const {themeBg, themeAccent, autoText, bgColor, textColor, accentColor, logoPath} = resolveCardColors(style, background);

	const [logo, setLogo] = useState<{ path: string; image: CanvasImageSource | null }>({ path: '', image: null });
	useEffect(() => {
		let cancelled = false;
		loadCardImage(logoPath).then((image) => {
			if (!cancelled) setLogo({ path: logoPath, image });
		});
		return () => {
			cancelled = true;
		};
	}, [logoPath]);
	const logoImage = logo.path === logoPath ? logo.image : null;

	return {
		upload,
		background,
		presetId,
		font,
		assets,
		fontsReady,
		themeBg,
		themeAccent,
		autoText,
		bgColor,
		textColor,
		accentColor,
		logoImage,
	};
}
