import React, {useEffect, useState} from 'react';
import {Crown} from 'phosphor-react';
import {useTranslation} from 'react-i18next';
import {useDispatch} from 'react-redux';
import {useLocation} from 'react-router-dom';
import {SocialProvider} from '../../../shared/social_auth';
import {redeemPath} from '../../../shared/promo_code';
import {getMe} from '../../actions/account';
import block from '../../styles/bem';
import {useMe} from '../../util/hooks/useMe';
import {isNetworkError} from '../../util/network-error';
import {clearPendingPromo, promoCodeFromSearch, readPendingPromo, savePendingPromo} from '../../util/pending_promo';
import {toastError} from '../../util/toast';
import {gqlMutate} from '../api';
import Button from '../common/button/Button';
import PageTitle from '../common/page_title/PageTitle';
import SocialSection from '../login/zkt_auth/SocialSection';
import WcaSection from '../login/zkt_auth/WcaSection';
import {socialErrorKey} from '../login/social/social-flow';
import {useSocialLoginVisible} from '../login/social/useSocialLoginVisible';
import {promoErrorKey, REDEEM_PROMO} from '../pro_page/redeem_promo';
import '../login/zkt_auth/zkt_auth.scss';
import './RedeemPage.scss';

const b = block('redeem-page');

/**
 * Where the QR on a printed code leads. Signed in: one tap turns the code into Pro.
 * Signed out: the ways to sign up, with the code kept on the device until the member is
 * back (useRedeemReturn). Never redeems on its own: the phone may be signed in as
 * somebody else.
 */
export default function RedeemPage() {
	const {t, i18n} = useTranslation();
	const dispatch = useDispatch();
	const location = useLocation();
	const me = useMe();
	const appleVisible = useSocialLoginVisible('apple');
	const googleVisible = useSocialLoginVisible('google');
	const [code, setCode] = useState(() => promoCodeFromSearch(location.search) || readPendingPromo() || '');
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [done, setDone] = useState<{type: string; expiresAt: string | null} | null>(null);

	// Signed out, a typed code is kept like a scanned one. Signed in, it has arrived.
	useEffect(() => {
		if (me) clearPendingPromo();
		else savePendingPromo(code);
	}, [me?.id, code]);

	async function redeem(e: React.FormEvent) {
		e.preventDefault();
		if (busy || !code.trim()) return;
		setBusy(true);
		setError(null);
		try {
			const res = await gqlMutate(REDEEM_PROMO, {code: code.trim()});
			const data = res?.data?.redeemPromoCode;
			setDone({type: data.membership_type === 'premium' ? 'Premium' : 'Pro', expiresAt: data.expires_at ?? null});
			// The rest of the app learns about Pro from the account itself.
			Promise.resolve(dispatch(getMe() as any)).catch(() => {});
		} catch (err) {
			setError(t(isNetworkError(err) ? 'redeem_page.error_network' : promoErrorKey(err)));
		} finally {
			setBusy(false);
		}
	}

	if (done) {
		const date =
			done.expiresAt &&
			new Date(done.expiresAt).toLocaleDateString(i18n.language, {day: 'numeric', month: 'long', year: 'numeric'});
		return (
			<div className={b()}>
				<PageTitle pageName={t('redeem_page.title')} />
				<div className={b('card')} role="status">
					<Crown className={b('crown')} weight="fill" size={40} />
					<h2 className={b('heading')}>{t('pro_page.promo.success_title')}</h2>
					<p className={b('text')}>
						{date
							? t('pro_page.promo.success_until', {type: done.type, date})
							: t('pro_page.promo.success_forever', {type: done.type})}
					</p>
					<p className={b('text')}>{t('redeem_page.follow_hint')}</p>
					<div className={b('actions')}>
						<Button primary large fullWidth noMargin text={t('redeem_page.see_competitions')} to="/competitions" />
					</div>
				</div>
			</div>
		);
	}

	const input = (
		<input
			className={b('code')}
			value={code}
			onChange={(e) => {
				setCode(e.target.value);
				setError(null);
			}}
			placeholder={t('pro_page.promo.placeholder')}
			aria-label={t('pro_page.promo.placeholder')}
			autoCapitalize="characters"
			autoComplete="off"
			spellCheck={false}
			maxLength={40}
		/>
	);

	if (me) {
		return (
			<div className={b()}>
				<PageTitle pageName={t('redeem_page.title')} />
				<form className={b('card')} onSubmit={redeem}>
					<h2 className={b('heading')}>{t('redeem_page.member_heading')}</h2>
					<p className={b('text')}>{t('redeem_page.member_text', {username: me.username})}</p>
					{input}
					{error && (
						<p className={b('error')} role="alert">
							{error}
						</p>
					)}
					<div className={b('actions')}>
						<Button
							primary
							large
							fullWidth
							noMargin
							type="submit"
							text={t('redeem_page.activate')}
							loading={busy}
							disabled={busy || !code.trim()}
						/>
					</div>
				</form>
			</div>
		);
	}

	const here = code.trim() ? redeemPath(code.trim()) : location.pathname;
	const authLink = (path: string) => `${path}?redirect=${encodeURIComponent(here)}`;
	const providers: SocialProvider[] = [
		...(appleVisible ? (['apple'] as const) : []),
		...(googleVisible ? (['google'] as const) : []),
	];

	return (
		<div className={b()}>
			<PageTitle pageName={t('redeem_page.title')} />
			<div className={b('card')}>
				<h2 className={b('heading')}>{t('redeem_page.guest_heading')}</h2>
				<p className={b('text')}>{t('redeem_page.guest_text')}</p>
				{input}
				<div className={b('providers')}>
					<SocialSection
						providers={providers}
						mode="signup"
						redirectTo={here}
						onFailure={(failure) => toastError(t(socialErrorKey(failure)))}
					/>
					<WcaSection mode="signup" redirectTo={here} />
				</div>
				<div className={b('links')}>
					<a href={authLink('/signup')}>{t('zkt_auth.other_ways')}</a>
					<a href={authLink('/login')}>{t('signup.has_account')}</a>
				</div>
			</div>
		</div>
	);
}
