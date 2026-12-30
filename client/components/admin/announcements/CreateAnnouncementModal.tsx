import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useDispatch } from 'react-redux';
import SelectMenu from '../../common/select_menu/SelectMenu';
import { useTranslation } from 'react-i18next';
import { createPortal } from 'react-dom';
import { X, Translate, CircleNotch } from 'phosphor-react';
import { gql } from '@apollo/client';
import { gqlMutate, gqlMutateTyped } from '../../api';
import { Announcement, AnnouncementAuthor as Author, UploadAnnouncementMediaDocument } from '../../../@types/generated/graphql';
import Checkbox from '../../common/checkbox/Checkbox';
import { toastError, toastSuccess } from '../../../util/toast';
import { getGqlErrorMessage } from '../../../util/gql-error';
import { parseAnnouncement } from '../../../util/announcement_text';
import { MAX_ANNOUNCEMENT_VIDEO_MB, isPlayableVideoUrl } from '../../../../shared/announcement_media';
import { announcementModal } from '../../announcements/AnnouncementModal';
import AnnouncementAuthor from '../../announcements/AnnouncementAuthor';
import AnnouncementMedia from '../../announcements/AnnouncementMedia';
import AnnouncementText from '../../announcements/AnnouncementText';
import MediaField from './MediaField';
import { useBackdropClose } from '../../../util/hooks/useBackdropClose';
import { useMe } from '../../../util/hooks/useMe';

const CREATE_ANNOUNCEMENT = gql`
	mutation CreateAnnouncement($input: CreateAnnouncementInput) {
		createAnnouncement(input: $input) {
			id
			title
		}
	}
`;

const UPDATE_ANNOUNCEMENT = gql`
	mutation UpdateAnnouncement($id: String!, $input: UpdateAnnouncementInput!) {
		updateAnnouncement(id: $id, input: $input) {
			id
			title
		}
	}
`;

const TRANSLATE_ANNOUNCEMENT = gql`
	mutation TranslateAnnouncementContent($title: String!, $content: String!) {
		translateAnnouncementContent(title: $title, content: $content) {
			title { en es ru zh }
			content { en es ru zh }
		}
	}
`;

// Always offered, and the ones the translate button fills. A language that came with the
// announcement gets a tab of its own, or saving would drop it.
const TRANSLATED_LANGS = ['en', 'es', 'ru', 'zh'];

// Under the server's multipart limit and nginx's; the picture is shrunk on the server.
const MAX_IMAGE_MB = 30;

const PLATFORMS = [
	{ key: 'WEB', label: 'Web' },
	{ key: 'ANDROID', label: 'Android' },
	{ key: 'IOS', label: 'iOS' },
] as const;

interface LangContent {
	title: string;
	content: string;
}

interface AnnouncementForEdit {
	id: string;
	title: string;
	content: string;
	category: string;
	priority: number;
	imageUrl?: string | null;
	videoUrl?: string | null;
	targetUrl?: string | null;
	translations?: string | null; // JSON string
	isDraft: boolean;
	isActive?: boolean;
	showInApp?: boolean;
	author?: Author | null;
}

interface CreateAnnouncementModalProps {
	onClose: () => void;
	announcement?: AnnouncementForEdit;  // if present, edit mode
}

function parseTranslations(raw?: string | null): Record<string, LangContent> {
	let parsed: Record<string, Partial<LangContent>> = {};
	try {
		parsed = JSON.parse(raw || '{}');
	} catch {
		// Unreadable: start from empty tabs.
	}
	const langs = [...new Set([...TRANSLATED_LANGS, ...Object.keys(parsed)])];
	return Object.fromEntries(
		langs.map((lang) => [lang, { title: parsed[lang]?.title || '', content: parsed[lang]?.content || '' }])
	);
}

async function uploadFile(file: File, video: boolean): Promise<string> {
	const res = await gqlMutateTyped(UploadAnnouncementMediaDocument, { file, video });
	return res.data.uploadAnnouncementMedia;
}

/** A local address for a picked file, let go when the file changes or the form closes. */
function useFileUrl(file: File | null): string {
	const url = useMemo(() => (file ? URL.createObjectURL(file) : ''), [file]);
	useEffect(
		() => () => {
			if (url) URL.revokeObjectURL(url);
		},
		[url]
	);
	return url;
}

export default function CreateAnnouncementModal(props: CreateAnnouncementModalProps) {
	const { t } = useTranslation();
	const dispatch = useDispatch();
	const { onClose, announcement } = props;
	const isEdit = !!announcement;
	const me = useMe();
	// An edit keeps its first author; a new one gets whoever saves it.
	const author: Author | null | undefined = isEdit
		? announcement.author
		: me.username && { username: me.username, avatarPath: me.profile?.pfp_image?.storage_path };
	const [activeLang, setActiveLang] = useState('tr');
	const [formData, setFormData] = useState({
		title: announcement?.title || '',
		content: announcement?.content || '',
		category: announcement?.category || 'INFO',
		priority: announcement?.priority ?? 0,
		imageUrl: announcement?.imageUrl || '',
		videoUrl: announcement?.videoUrl || '',
		targetUrl: announcement?.targetUrl || '',
		isDraft: announcement?.isDraft || false,
		isActive: announcement?.isActive ?? true,
		// A new announcement is a notification by default. The full-screen popup
		// interrupts everyone who opens the app, so it is opted into, not out of.
		// An existing one keeps whatever it was saved with.
		sendNotification: true,
		showInApp: announcement?.showInApp ?? false,
		notificationPlatforms: ['WEB', 'ANDROID', 'IOS'] as string[],
	});
	const [translations, setTranslations] = useState<Record<string, LangContent>>(
		parseTranslations(announcement?.translations)
	);
	// Picked from the computer; they go up on save, not when picked.
	const [imageFile, setImageFile] = useState<File | null>(null);
	const [videoFile, setVideoFile] = useState<File | null>(null);
	const shownImage = useFileUrl(imageFile) || formData.imageUrl.trim();
	const shownVideo = useFileUrl(videoFile) || (isPlayableVideoUrl(formData.videoUrl.trim()) ? formData.videoUrl.trim() : '');
	const [loading, setLoading] = useState(false);
	const [translating, setTranslating] = useState(false);
	const [error, setError] = useState('');

	// The form can be closed while a file is still going up. Nothing may be saved after that.
	const closedRef = useRef(false);
	useEffect(() => {
		closedRef.current = false;
		return () => {
			closedRef.current = true;
		};
	}, []);

	const activeTitle = activeLang === 'tr' ? formData.title : translations[activeLang]?.title || '';
	const activeContent = activeLang === 'tr' ? formData.content : translations[activeLang]?.content || '';

	function updateLangField(field: 'title' | 'content', value: string) {
		if (activeLang === 'tr') {
			setFormData({ ...formData, [field]: value });
		} else {
			setTranslations({
				...translations,
				[activeLang]: { ...translations[activeLang], [field]: value },
			});
		}
	}

	function buildTranslationsInput(): string | undefined {
		const hasAny = Object.values(translations).some((tr) => tr.title || tr.content);
		if (!hasAny) return undefined;

		const filtered: Record<string, LangContent> = {};
		for (const [lang, val] of Object.entries(translations)) {
			if (val.title || val.content) {
				filtered[lang] = val;
			}
		}
		return Object.keys(filtered).length > 0 ? JSON.stringify(filtered) : undefined;
	}

	/** The addresses to save: a picked file goes up first. A failed save keeps what went up. */
	async function uploadMedia(): Promise<{ imageUrl: string; videoUrl: string }> {
		const media = { imageUrl: formData.imageUrl.trim(), videoUrl: formData.videoUrl.trim() };
		if (imageFile) {
			media.imageUrl = await uploadFile(imageFile, false);
			setFormData((current) => ({ ...current, imageUrl: media.imageUrl }));
			setImageFile(null);
		}
		if (videoFile && !closedRef.current) {
			media.videoUrl = await uploadFile(videoFile, true);
			setFormData((current) => ({ ...current, videoUrl: media.videoUrl }));
			setVideoFile(null);
		}
		return media;
	}

	function openPreview() {
		dispatch(
			announcementModal(
				[
					{
						id: 'preview',
						title: activeTitle || t('create_announcement.field_title'),
						content: activeContent || t('create_announcement.preview_content_placeholder'),
						category: formData.category,
						createdAt: new Date(),
						imageUrl: shownImage,
						videoUrl: shownVideo,
						targetUrl: formData.targetUrl.trim(),
						author,
					} as Announcement,
				],
				t,
				{ preview: true }
			)
		);
	}

	function togglePlatform(platform: string) {
		const current = formData.notificationPlatforms;
		const next = current.includes(platform) ? current.filter((p) => p !== platform) : [...current, platform];
		setFormData({ ...formData, notificationPlatforms: next });
	}

	const handleTranslate = async () => {
		if (!formData.title.trim() || !formData.content.trim() || translating) return;
		setTranslating(true);
		try {
			const result = await gqlMutate(TRANSLATE_ANNOUNCEMENT, {
				title: formData.title,
				content: formData.content,
			});
			const data = result?.data?.translateAnnouncementContent;
			if (!data) throw new Error('Empty response');
			setTranslations({
				...translations,
				en: { title: data.title.en, content: data.content.en },
				es: { title: data.title.es, content: data.content.es },
				ru: { title: data.title.ru, content: data.content.ru },
				zh: { title: data.title.zh, content: data.content.zh },
			});
			toastSuccess(t('create_announcement.translate_success'));
		} catch (err) {
			console.error('[Translate] failed:', err);
			toastError(t('create_announcement.translate_error'));
		} finally {
			setTranslating(false);
		}
	};

	const handleSubmit = async (e: React.FormEvent) => {
		e.preventDefault();

		if (!videoFile && formData.videoUrl.trim() && !isPlayableVideoUrl(formData.videoUrl.trim())) {
			setError(t('create_announcement.invalid_video'));
			return;
		}

		try {
			setLoading(true);
			setError('');
			const media = await uploadMedia();
			if (closedRef.current) return;
			if (isEdit && announcement) {
				await gqlMutate(UPDATE_ANNOUNCEMENT, {
					id: announcement.id,
					input: {
						title: formData.title,
						content: formData.content,
						category: formData.category,
						priority: parseInt(formData.priority.toString()),
						...media,
						targetUrl: formData.targetUrl.trim() || '',
						isDraft: formData.isDraft,
						isActive: formData.isActive,
						showInApp: formData.showInApp,
						translations: buildTranslationsInput(),
					},
				});
			} else {
				await gqlMutate(CREATE_ANNOUNCEMENT, {
					input: {
						title: formData.title,
						content: formData.content,
						category: formData.category,
						priority: parseInt(formData.priority.toString()),
						...media,
						targetUrl: formData.targetUrl.trim() || undefined,
						isDraft: formData.isDraft,
						showInApp: formData.showInApp,
						sendNotification: formData.sendNotification,
						notificationPlatforms: formData.sendNotification ? formData.notificationPlatforms : [],
						translations: buildTranslationsInput(),
					},
				});
			}
			onClose();
		} catch (err) {
			console.error('Failed to save announcement:', err);
			setError(getGqlErrorMessage(err, t, 'create_announcement.error'));
		} finally {
			setLoading(false);
		}
	};

	const canTranslate = formData.title.trim().length > 0 && formData.content.trim().length > 0;

	const backdropClose = useBackdropClose(onClose);

	const modal = (
		<div className="fixed inset-0 z-[300] flex items-center justify-center p-4 bg-black/60" {...backdropClose}>
			<div
				className="bg-zinc-800 border border-zinc-700 rounded-xl w-full max-w-2xl max-h-[85vh] overflow-hidden flex flex-col"
				onClick={(e) => e.stopPropagation()}
			>
				{/* Header */}
				<div className="px-5 py-4 border-b border-zinc-700 flex justify-between items-center shrink-0">
					<h2 className="text-lg font-bold text-white">
						{isEdit ? t('create_announcement.edit_title') : t('create_announcement.title')}
					</h2>
					<button onClick={onClose} className="p-1.5 hover:bg-zinc-700 rounded-lg transition">
						<X size={18} />
					</button>
				</div>

				{/* Scrollable Content */}
				<form onSubmit={handleSubmit} className="overflow-y-auto flex-1 px-5 py-4">
					{/* Language Tabs */}
					<div className="flex flex-wrap gap-1 bg-zinc-900 p-1 rounded-lg mb-4">
						{['tr', ...Object.keys(translations)].map((code) => (
							<button
								key={code}
								type="button"
								onClick={() => setActiveLang(code)}
								className={`flex-1 px-3 py-1.5 rounded-md text-sm font-medium transition ${activeLang === code
										? 'bg-blue-600 text-white'
										: 'text-zinc-400 hover:text-white hover:bg-zinc-700'
									}`}
							>
								{code.toUpperCase()}
								{code === 'tr' && ' *'}
							</button>
						))}
					</div>

					{/* Title */}
					<div className="mb-3">
						<label className="block text-sm font-medium text-zinc-300 mb-1.5">
							{t('create_announcement.field_title')}
							{activeLang !== 'tr' && (
								<span className="text-zinc-500 ml-1">({activeLang.toUpperCase()})</span>
							)}
						</label>
						<input
							type="text"
							value={activeTitle}
							onChange={(e) => updateLangField('title', e.target.value)}
							className="w-full px-3 py-2 bg-zinc-900 border border-zinc-600 rounded-lg text-white text-sm placeholder-zinc-500 focus:border-blue-500 focus:outline-none"
							required={activeLang === 'tr'}
							placeholder={
								activeLang !== 'tr'
									? formData.title || t('create_announcement.field_title')
									: ''
							}
						/>
					</div>

					{/* Category, Priority, Image - only on TR tab */}
					{activeLang === 'tr' && (
						<div className="grid grid-cols-2 gap-3 mb-3">
							<div>
								<label className="block text-sm font-medium text-zinc-300 mb-1.5">
									{t('create_announcement.field_category')}
								</label>
								<SelectMenu
									fullWidth
									value={formData.category}
									onChange={(value) => setFormData({ ...formData, category: value })}
									ariaLabel={t('create_announcement.field_category')}
									options={[
										{ value: 'FEATURE', label: t('create_announcement.category_feature') },
										{ value: 'BUGFIX', label: t('create_announcement.category_bugfix') },
										{ value: 'IMPORTANT', label: t('create_announcement.category_important') },
										{ value: 'INFO', label: t('create_announcement.category_info') },
									]}
								/>
							</div>
							<div>
								<label className="block text-sm font-medium text-zinc-300 mb-1.5">
									{t('create_announcement.field_priority')}
								</label>
								<input
									type="number"
									min="0"
									max="10"
									value={formData.priority}
									onChange={(e) =>
										setFormData({ ...formData, priority: parseInt(e.target.value) })
									}
									className="w-full px-3 py-2 bg-zinc-900 border border-zinc-600 rounded-lg text-white text-sm focus:border-blue-500 focus:outline-none"
								/>
							</div>
						</div>
					)}

					{activeLang === 'tr' && (
						<>
							<MediaField
								label={t('create_announcement.field_image_url')}
								accept="image/png,image/jpeg"
								maxMb={MAX_IMAGE_MB}
								url={formData.imageUrl}
								onUrlChange={(imageUrl) => setFormData({ ...formData, imageUrl })}
								file={imageFile}
								onFileChange={setImageFile}
							/>
							<MediaField
								label={t('create_announcement.field_video_url')}
								hint={t('create_announcement.video_hint', { size: MAX_ANNOUNCEMENT_VIDEO_MB })}
								accept="video/mp4"
								maxMb={MAX_ANNOUNCEMENT_VIDEO_MB}
								url={formData.videoUrl}
								onUrlChange={(videoUrl) => setFormData({ ...formData, videoUrl })}
								file={videoFile}
								onFileChange={setVideoFile}
							/>
						</>
					)}

					{/* Content */}
					<div className="mb-3">
						<label className="block text-sm font-medium text-zinc-300 mb-1.5">
							{t('create_announcement.field_content')}
							{activeLang !== 'tr' && (
								<span className="text-zinc-500 ml-1">({activeLang.toUpperCase()})</span>
							)}
						</label>
						<textarea
							value={activeContent}
							onChange={(e) => updateLangField('content', e.target.value)}
							className="w-full px-3 py-2 bg-zinc-900 border border-zinc-600 rounded-lg text-white text-sm h-36 font-mono placeholder-zinc-500 focus:border-blue-500 focus:outline-none resize-none"
							required={activeLang === 'tr'}
							placeholder={
								activeLang !== 'tr'
									? formData.content?.substring(0, 100) ||
									t('create_announcement.content_placeholder')
									: t('create_announcement.content_placeholder')
							}
						/>
						<p className="text-xs text-zinc-500 mt-1">{t('create_announcement.link_hint')}</p>
					</div>

					{/* Translate button - only on TR tab */}
					{activeLang === 'tr' && (
						<div className="mb-4">
							<button
								type="button"
								onClick={handleTranslate}
								disabled={!canTranslate || translating}
								className="w-full flex items-center justify-center gap-2 px-4 py-2.5 bg-violet-600/20 hover:bg-violet-600/30 disabled:bg-zinc-800 disabled:text-zinc-600 border border-violet-500/40 disabled:border-zinc-700 rounded-lg text-sm font-medium text-text disabled:cursor-not-allowed transition"
							>
								{translating ? (
									<>
										<CircleNotch size={16} weight="bold" className="animate-spin" />
										{t('create_announcement.translate_loading')}
									</>
								) : (
									<>
										<Translate size={16} weight="bold" />
										{t('create_announcement.translate_btn')}
									</>
								)}
							</button>
						</div>
					)}

					{/* Target URL - outside tabs, shared field, show only on TR */}
					{activeLang === 'tr' && (
						<div className="mb-3">
							<label className="block text-sm font-medium text-zinc-300 mb-1.5">
								{t('create_announcement.target_url_label')}
							</label>
							<input
								type="text"
								value={formData.targetUrl}
								onChange={(e) => setFormData({ ...formData, targetUrl: e.target.value })}
								className="w-full px-3 py-2 bg-zinc-900 border border-zinc-600 rounded-lg text-white text-sm placeholder-zinc-500 focus:border-blue-500 focus:outline-none"
								placeholder={t('create_announcement.target_url_placeholder')}
							/>
						</div>
					)}

					{/* Draft + Notification Options - only on TR tab */}
					{activeLang === 'tr' && (
						<div className="space-y-2 mb-3">
							<Checkbox
								text={t('create_announcement.save_as_draft')}
								checked={formData.isDraft}
								onChange={(e) =>
									setFormData({
										...formData,
										isDraft: e.target.checked,
										sendNotification: false,
									})
								}
								noMargin
							/>

							{isEdit && (
								<Checkbox
									text={t('create_announcement.is_active')}
									checked={formData.isActive}
									onChange={(e) =>
										setFormData({ ...formData, isActive: e.target.checked })
									}
									noMargin
								/>
							)}

							{!isEdit && (
								<>
									<Checkbox
										text={t('create_announcement.send_notification')}
										checked={formData.sendNotification}
										disabled={formData.isDraft}
										onChange={(e) =>
											setFormData({ ...formData, sendNotification: e.target.checked })
										}
										noMargin
									/>

									{formData.isDraft && (
										<span className="text-xs text-zinc-500 block">
											{t('create_announcement.draft_notification_warning')}
										</span>
									)}

									{/* Platform Selection */}
									{formData.sendNotification && !formData.isDraft && (
										<div className="ml-6 mt-1 flex gap-3">
											{PLATFORMS.map(({ key, label }) => {
												const selected = formData.notificationPlatforms.includes(key);
												return (
													<button
														key={key}
														type="button"
														onClick={() => togglePlatform(key)}
														className={`px-3 py-1 rounded-md text-sm font-medium transition ${selected
																? 'bg-blue-600 text-white'
																: 'bg-zinc-700 text-zinc-400 hover:bg-zinc-600'
															}`}
													>
														{label}
													</button>
												);
											})}
										</div>
									)}
								</>
							)}

							{/* Off by default: the popup interrupts every user who opens the
							    app, so it is a deliberate choice rather than the norm. */}
							<Checkbox
								text={t('create_announcement.show_in_app')}
								checked={formData.showInApp}
								onChange={(e) => setFormData({ ...formData, showInApp: e.target.checked })}
								noMargin
							/>
							<span className="text-xs text-zinc-400 block ml-6">
								{t('create_announcement.show_in_app_hint')}
							</span>
						</div>
					)}

					{/* Preview */}
					<div className="border border-zinc-700 rounded-lg p-4 bg-zinc-900/50 mt-2">
						<div className="flex items-center justify-between gap-3 mb-3">
							<h3 className="text-sm font-semibold text-zinc-400">
								{t('create_announcement.preview')}
								{activeLang !== 'tr' && (
									<span className="text-zinc-500 ml-1">({activeLang.toUpperCase()})</span>
								)}
							</h3>
							<button
								type="button"
								onClick={openPreview}
								className="px-3 py-1.5 text-sm border border-zinc-600 rounded text-zinc-300 hover:bg-zinc-700 transition"
							>
								{t('create_announcement.open_preview')}
							</button>
						</div>
						{/* The member's own theme, not the form's fixed grey: the text takes its colours from it. */}
						<div className="rounded p-4 bg-background text-text">
							<h4 className="text-base font-bold mb-2">
								{activeTitle || t('create_announcement.field_title')}
							</h4>
							{author && (
								<div className="mb-3">
									<AnnouncementAuthor author={author} />
								</div>
							)}
							<AnnouncementMedia
								key={`${shownImage} ${shownVideo}`}
								title={activeTitle || t('create_announcement.field_title')}
								imageUrl={shownImage}
								videoUrl={shownVideo}
							/>
							<AnnouncementText
								sections={parseAnnouncement(
									activeContent || t('create_announcement.preview_content_placeholder')
								)}
							/>
						</div>
					</div>
				</form>

				{/* Footer */}
				<div className="px-5 py-3 border-t border-zinc-700 flex items-center gap-3 shrink-0">
					{error && <p className="text-red-400 text-sm mr-auto">{error}</p>}
					<div className="ml-auto flex gap-2">
						<button
							type="button"
							onClick={onClose}
							className="px-4 py-2 text-sm border border-zinc-600 rounded-lg text-zinc-300 hover:bg-zinc-700 transition"
						>
							{t('create_announcement.cancel')}
						</button>
						<button
							onClick={handleSubmit}
							disabled={loading}
							className="px-5 py-2 text-sm bg-blue-600 hover:bg-blue-700 text-white font-medium rounded-lg transition disabled:opacity-50"
						>
							{loading
								? (isEdit ? t('create_announcement.updating') : t('create_announcement.creating'))
								: isEdit
									? t('create_announcement.update')
									: formData.isDraft
										? t('create_announcement.save_draft')
										: t('create_announcement.publish')}
						</button>
					</div>
				</div>
			</div>
		</div>
	);

	return createPortal(modal, document.body);
}
