import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, PencilSimple, Plus } from 'phosphor-react';
import block from '../../../styles/bem';
import Button from '../../common/button/Button';
import ChoiceGroup from '../../common/choice_group/ChoiceGroup';
import Switch from '../../common/switch/Switch';
import Input from '../../common/inputs/input/Input';
import { useMe } from '../../../util/hooks/useMe';
import { useGeneral } from '../../../util/hooks/useGeneral';
import { getSetting } from '../../../db/settings/query';
import { setSetting } from '../../../db/settings/update';
import { getTimeString } from '../../../util/time';
import { getCubeTypeInfoById } from '../../../util/cubes/util';
import { getStorageURL } from '../../../util/storage';
import { canShareImage, shareImage } from '../../../util/save-file';
import { toastError } from '../../../util/toast';
import { resolveTimerBackground } from '../../../../shared/timer_background';
import {
	isPresetBackgroundId,
	PRESET_BACKGROUND_IDS,
	PresetBackgroundId,
} from '../timer_background/presets/preset_shaders';
import { isLightRgb, readThemePalette } from '../timer_background/presets/theme_colors';
import { averageLabel, ShareCardSource } from '../../../lib/pb_share/source';
import { averagePhases, phaseLabel, sharedCubeId, smartStats, solvePhases } from '../../../lib/pb_share/solve_data';
import { cubeById } from '../../../lib/cubes/active_cube';
import { getCubeState } from '../../../lib/cubes/store';
import { getStepDisplayName, STEP_NAME_MAP } from '../../solve_info/util/consts';
import {
	averageParts,
	countedSolves,
	normalizePbCardTemplates,
	PB_CARD_MAX_TEMPLATES,
	PB_CARD_TEMPLATE_NAME_MAX,
	PB_CARD_ACCENT_SWATCHES,
	PB_CARD_BG_SWATCHES,
	PB_CARD_FONT_FAMILY,
	PB_CARD_FONTS,
	PB_CARD_TEXT_SWATCHES,
	PbCardBackground,
	PbCardFont,
	PbCardScrambleView,
	PbCardStyle,
	PbCardTemplates,
	PB_CARD_SCRAMBLE_VIEWS,
	resolveCardBackground,
	resolveCardPreset,
	rgbToHex,
} from '../../../lib/pb_share/card_style';
import { drawPbCard, PB_CARD_HEIGHT, PB_CARD_WIDTH, PbCardData } from '../../../lib/pb_share/render_card';
import {
	loadCardFonts,
	loadCardImage,
	loadVideoFrame,
	renderPresetForCard,
	renderScramblePicture,
} from '../../../lib/pb_share/card_assets';
import { nxnSizeOfCubeType } from '../../modules/scramble/ScrambleVisual';
import type { PuzzleSize } from '../smart_cube/cube_view/render/cube_model';
import { useCubePalette } from '../../../util/cube_colors/useCubePalette';
import './PbShareSheet.scss';

const b = block('pb-share');

interface Props {
	/** One or more results to choose between (a PB in the single and the Ao5 offers both). */
	sources: ShareCardSource[];
	onClose?: () => void;
}

interface ColorRowProps {
	label: string;
	value: string | undefined;
	/** What an unset value draws, shown on the "Theme" option. */
	fallback: string;
	swatches: string[];
	onChange: (hex: string | undefined) => void;
}

function hexToRgbTriplet(hex: string): [number, number, number] {
	const n = parseInt(hex.slice(1), 16);
	return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function ColorRow({ label, value, fallback, swatches, onChange }: ColorRowProps) {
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

function sourceLabel(source: ShareCardSource, t: (key: string) => string): string {
	return source.kind === 'average' ? averageLabel(source.solves.length) : t('pb_share.record_single');
}

/** A template being edited: an existing one (id) or a new one (id null). */
interface Draft {
	id: string | null;
	name: string;
	style: PbCardStyle;
}

const DEFAULT_TEMPLATE = 'default';

function newTemplateId(): string {
	return `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

/**
 * The share panel for a single, an Ao5 or an Ao12, a fresh PB or any result. The main view is
 * short: the story card's preview, the template to wear, Customize and Share (owner,
 * 2026-12-06: the controls need not be open all the time). Customize opens the editor with
 * everything the card can change (background, scene, font, every colour, what is shown); the
 * look is saved as one of up to five named templates, kept in `pb_card_templates` with the one
 * last picked. The built-in default sets nothing, so it follows the timer's own background and
 * theme colours.
 */
export default function PbShareSheet({ sources }: Props) {
	const { t, i18n } = useTranslation();
	const me = useMe();
	const mobileMode = useGeneral('mobile_mode');
	const canvasRef = useRef<HTMLCanvasElement>(null);

	const [saved, setSaved] = useState<PbCardTemplates>(() => normalizePbCardTemplates(getSetting('pb_card_templates')));
	const [draft, setDraft] = useState<Draft | null>(null);
	const selectedTemplate = saved.templates.find((tpl) => tpl.id === saved.selected) || null;
	const style: PbCardStyle = draft ? draft.style : selectedTemplate?.style || {};

	const [which, setWhich] = useState(0);
	const source: ShareCardSource | undefined = sources[which];
	const [assets, setAssets] = useState<{ background: CanvasImageSource | null; avatar: CanvasImageSource | null }>({
		background: null,
		avatar: null,
	});
	const [fontsReady, setFontsReady] = useState(0);
	const [busy, setBusy] = useState(false);


	const timerPresetSetting = getSetting('timer_bg_preset');
	const timerPreset = isPresetBackgroundId(timerPresetSetting) ? timerPresetSetting : null;
	const upload = resolveTimerBackground(me?.timer_background, mobileMode ? 'mobile' : 'desktop');
	const timerState = { preset: timerPreset, hasUpload: !!upload };
	const background = resolveCardBackground(style, timerState);
	const presetId = resolveCardPreset(style, timerState);
	const font: PbCardFont = style.font || 'archivo';
	const avatarPath = me?.profile?.pfp_image?.storage_path || null;

	// What the solves' own records add: the cube they share, a smart cube's moves and TPS, the
	// phases (owner, 2026-12-06). An average reads them from the solves it counts, so the phases
	// add up to the time on the card (owner, 2026-12-07); mixing smart and plain solves, it counts
	// only the smart ones and says how many (smartStats), so no number pretends to cover all.
	const facts = useMemo(() => {
		const solves = source?.solves || [];
		const average = source?.kind === 'average';
		const cubeId = sharedCubeId(solves);
		const cubeName = cubeId ? cubeById(getCubeState(), cubeId)?.name || null : null;
		const counted = average ? countedSolves(solves) : solves;
		const stats = smartStats(counted);
		const phases = average ? averagePhases(counted)?.phases || [] : solvePhases(solves[0]?.solve_method_steps);
		return { cubeName, stats, phases };
	}, [source]);
	const showCube = style.showCube !== false && !!facts.cubeName;
	const showStats = style.showStats !== false && !!facts.stats;
	const showPhases = style.showPhases !== false && facts.phases.length > 0;
	const showPhaseDetails = showPhases && style.showPhaseDetails === true;

	const firstSolve = source?.solves?.[0];
	const displayId = firstSolve
		? firstSolve.cube_type === 'wca' && firstSolve.scramble_subset
			? firstSolve.scramble_subset
			: firstSolve.cube_type
		: '';

	// A single's scramble as a picture: 2x2 to 7x7, the ones drawn both flat and in 3D.
	const pictureScramble = source?.kind === 'single' ? firstSolve?.scramble || '' : '';
	const pictureSize = pictureScramble ? nxnSizeOfCubeType(displayId) : 0;
	const scrambleView: PbCardScrambleView = style.scrambleView || '2d';
	const cubePalette = useCubePalette();

	const data: PbCardData | null = useMemo(() => {
		const solves = source?.solves;
		if (!solves?.length) return null;
		const lang = i18n.language;
		const first = solves[0];
		const puzzle = getCubeTypeInfoById(displayId)?.name || displayId;
		const endedAt = Math.max(...solves.map((s) => Number(s.ended_at) || 0));
		const date = new Intl.DateTimeFormat(lang, { day: 'numeric', month: 'short', year: 'numeric' }).format(
			new Date(endedAt || Date.now())
		);
		const kindLabel = sourceLabel(source, t);
		const subtitle = [source.pb ? puzzle : null, kindLabel, showCube ? facts.cubeName : null].filter(Boolean).join(' · ');
		const labels = {
			title: source.pb ? t('pb_share.card_record').toLocaleUpperCase(lang) : puzzle,
			subtitle,
			scramble: t('pb_share.card_scramble').toLocaleUpperCase(lang),
			solves: t('pb_share.card_solves').toLocaleUpperCase(lang),
		};
		const upper = (key: string) => t(key).toLocaleUpperCase(lang);
		const average = source.kind === 'average';
		let stats: PbCardData['stats'];
		if (showStats) {
			const st = facts.stats;
			stats = [
				{ value: String(st.turns), label: upper(average ? 'pb_share.card_avg_turns' : 'pb_share.card_turns') },
				{ value: st.tps.toFixed(2), label: upper(average ? 'pb_share.card_avg_tps' : 'pb_share.card_tps') },
			];
			if (st.smartCount < st.total) stats.push({ value: `${st.smartCount}/${st.total}`, label: upper('pb_share.card_smart') });
		}
		// The case as the solve card and its copy name it ("OLL 23", "PLL N-Perm (a)"), without the
		// phase name the column already shows; a bare number keeps it ("OLL 23", not "23").
		const caseName = (p: (typeof facts.phases)[number]) => {
			if (!p.step || p.skipped) return null;
			const full = getStepDisplayName(p.step as any);
			const base = (STEP_NAME_MAP as Record<string, string>)[p.key] || p.key;
			const suffix = full.startsWith(base) ? full.slice(base.length).trim() : '';
			if (!suffix) return null;
			return /^\d+$/.test(suffix) ? `${phaseLabel(p.key)} ${suffix}` : suffix;
		};
		const phases: PbCardData['phases'] = showPhases
			? facts.phases.map((p) => ({
					label: phaseLabel(p.key).toLocaleUpperCase(lang),
					value: p.skipped ? t('pb_share.card_skip') : getTimeString(p.time, 2),
					weight: p.time,
					details: showPhaseDetails
						? [p.turns != null ? t('pb_share.card_phase_turns', { n: p.turns }) : null, caseName(p)].filter(Boolean)
						: undefined,
				}))
			: undefined;
		const base = { puzzle, date, labels, stats, phases, username: me?.username || undefined };

		if (source.kind === 'average') {
			return {
				...base,
				kind: 'average',
				time: getTimeString(source.time),
				parts: averageParts(solves, (time) => getTimeString(time)),
			};
		}

		return {
			...base,
			kind: 'single',
			time: first.dnf ? 'DNF' : getTimeString(first.time) + (first.plus_two ? '+' : ''),
			scramble: first.scramble || undefined,
		};
	}, [source, displayId, facts, showCube, showStats, showPhases, showPhaseDetails, me?.username, i18n.language]);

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

	// Kept with what it shows, so a picture still drawing never stands in for another choice.
	const pictureKey = pictureSize && scrambleView !== 'none' ? `${scrambleView}|${pictureSize}|${pictureScramble}|${cubePalette.nxn.join(',')}|${cubePalette.outline}` : '';
	const [scramblePicture, setScramblePicture] = useState<{ key: string; image: CanvasImageSource | null }>({ key: '', image: null });
	useEffect(() => {
		if (!pictureKey) return undefined;
		let cancelled = false;
		renderScramblePicture(
			scrambleView as '2d' | '3d',
			pictureSize as PuzzleSize,
			pictureScramble,
			cubePalette.nxn,
			cubePalette.outline
		).then((image) => {
			if (!cancelled) setScramblePicture({ key: pictureKey, image });
		});
		return () => {
			cancelled = true;
		};
	}, [pictureKey]);

	useEffect(() => {
		let cancelled = false;
		loadCardFonts(font).then(() => {
			if (!cancelled) setFontsReady((n) => n + 1);
		});
		return () => {
			cancelled = true;
		};
	}, [font]);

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
	// A single shows its scramble unless turned off; an average's scrambles are asked for.
	const showScramble = source?.kind === 'average' ? style.showAvgScrambles === true : style.showScramble !== false;
	const showName = style.showName !== false;
	const showDate = style.showDate !== false;

	// The logo the site shows on a ground of that lightness: the bright one under light text.
	const logoPath = isLightRgb(hexToRgbTriplet(textColor)) ? '/public/images/zkt-logo.png?v=2' : '/public/images/zkt-logo-white.png?v=2';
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
	const scrambleImage = pictureKey && scramblePicture.key === pictureKey ? scramblePicture.image : null;

	useEffect(() => {
		const canvas = canvasRef.current;
		const ctx = canvas?.getContext('2d');
		if (!ctx || !data) return;
		drawPbCard(ctx, data, {
			font,
			bgColor,
			textColor,
			accentColor,
			showScramble,
			showName,
			showDate,
			background,
			backgroundImage: assets.background,
			avatar: assets.avatar,
			scrambleImage,
			logo: logoImage,
		});
	}, [data, font, bgColor, textColor, accentColor, showScramble, showName, showDate, background, assets, fontsReady, scrambleImage, logoImage]);

	function update(patch: Partial<PbCardStyle>) {
		setDraft((prev) => {
			if (!prev) return prev;
			const next = { ...prev.style, ...patch };
			for (const key of Object.keys(patch) as (keyof PbCardStyle)[]) {
				if (patch[key] === undefined) delete next[key];
			}
			return { ...prev, style: next };
		});
	}

	// Written only on a deliberate press (pick, save, delete): the editor's colour input reports
	// every step of a drag, and each write is a server sync.
	function persist(next: PbCardTemplates) {
		setSaved(next);
		setSetting('pb_card_templates', next as unknown as Record<string, unknown>);
	}

	function pickTemplate(id: string) {
		persist({ ...saved, selected: id === DEFAULT_TEMPLATE ? null : id });
	}

	// "Template 3": the lowest number no saved template is called, so a deletion leaves no twin.
	function nextTemplateName(): string {
		const names = new Set(saved.templates.map((tpl) => tpl.name));
		let n = 1;
		while (names.has(t('pb_share.template_new_name', { n }))) n++;
		return t('pb_share.template_new_name', { n });
	}

	function openEditor() {
		if (selectedTemplate) {
			setDraft({ id: selectedTemplate.id, name: selectedTemplate.name, style: selectedTemplate.style });
		} else {
			setDraft({ id: null, name: nextTemplateName(), style: {} });
		}
	}

	const templatesFull = saved.templates.length >= PB_CARD_MAX_TEMPLATES;

	function saveDraft() {
		if (!draft) return;
		const name = draft.name.trim() || nextTemplateName();
		if (draft.id) {
			persist({
				...saved,
				templates: saved.templates.map((tpl) => (tpl.id === draft.id ? { ...tpl, name, style: draft.style } : tpl)),
			});
		} else {
			if (templatesFull) return;
			const id = newTemplateId();
			persist({ templates: [...saved.templates, { id, name, style: draft.style }], selected: id });
		}
		setDraft(null);
	}

	function deleteDraft() {
		if (!draft?.id) return;
		persist({
			templates: saved.templates.filter((tpl) => tpl.id !== draft.id),
			selected: saved.selected === draft.id ? null : saved.selected,
		});
		setDraft(null);
	}

	async function share() {
		const canvas = canvasRef.current;
		if (!canvas || busy) return;
		setBusy(true);
		try {
			const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
			if (!blob) throw new Error('empty card');
			await shareImage(blob, `zktimer-${source?.pb ? 'pb-' : ''}${Date.now()}.png`);
		} catch (e) {
			console.warn('[PbShare] card export failed:', e);
			toastError(t('pb_share.failed'));
		} finally {
			setBusy(false);
		}
	}

	if (!data) {
		return <div className={b('empty')}>{t('pb_share.failed')}</div>;
	}

	const backgroundOptions: { value: PbCardBackground; label: string }[] = [
		{ value: 'theme', label: t('pb_share.bg_theme') },
		{ value: 'preset', label: t('pb_share.bg_preset') },
	];
	if (upload) backgroundOptions.push({ value: 'photo', label: t('pb_share.bg_photo') });

	return (
		<div className={b({ editing: !!draft })}>
			<div className={b('preview')}>
				<canvas
					ref={canvasRef}
					width={PB_CARD_WIDTH}
					height={PB_CARD_HEIGHT}
					className={b('canvas')}
					role="img"
					aria-label={t('pb_share.preview_alt')}
				/>
			</div>

			{draft ? (
				<div className={b('controls')}>
					<div className={b('group')}>
						<Input
							legend={t('pb_share.template_name')}
							value={draft.name}
							maxLength={PB_CARD_TEMPLATE_NAME_MAX}
							fullWidth
							noMargin
							onChange={(e) => {
								const name = e.target.value;
								setDraft((prev) => (prev ? { ...prev, name } : prev));
							}}
						/>
					</div>

					<div className={b('group')}>
						<div className={b('label')}>{t('pb_share.background')}</div>
						<ChoiceGroup<PbCardBackground>
							label={t('pb_share.background')}
							value={background}
							onChange={(value) => update({ background: value })}
							options={backgroundOptions}
						/>
					</div>

					{background === 'preset' && (
						<div className={b('group')}>
							<div className={b('label')}>{t('pb_share.scene')}</div>
							<ChoiceGroup<PresetBackgroundId>
								label={t('pb_share.scene')}
								value={presetId}
								onChange={(value) => update({ preset: value })}
								options={PRESET_BACKGROUND_IDS.map((id) => ({ value: id, label: t(`appearance.preset_bg_${id}`) }))}
							/>
						</div>
					)}

					{background === 'theme' && (
						<ColorRow
							label={t('pb_share.bg_color')}
							value={style.bgColor}
							fallback={themeBg}
							swatches={PB_CARD_BG_SWATCHES}
							onChange={(hex) => update({ bgColor: hex })}
						/>
					)}

					<div className={b('group')}>
						<div className={b('label')}>{t('pb_share.font')}</div>
						<ChoiceGroup<PbCardFont>
							label={t('pb_share.font')}
							value={font}
							onChange={(value) => update({ font: value })}
							options={PB_CARD_FONTS.map((id) => ({
								value: id,
								label: <span style={{ fontFamily: PB_CARD_FONT_FAMILY[id] }}>{t(`pb_share.font_${id}`)}</span>,
							}))}
						/>
					</div>

					<ColorRow
						label={t('pb_share.text_color')}
						value={style.textColor}
						fallback={autoText}
						swatches={PB_CARD_TEXT_SWATCHES}
						onChange={(hex) => update({ textColor: hex })}
					/>

					<ColorRow
						label={t('pb_share.accent_color')}
						value={style.accentColor}
						fallback={themeAccent}
						swatches={PB_CARD_ACCENT_SWATCHES}
						onChange={(hex) => update({ accentColor: hex })}
					/>

					{pictureSize > 0 && (
						<div className={b('group')}>
							<div className={b('label')}>{t('pb_share.scramble_view')}</div>
							<ChoiceGroup<PbCardScrambleView>
								label={t('pb_share.scramble_view')}
								value={scrambleView}
								onChange={(value) => update({ scrambleView: value })}
								options={PB_CARD_SCRAMBLE_VIEWS.map((id) => ({ value: id, label: t(`pb_share.scramble_view_${id}`) }))}
							/>
						</div>
					)}

					<div className={b('group')}>
						<div className={b('label')}>{t('pb_share.show')}</div>
						<div className={b('toggles')}>
							<label className={b('toggle')}>
								<span>{t(source?.kind === 'average' ? 'pb_share.show_scrambles' : 'pb_share.show_scramble')}</span>
								<Switch
									on={showScramble}
									onChange={(on) => update(source?.kind === 'average' ? { showAvgScrambles: on } : { showScramble: on })}
								/>
							</label>
							<label className={b('toggle')}>
								<span>{t('pb_share.show_name')}</span>
								<Switch on={showName} onChange={(on) => update({ showName: on })} />
							</label>
							<label className={b('toggle')}>
								<span>{t('pb_share.show_date')}</span>
								<Switch on={showDate} onChange={(on) => update({ showDate: on })} />
							</label>
							{facts.cubeName && (
								<label className={b('toggle')}>
									<span>{t('pb_share.show_cube')}</span>
									<Switch on={style.showCube !== false} onChange={(on) => update({ showCube: on })} />
								</label>
							)}
							{facts.stats && (
								<label className={b('toggle')}>
									<span>{t('pb_share.show_stats')}</span>
									<Switch on={style.showStats !== false} onChange={(on) => update({ showStats: on })} />
								</label>
							)}
							{facts.phases.length > 0 && (
								<label className={b('toggle')}>
									<span>{t('pb_share.show_phases')}</span>
									<Switch on={style.showPhases !== false} onChange={(on) => update({ showPhases: on })} />
								</label>
							)}
							{facts.phases.length > 0 && style.showPhases !== false && (
								<label className={b('toggle')}>
									<span>{t('pb_share.show_phase_details')}</span>
									<Switch on={style.showPhaseDetails === true} onChange={(on) => update({ showPhaseDetails: on })} />
								</label>
							)}
						</div>
					</div>
				</div>
			) : (
				<div className={b('controls', { main: true })}>
					{sources.length > 1 && (
						<div className={b('group')}>
							<div className={b('label')}>{t('pb_share.record_label')}</div>
							<ChoiceGroup<number>
								label={t('pb_share.record_label')}
								value={which}
								onChange={setWhich}
								options={sources.map((s, i) => ({ value: i, label: sourceLabel(s, t) }))}
							/>
						</div>
					)}

					<div className={b('group')}>
						<div className={b('label')}>{t('pb_share.template')}</div>
						<ChoiceGroup<string>
							label={t('pb_share.template')}
							value={saved.selected || DEFAULT_TEMPLATE}
							onChange={pickTemplate}
							options={[
								{ value: DEFAULT_TEMPLATE, label: t('pb_share.template_default') },
								...saved.templates.map((tpl) => ({ value: tpl.id, label: tpl.name })),
							]}
						/>
					</div>

					<div>
						<Button
							gray
							iconFirst
							icon={<PencilSimple weight="bold" />}
							text={t('pb_share.customize')}
							onClick={openEditor}
						/>
					</div>
				</div>
			)}

			<div className={b('footer')}>
				{draft ? (
					<div className={b('editor-actions')}>
						{draft.id && <Button danger text={t('pb_share.template_delete')} onClick={deleteDraft} />}
						<Button gray text={t('pb_share.template_cancel')} onClick={() => setDraft(null)} />
						<Button
							primary
							text={t(draft.id ? 'pb_share.template_save' : 'pb_share.template_save_new')}
							disabled={!draft.id && templatesFull}
							onClick={saveDraft}
						/>
					</div>
				) : (
					<Button
						primary
						large
						fullWidth
						loading={busy}
						text={t(canShareImage() ? 'pb_share.share' : 'pb_share.download')}
						onClick={share}
					/>
				)}
				{draft && !draft.id && templatesFull && <div className={b('hint')}>{t('pb_share.template_limit', { max: PB_CARD_MAX_TEMPLATES })}</div>}
			</div>
		</div>
	);
}
