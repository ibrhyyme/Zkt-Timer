import React, {useEffect, useState} from 'react';
import {useTranslation} from 'react-i18next';
import {useLocation} from 'react-router-dom';
import block from '../../../styles/bem';
import {SocialProvider} from '../../../../shared/social_auth';
import {CompetitionCalendarMeta, fetchCompetitionCalendarMeta} from '../../../util/native-calendar';
import {toastError} from '../../../util/toast';
import SocialSection from '../../login/zkt_auth/SocialSection';
import WcaSection from '../../login/zkt_auth/WcaSection';
import ZktSection from '../../login/zkt_auth/ZktSection';
import {useSocialLoginVisible} from '../../login/social/useSocialLoginVisible';
import {socialErrorKey} from '../../login/social/social-flow';
import {formatDateRange, I18N_LOCALE_MAP} from './shared';
import '../../login/zkt_auth/zkt_auth.scss';
import './CompetitionAccountGate.scss';

const b = block('competition-account-gate');

interface Props {
	competitionId: string;
}

/**
 * What a signed-out visitor sees on a competition page. Groups, assignments and
 * live results stay behind an account; the gate names the competition they came
 * for (already public on WCA and ZKT) and offers the sign-up buttons right here.
 */
export default function CompetitionAccountGate({competitionId}: Props) {
	const {t, i18n} = useTranslation();
	const location = useLocation();
	const appleVisible = useSocialLoginVisible('apple');
	const googleVisible = useSocialLoginVisible('google');
	// undefined while loading, null when the name could not be read.
	const [meta, setMeta] = useState<CompetitionCalendarMeta | null | undefined>(undefined);

	useEffect(() => {
		let cancelled = false;
		setMeta(undefined);
		fetchCompetitionCalendarMeta(competitionId, i18n.language).then((result) => {
			if (!cancelled) setMeta(result);
		});
		return () => {
			cancelled = true;
		};
	}, [competitionId, i18n.language]);

	const here = location.pathname + location.search;
	const authLink = (path: string) => `${path}?redirect=${encodeURIComponent(here)}`;
	const providers: SocialProvider[] = [
		...(appleVisible ? (['apple'] as const) : []),
		...(googleVisible ? (['google'] as const) : []),
	];
	const locale = I18N_LOCALE_MAP[i18n.language] || i18n.language;

	return (
		<div className={b()}>
			<div className={b('card')}>
				<h2 className={b('title')}>
					{meta === undefined ? '\u00a0' : meta?.title || t('account_required.title')}
				</h2>
				<p className={b('facts')}>
					{meta ? formatDateRange(meta.startDate, meta.endDate, locale) : '\u00a0'}
					{meta?.competitorLimit
						? ` · ${t('account_required.competitor_limit', {limit: meta.competitorLimit})}`
						: ''}
				</p>
				<p className={b('description')}>{t('account_required.competition_detail')}</p>
				<div className={b('providers')}>
					{competitionId.startsWith('zkt-') ? (
						<ZktSection mode="signup" redirectTo={here} />
					) : (
						<WcaSection mode="signup" redirectTo={here} />
					)}
					<SocialSection
						providers={providers}
						mode="signup"
						redirectTo={here}
						onFailure={(code) => toastError(t(socialErrorKey(code)))}
					/>
				</div>
				<div className={b('links')}>
					<a href={authLink('/signup')}>{t('zkt_auth.other_ways')}</a>
					<a href={authLink('/login')}>{t('signup.has_account')}</a>
				</div>
			</div>
		</div>
	);
}
