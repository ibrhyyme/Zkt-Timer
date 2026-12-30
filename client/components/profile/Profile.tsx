import React, { useEffect, useState, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useDispatch } from 'react-redux';
import './Profile.scss';
import { CircleWavyCheck, Plus, YoutubeLogo, TwitchLogo, ShareNetwork } from 'phosphor-react';
import { shareContent } from '../../util/native-plugins';
import { gql } from '@apollo/client';
import { gqlMutate, gqlMutateTyped } from '../api';
import PbCard from './pb_card/PbCard';
import PFP from './pfp/PFP';
import UploadCover from '../common/upload_cover/UploadCover';
import About, {meaningfulBio} from './about/About';
import { setSsrValue } from '../../actions/ssr';
import Header from '../layout/header/Header';
import WCA from './wca/WCA';
import Avatar from '../common/avatar/Avatar';
import { getStorageURL, resourceUri } from '../../util/storage';
import { getApiBase } from '../../util/api-base';
import { Image, Profile as ProfileSchema, RecordProfileViewDocument } from '../../@types/generated/graphql';
import { safeExternalUrl } from '../../../shared/util/url';
import { useRouteMatch } from 'react-router-dom';
import { useSsr } from '../../util/hooks/useSsr';
import block from '../../styles/bem';
import { useMe } from '../../util/hooks/useMe';
import { useGeneral } from '../../util/hooks/useGeneral';
import { useZktBadge } from '../../util/hooks/useZktBadge';
import { getMe } from '../../actions/account';
import AvatarDropdown from '../common/avatar/avatar_dropdown/AvatarDropdown';
import { openModal } from '../../actions/general';
import PublishSolves from './publish_solves/PublishSolves';
import PublishWcaRecords from './publish_wca_records/PublishWcaRecords';
import WcaPbCard from './wca_pb_card/WcaPbCard';
import Button from '../common/button/Button';
import LoadingIcon from '../common/LoadingIcon';
import OfflineGuard from '../common/offline_guard/OfflineGuard';
import MobileNav from '../layout/nav/mobile_nav/MobileNav';
import WcaSummary from './wca_summary/WcaSummary';
import ZktSummary from './zkt_summary/ZktSummary';
import BattleProfileCard from './battle_rating/BattleProfileCard';
import ZktPbCard from './zkt_pb_card/ZktPbCard';
import ManageZktData from './manage_zkt_data/ManageZktData';
import WcaResults from './wca_results/WcaResults';
import ZktResults, {ZktResultsData} from './zkt_results/ZktResults';
import {pickRecordsTab, RecordsTab} from './records_tab';
import {
	cachedProfileBundle,
	cachedWcaResults,
	fetchWcaResults,
	getProfileData,
	IProfileData,
	loadProfileBundle,
	PROFILE_FRESH_MS,
	ProfileBundle,
	saveProfileBundle,
} from './profile_bundle';
import {useBattleLaunch} from '../battle/useBattleLaunch';
import CuberCardCanvas from './cuber_card/CuberCardCanvas';
import FavoriteSolves from './favorite_solves/FavoriteSolves';
import YearReviewEntry from '../year_review/YearReviewEntry';
import {captureCuberCard, shareOrDownloadCuberCard} from '../../util/cuber_card';
import {toastError, toastSuccess} from '../../util/toast';

const b = block('profile');

export async function prefetchProfileData(store, req) {
	const profileData = await getProfileData(req.params.username);
	return store.dispatch(setSsrValue(req.params.username, profileData));
}

// Social icon helper
function SocialIcons({ profile }: { profile: ProfileSchema }) {
	const links: { key: string; icon: React.ReactNode; href: string }[] = [];

	// safeExternalUrl: reject dangerous protocols like javascript:, data: (XSS protection)
	const youtubeHref = safeExternalUrl(profile.youtube_link);
	if (youtubeHref) {
		links.push({
			key: 'youtube',
			icon: <YoutubeLogo weight="fill" />,
			href: youtubeHref,
		});
	}
	const twitchHref = safeExternalUrl(profile.twitch_link);
	if (twitchHref) {
		links.push({
			key: 'twitch',
			icon: <TwitchLogo weight="fill" />,
			href: twitchHref,
		});
	}
	const twitterHref = safeExternalUrl(profile.twitter_link);
	if (twitterHref) {
		links.push({
			key: 'twitter',
			icon: (
				<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
					<path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
				</svg>
			),
			href: twitterHref,
		});
	}
	const redditHref = safeExternalUrl(profile.reddit_link);
	if (redditHref) {
		links.push({
			key: 'wca',
			icon: (
				<img
					src={resourceUri('/images/logos/wca_logo.svg')}
					alt="WCA"
					style={{ width: '14px', height: '14px' }}
				/>
			),
			href: redditHref,
		});
	}

	if (!links.length) return null;

	return (
		<div className={b('social-icons')}>
			{links.map((link) => (
				<a
					key={link.key}
					className={b('social-icon')}
					href={link.href}
					target="_blank"
					rel="noopener noreferrer"
				>
					{link.icon}
				</a>
			))}
		</div>
	);
}

export default function Profile() {
	const match = useRouteMatch() as any;
	// One instance per profile: moving from one user to another used to draw the first frame of
	// the new address with the previous user's page. A fresh instance starts from that user's
	// kept bundle (profile_bundle.ts) or the spinner.
	return (
		<OfflineGuard>
			<ProfileContent key={match?.params?.username} />
		</OfflineGuard>
	);
}

function ProfileContent() {
	const { t } = useTranslation();
	const dispatch = useDispatch();
	const match = useRouteMatch() as any;

	const matchUsername = match?.params?.username;

	const me = useMe();
	const mobileMode = useGeneral('mobile_mode');
	const zktBadge = useZktBadge();
	const battleLaunch = useBattleLaunch();
	const [ssrProfile] = useSsr<IProfileData>(matchUsername);
	// A profile seen earlier in this visit draws at once from the kept bundle (profile_bundle.ts).
	const initialBundle = cachedProfileBundle(matchUsername);
	// The server renders the profile it prefetched, so the page's text is in the HTML (the
	// profile is in the sitemap). Hydration starts from the same seed; the cards follow it.
	const ssrSeed = !initialBundle && ssrProfile?.user?.username === matchUsername ? ssrProfile : undefined;
	const [loading, setLoading] = useState(!initialBundle && !ssrSeed);
	// The profile did not come: the account is gone, or the request failed.
	const [failed, setFailed] = useState<'gone' | 'error' | null>(null);
	const [attempt, setAttempt] = useState(0);
	const [profileData, setProfileData] = useState<IProfileData>(initialBundle?.profileData ?? ssrSeed ?? null);
	// What the viewer clicked; null until they do. The tab actually shown is
	// derived from what is available (pickRecordsTab), so no loader has to pick it.
	const [recordsTab, setRecordsTab] = useState<RecordsTab | null>(null);
	const [wcaRecords, setWcaRecords] = useState<any[]>(initialBundle?.wcaRecords ?? []);
	const [wcaIntegration, setWcaIntegration] = useState<any>(initialBundle?.wcaIntegration ?? null);
	// The federation counterpart of wcaIntegration (profile_bundle.ts).
	const [zktProfile, setZktProfile] = useState<any>(initialBundle?.zktProfile ?? null);
	const [wcaResultsData, setWcaResultsData] = useState<any[]>(null);
	// undefined while loading, null when hidden, not linked or unavailable.
	const [zktResultsData, setZktResultsData] = useState<ZktResultsData | null | undefined>(initialBundle?.zktResultsData);
	const [fabOpen, setFabOpen] = useState(false);
	const [cuberCardOpen, setCuberCardOpen] = useState(false);
	const [cuberCardGenerating, setCuberCardGenerating] = useState(false);
	const cuberCardRef = useRef<HTMLDivElement>(null);

	const username = matchUsername;
	const user = profileData?.user;
	const profile = profileData?.profile;
	const headerImage = profileData?.headerImage;
	const pbs = profileData?.pbs;

	// A cover whose file does not load (a stale record, a storage miss) drew the browser's
	// broken-image glyph in an empty frame. Such a profile falls back to the no-cover
	// layout. The image can fail before hydration attaches onError, so mount checks it too.
	const [coverBroken, setCoverBroken] = useState(false);
	const coverImgRef = useRef<HTMLImageElement>(null);
	const coverPath = headerImage?.storage_path;
	useEffect(() => {
		setCoverBroken(false);
		const img = coverImgRef.current;
		if (img && img.complete && img.naturalWidth === 0) setCoverBroken(true);
	}, [coverPath]);
	const hasCover = !!headerImage && !coverBroken;

	function applyBundle(bundle: ProfileBundle) {
		setProfileData(bundle.profileData);
		setWcaRecords(bundle.wcaRecords);
		setWcaIntegration(bundle.wcaIntegration);
		setZktProfile(bundle.zktProfile);
		setZktResultsData(bundle.zktResultsData);
	}

	// One paint with everything in it. The page used to draw after the profile alone and then
	// push the WCA, ZKT and battle cards in from above as each answer came back.
	useEffect(() => {
		let alive = true;
		const cached = cachedProfileBundle(matchUsername);
		if (cached) {
			applyBundle(cached);
			setLoading(false);
			if (Date.now() - cached.at < PROFILE_FRESH_MS) return;
		}

		const seed = !cached && ssrProfile?.user?.username === matchUsername ? ssrProfile : undefined;
		if (!cached && !seed) setLoading(true);
		const viewer = {open: !!battleLaunch?.open, viewerId: me?.id || null};
		const {first, settled} = loadProfileBundle(matchUsername, viewer, seed);
		if (!cached) {
			first.then(
				(bundle) => {
					if (!alive) return;
					applyBundle(bundle);
					setLoading(false);
				},
				(error) => {
					if (!alive) return;
					const gone = (error?.graphQLErrors || []).some((e: any) => e?.extensions?.code === 'NOT_FOUND');
					setFailed(gone ? 'gone' : 'error');
					setLoading(false);
				}
			);
		}
		// The complete bundle: a refresh of a kept one, or the cards that missed the first paint.
		settled.then(
			(bundle) => {
				if (alive) applyBundle(bundle);
			},
			() => {}
		);
		return () => {
			alive = false;
		};
	}, [matchUsername, attempt]);

	function retry() {
		setFailed(null);
		setLoading(true);
		setAttempt(attempt + 1);
	}

	// What the page shows now is what the next visit starts from (a new cover).
	useEffect(() => {
		if (loading || profileData?.user?.username !== matchUsername) return;
		saveProfileBundle(matchUsername, {profileData, wcaRecords, wcaIntegration, zktProfile, zktResultsData});
	}, [loading, profileData, wcaRecords, wcaIntegration, zktProfile, zktResultsData]);

	// The WCA results tab, after the first paint: it is one tab's content, not the page's shape.
	const wcaResultsId =
		wcaIntegration?.wca_id && wcaIntegration.wca_show_results !== false ? wcaIntegration.wca_id : null;
	useEffect(() => {
		const kept = wcaResultsId ? cachedWcaResults(wcaResultsId) : undefined;
		setWcaResultsData(kept ?? null);
		if (!wcaResultsId || kept) return;
		let alive = true;
		fetchWcaResults(wcaResultsId).then((rows) => {
			if (alive) setWcaResultsData(rows);
		});
		return () => {
			alive = false;
		};
	}, [wcaResultsId]);

	// The view is counted from the browser, with the visitor's own session (the server skips
	// the owner). The profile query no longer counts it: on a full page load that query runs
	// in the SSR prefetch, without the visitor's cookie.
	useEffect(() => {
		if (!user?.username) return;
		gqlMutateTyped(RecordProfileViewDocument, {username: user.username}).catch(() => {});
	}, [user?.id]);

	async function uploadProfileHeader(variables) {
		const query = gql`
			mutation Mutate($file: Upload) {
				uploadProfileHeader(file: $file) {
					id
					storage_path
				}
			}
		`;

		const res = await gqlMutate<{ uploadProfileHeader: Image }>(query, variables);
		const storagePath = res.data.uploadProfileHeader.storage_path;

		const newProfileData = { ...profileData };
		newProfileData.headerImage = res.data.uploadProfileHeader;
		setProfileData(newProfileData);

		dispatch(getMe());

		return {
			storagePath,
		};
	}

	function openPublishSolves() {
		dispatch(
			openModal(<PublishSolves />, {
				title: t('profile.publish_pbs'),
				description: t('profile.publish_pbs_desc'),
				onComplete: () => window.location.reload(),
			})
		);
	}

	function shareProfile() {
		const url = `${getApiBase()}/user/${username}`;
		shareContent({
			title: `${username} - ZKT Timer`,
			text: t('profile.share_text', { username }) as string,
			url,
		});
	}

	function openPublishWcaRecords() {
		dispatch(
			openModal(<PublishWcaRecords />, {
				title: t('profile.wca_manage_data'),
				description: t('profile.wca_manage_data_desc'),
				hideCloseButton: true,
				onComplete: () => window.location.reload(),
			})
		);
	}

	function openManageZktData() {
		dispatch(
			openModal(<ManageZktData />, {
				title: t('profile.zkt_manage_data'),
				description: t('profile.zkt_manage_data_desc'),
				hideCloseButton: true,
				onComplete: () => window.location.reload(),
			})
		);
	}

	async function handleCreateCuberCard() {
		if (cuberCardGenerating) return;
		setCuberCardOpen(true);
		setCuberCardGenerating(true);
		try {
			// Small delay for hidden component to enter DOM + cubing-icon font to load
			await new Promise((r) => setTimeout(r, 100));
			if (!cuberCardRef.current) {
				throw new Error('Card ref not ready');
			}
			const dataUrl = await captureCuberCard(cuberCardRef.current);
			const safeName = (me?.username || 'cuber').replace(/[^a-zA-Z0-9-_]/g, '_');
			await shareOrDownloadCuberCard(dataUrl, `${safeName}-cuber-card.png`);
			toastSuccess(t('profile.cuber_card_ready'));
		} catch (err: any) {
			console.error('[CuberCard] generation failed', err);
			toastError(err?.message || t('profile.cuber_card_failed'));
		} finally {
			setCuberCardGenerating(false);
			setCuberCardOpen(false);
		}
	}

	let headerUrl = getStorageURL('storage/default_profile_background.jpeg');
	if (headerImage) {
		headerUrl = getStorageURL(headerImage.storage_path);
	}

	if (loading) {
		return (
			<div className={b({ loading })}>
				<LoadingIcon />
			</div>
		);
	}

	if (failed) {
		return (
			<div className={b({ failed: true })}>
				<p className={b('failed-text')}>
					{t(failed === 'gone' ? 'admin_users.manage_user.user_not_found' : 'trainer.sets.load_error')}
				</p>
				{failed === 'error' && <Button text={t('trainer.sets.retry')} onClick={retry} />}
				{mobileMode && <MobileNav />}
			</div>
		);
	}

	const pbBuckets = Object.keys(pbs);

	// One card per published record, not per bucket: a bucket holding both a
	// single and an average is two records, and the old `else if` drew only the
	// single — the average was published server-side but never shown.
	const pbCards = [];
	for (const key of pbBuckets) {
		const pb = pbs[key];

		if (pb.single) {
			const singleSolves: any[] = [pb.single.solve];
			pbCards.push(
				<PbCard key={pb.single.id} solves={singleSolves} topRecord={pb.single} user={user} />
			);
		}
		if (pb.average) {
			const avg = pb.average;
			const avgSolves: any[] = [avg.solve_1, avg.solve_2, avg.solve_3, avg.solve_4, avg.solve_5];
			pbCards.push(<PbCard key={avg.id} solves={avgSolves} topRecord={avg} user={user} />);
		}
	}

	const myProfile = user.id === me?.id;

	const wcaCards = wcaRecords.map((record: any) => (
		<WcaPbCard key={record.id} record={record} />
	));

	// ZKT competition bests. Null when the owner hid the section server-side, so
	// the tab simply does not appear for a viewer.
	const zktPbs: any[] = zktProfile?.zkt_personal_bests || [];
	const zktCards = zktPbs.map((pb: any) => <ZktPbCard key={pb.event_id} pb={pb} />);

	// Stats bar data
	const pbCount = pbCards.length;
	const wcaCount = wcaRecords.length;

	// Best world rank comes from the server (computed across all records,
	// independent of publish state and gated by wca_show_rank)
	const bestWorldRank: number | undefined = wcaIntegration?.best_world_rank ?? undefined;
	const bestWorldRankEvent: string | undefined = wcaIntegration?.best_world_rank_event ?? undefined;

	const hasResults = !!(wcaIntegration?.wca_id && wcaIntegration.wca_show_results !== false);
	// Only once it has rows: a hidden history, a federation that has not shipped
	// the endpoint yet and an empty career all come back without any.
	const hasZktResults = !!zktResultsData?.events?.some((ev) => ev.rows.length > 0);

	// Same order as the tab bar below; the first one is the default.
	const availableTabs: RecordsTab[] = [];
	if (pbCards.length > 0) availableTabs.push('pb');
	if (wcaCards.length > 0) availableTabs.push('wca');
	if (zktCards.length > 0) availableTabs.push('zkt');
	if (hasResults) availableTabs.push('results');
	if (hasZktResults) availableTabs.push('zkt_results');
	const activeTab = pickRecordsTab(recordsTab, availableTabs);

	let recordsSection = null;
	if (activeTab) {
		recordsSection = (
			<div className={b('records')}>
				<div className={b('records-tabs')}>
					{pbCards.length > 0 && (
						<button
							className={b('tab', { active: activeTab === 'pb' })}
							onClick={() => setRecordsTab('pb')}
						>
							{t(mobileMode ? 'profile.personal_records_short' : 'profile.personal_records')}
							<span className={b('tab-count')}>{pbCards.length}</span>
						</button>
					)}
					{wcaCards.length > 0 && (
						<button
							className={b('tab', { active: activeTab === 'wca' })}
							onClick={() => setRecordsTab('wca')}
						>
							<img
								src={resourceUri('/images/logos/wca_logo.svg')}
								alt="WCA"
								className={b('tab-wca-logo')}
							/>
							{t(mobileMode ? 'profile.wca_official_records_short' : 'profile.wca_official_records')}
							<span className={b('tab-count')}>{wcaCards.length}</span>
						</button>
					)}
					{zktCards.length > 0 && (
						<button
							className={b('tab', { active: activeTab === 'zkt' })}
							onClick={() => setRecordsTab('zkt')}
						>
							<img
								src={zktBadge}
								alt="ZKT"
								className={b('tab-wca-logo')}
							/>
							{t(mobileMode ? 'profile.zkt_records_short' : 'profile.zkt_official_records')}
							<span className={b('tab-count')}>{zktCards.length}</span>
						</button>
					)}
					{hasResults && (
						<button
							className={b('tab', { active: activeTab === 'results' })}
							onClick={() => setRecordsTab('results')}
						>
							{/* Both histories share the short label "Results" on mobile, so the
							    federation mark is what tells them apart. */}
							<img
								src={resourceUri('/images/logos/wca_logo.svg')}
								alt="WCA"
								className={b('tab-wca-logo')}
							/>
							{t(mobileMode ? 'profile.wca_results_tab_short' : 'profile.wca_results_tab')}
						</button>
					)}
					{hasZktResults && (
						<button
							className={b('tab', { active: activeTab === 'zkt_results' })}
							onClick={() => setRecordsTab('zkt_results')}
						>
							<img
								src={zktBadge}
								alt="ZKT"
								className={b('tab-wca-logo')}
							/>
							{t(mobileMode ? 'profile.zkt_results_tab_short' : 'profile.zkt_results_tab')}
						</button>
					)}
				</div>
				<div className={b('records-content')}>
					{activeTab === 'pb' && (
						<div className={b('pbs')}>{pbCards}</div>
					)}
					{activeTab === 'wca' && (
						<div className={b('pbs')}>{wcaCards}</div>
					)}
					{activeTab === 'zkt' && (
						<div className={b('pbs')}>{zktCards}</div>
					)}
					{activeTab === 'results' && wcaIntegration?.wca_id && (
						<WcaResults wcaId={wcaIntegration.wca_id} data={wcaResultsData} />
					)}
					{activeTab === 'zkt_results' && (
						<ZktResults data={zktResultsData} />
					)}
				</div>
			</div>
		);
	}

	// Desktop publish buttons
	let desktopPublishButtons = null;
	if (myProfile && !mobileMode) {
		desktopPublishButtons = (
			<div className={b('publish-buttons')}>
				<Button
					primary
					icon={<Plus weight="bold" />}
					text={t('profile.publish_pbs')}
					onClick={openPublishSolves}
					small
				/>
				{/* Both data panels are offered only once that account is linked: an
				    unlinked panel only failed on every switch. Linking itself is the
				    WCA button in the identity block. */}
				{wcaIntegration && (
					<Button
						primary
						icon={<Plus weight="bold" />}
						text={t('profile.wca_manage_data')}
						onClick={openPublishWcaRecords}
						small
					/>
				)}
				{zktProfile && (
					<Button
						primary
						icon={<Plus weight="bold" />}
						text={t('profile.zkt_manage_data')}
						onClick={openManageZktData}
						small
					/>
				)}
				<Button
					primary
					icon={<ShareNetwork weight="bold" />}
					text={cuberCardGenerating ? t('profile.cuber_card_generating') : t('profile.create_cuber_card')}
					onClick={handleCreateCuberCard}
					disabled={cuberCardGenerating}
					small
				/>
			</div>
		);
	}

	// Mobile FAB
	let fab = null;
	if (myProfile && mobileMode) {
		fab = (
			<div className={b('fab-wrapper')}>
				{fabOpen && (
					<div className={b('fab-menu')}>
						<button className={b('fab-item')} onClick={() => { openPublishSolves(); setFabOpen(false); }}>
							{t('profile.publish_pbs')}
						</button>
						{wcaIntegration && (
							<button className={b('fab-item')} onClick={() => { openPublishWcaRecords(); setFabOpen(false); }}>
								{t('profile.wca_manage_data')}
							</button>
						)}
						{zktProfile && (
							<button className={b('fab-item')} onClick={() => { openManageZktData(); setFabOpen(false); }}>
								{t('profile.zkt_manage_data')}
							</button>
						)}
						<button
							className={b('fab-item')}
							onClick={() => { handleCreateCuberCard(); setFabOpen(false); }}
							disabled={cuberCardGenerating}
						>
							{cuberCardGenerating ? t('profile.cuber_card_generating') : t('profile.create_cuber_card')}
						</button>
					</div>
				)}
				<button
					className={b('fab', { open: fabOpen })}
					onClick={() => setFabOpen(!fabOpen)}
				>
					<Plus weight="bold" />
				</button>
			</div>
		);
	}

	return (
		<div className={b('wrapper', { standalone: !me, mobile: mobileMode })}>
			<Header
				path={`/user/${username}`}
				title={t('seo.user_profile_title', { username: user.username })}
				description={t('seo.user_profile_description', { username: user.username })}
			/>
			<h1 className="sr-only">{t('seo.user_profile_title', { username: user.username })}</h1>
			<div className={b({ me: myProfile })}>
				{/* Banner — show only if header image exists and on desktop */}
				{hasCover && !mobileMode && (
					<div className={b('banner')}>
						{myProfile && <UploadCover upload={uploadProfileHeader} />}
						<img ref={coverImgRef} src={headerUrl} alt="" onError={() => setCoverBroken(true)} />
						<div className={b('banner-gradient')} />
					</div>
				)}

				{/* Identity Block — if no banner use centered layout */}
				{hasCover && !mobileMode ? (
					<div className={b('identity')}>
						<div className={b('identity-pfp')}>
							<PFP profile={profile} allowChange={myProfile} />
						</div>
						<div className={b('identity-info')}>
							<div className={b('identity-top')}>
								<div className={b('identity-name')}>
									<h2>
										{user.username}
										{user.verified && <CircleWavyCheck weight="fill" />}
									</h2>
									{(user as any).admin && <span className={b('role-badge', { admin: true })}>Admin</span>}
									{(user as any).mod && !(user as any).admin && <span className={b('role-badge', { mod: true })}>Mod</span>}
								</div>
								<div className={b('identity-actions')}>
									<WCA myProfile={myProfile} user={user} />
									<button className={b('share-btn')} onClick={shareProfile} aria-label="Share profile">
										<ShareNetwork weight="bold" />
									</button>
									<AvatarDropdown user={user as any} />
								</div>
							</div>
							<SocialIcons profile={profile} />
						</div>
					</div>
				) : (
					<>
						{/* On mobile, AvatarDropdown is in the top right corner */}
						{mobileMode && (
							<div className={b('corner-dropdown')}>
								<AvatarDropdown user={user as any} />
							</div>
						)}
						<div className={b('identity', { centered: true })}>
							<div className={b('identity-pfp')}>
								<PFP profile={profile} allowChange={myProfile} />
							</div>
							<div className={b('identity-name', { spaced: true })}>
								<h2>
									{user.username}
									{user.verified && <CircleWavyCheck weight="fill" />}
								</h2>
								{(user as any).admin && <span className={b('role-badge', { admin: true })}>Admin</span>}
								{(user as any).mod && !(user as any).admin && <span className={b('role-badge', { mod: true })}>Mod</span>}
							</div>
							<SocialIcons profile={profile} />
							<div className={b('identity-actions', { centered: true })}>
								<WCA myProfile={myProfile} user={user} />
								<button className={b('share-btn')} onClick={shareProfile} aria-label="Share profile">
									<ShareNetwork weight="bold" />
								</button>
								{mobileMode && <MobileNav />}
								{!mobileMode && <AvatarDropdown user={user as any} />}
							</div>
						</div>
					</>
				)}

				{/* Content */}
				<div className={b('content')}>
					{/* Desktop publish buttons */}
					{desktopPublishButtons}

					{/* The year in review, on your own profile during its season */}
					{myProfile && <YearReviewEntry />}

					{/* Bio Card — at the top, hidden if empty (or a junk "undefined" row) */}
					{meaningfulBio(profile.bio) && <About profile={profile} />}

					{/* WCA Summary Card */}
					{wcaIntegration && (
						<WcaSummary
							integration={wcaIntegration}
							bestWorldRank={bestWorldRank}
							bestWorldRankEvent={bestWorldRankEvent}
						/>
					)}

					{/* ZKT Summary Card — same shape, other federation */}
					{zktProfile && <ZktSummary profile={zktProfile} />}

					{/* Online Battle: rating and place, and on someone else's profile "Challenge" */}
					{user.id && (
						<BattleProfileCard
							userId={user.id}
							username={user.username}
							avatar={profile?.pfp_image?.storage_path || null}
						/>
					)}

					{/* Stats Bar */}
					<div className={b('stats-bar', { mobile: mobileMode })}>
						<div className={b('stat-item')}>
							<span className={b('stat-value')}>{pbCount}</span>
							<span className={b('stat-label')}>PBs</span>
						</div>
						<div className={b('stat-item')}>
							<span className={b('stat-value')}>{wcaCount}</span>
							<span className={b('stat-label')}>WCA</span>
						</div>
						<div className={b('stat-item')}>
							<span className={b('stat-value')}>{profile.three_method || '-'}</span>
							<span className={b('stat-label')}>{t('profile.method_3x3')}</span>
						</div>
						<div className={b('stat-item')}>
							<span className={b('stat-value')}>{profile.three_goal || '-'}</span>
							<span className={b('stat-label')}>{t('profile.goal_3x3')}</span>
						</div>
					</div>

					{/* The solves the member chose to show; nothing here until they choose */}
					<FavoriteSolves own={myProfile} solves={profile.favorite_solves as any[]} />

					{/* Records */}
					{recordsSection}
				</div>
			</div>

			{/* Mobile FAB */}
			{fab}

			{/* Hidden Cuber Card snapshot source — only in DOM during generation */}
			{cuberCardOpen && me && (
				<div
					ref={cuberCardRef}
					style={{
						position: 'absolute',
						left: '-9999px',
						top: 0,
						width: '1080px',
						height: '1080px',
						pointerEvents: 'none',
					}}
					aria-hidden="true"
				>
					<CuberCardCanvas
						user={{
							username: me.username,
							first_name: me.first_name,
							last_name: me.last_name,
							profile: profile as any,
						}}
						integration={wcaIntegration}
						records={wcaRecords}
						zktProfile={zktProfile}
					/>
				</div>
			)}
		</div>
	);
}
