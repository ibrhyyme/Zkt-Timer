import React, {useEffect, useRef, useState} from 'react';
import {Trans, useTranslation} from 'react-i18next';
import {Link} from 'react-router-dom';
import {ArrowRight} from 'phosphor-react';
import {CompleteSocialSignupDocument} from '../../../@types/generated/graphql';
import {gqlMutateTyped} from '../../api';
import block from '../../../styles/bem';
import {clearPendingSignupToken, readPendingSignupToken} from '../../../util/auth/pending-signup';
import {getGqlErrorMessage} from '../../../util/gql-error';
import SocialLogo from '../social/SocialLogo';
import {SOCIAL_PROVIDER_NAME, SocialSignupParams, readSocialSignupParams} from '../social/social-flow';
import {takeLoginRedirect} from '../../../util/auth/login';

// The one screen a first Google or Apple sign-in shows (owner, 2026-12-11): the
// username prefilled from the provider's name, the single consent box, "Devam".
// Name and email never travel in the URL; the server reads them from the pending
// token (httpOnly cookie on the web, sessionStorage in the app).
//
// Renders inside the .zt-zkt-auth scope as a ZktAuthScene legacyChild.
const b = block('zkt-auth');

const USERNAME_PATTERN = /^[a-zA-Z0-9_]+$/;
// Log in first, then land where the provider can be linked.
const LINK_AFTER_LOGIN = `/login?redirect=${encodeURIComponent('/account/linked-accounts')}`;

export default function SocialSignup() {
	const {t} = useTranslation();
	// Read after mount: the server render has no URL to parse, and the first client
	// frame has to match it.
	const [params, setParams] = useState<SocialSignupParams | null | undefined>(undefined);
	const [username, setUsername] = useState('');
	const [agreed, setAgreed] = useState(false);
	const [error, setError] = useState('');
	const [shake, setShake] = useState(false);
	const [loading, setLoading] = useState(false);
	const shakeTimer = useRef<number | null>(null);

	useEffect(() => {
		const parsed = readSocialSignupParams(window.location.search);
		setParams(parsed);
		if (parsed) setUsername(parsed.username);
		return () => {
			if (shakeTimer.current !== null) window.clearTimeout(shakeTimer.current);
		};
	}, []);

	// Drop the class before re-applying so a second error replays the animation.
	function flashError(msg: string) {
		setError(msg);
		setShake(false);
		if (shakeTimer.current !== null) window.clearTimeout(shakeTimer.current);
		requestAnimationFrame(() => setShake(true));
		shakeTimer.current = window.setTimeout(() => setShake(false), 500);
	}

	async function handleSubmit(e: React.FormEvent) {
		e.preventDefault();
		if (loading) return;
		setError('');

		const trimmed = username.trim();
		if (trimmed.length < 2) {
			flashError(t('zkt_signup.username_too_short'));
			return;
		}
		if (trimmed.length > 18) {
			flashError(t('zkt_signup.username_too_long'));
			return;
		}
		if (!USERNAME_PATTERN.test(trimmed)) {
			flashError(t('zkt_signup.username_invalid'));
			return;
		}
		if (!agreed) {
			flashError(t('signup.consent_required'));
			return;
		}

		setLoading(true);
		try {
			await gqlMutateTyped(CompleteSocialSignupDocument, {
				username: trimmed,
				acceptedTerms: agreed,
				pendingToken: readPendingSignupToken('social'),
			});
			clearPendingSignupToken('social');
			localStorage.setItem('zkt_has_auth', 'true');
			window.location.href = takeLoginRedirect();
		} catch (err: any) {
			setLoading(false);
			flashError(getGqlErrorMessage(err, t, 'social_login.session_expired'));
		}
	}

	if (params === undefined) return null;

	if (params === null) {
		return (
			<div className={b('form')}>
				<div className={b('banner')}>
					<span className={b('banner-dot')} />
					{t('social_login.session_expired')}
				</div>
				<button
					type="button"
					className={b('btn', {primary: true})}
					onClick={() => {
						window.location.href = '/login';
					}}
				>
					{t('auth_failure.retry_button')}
				</button>
			</div>
		);
	}

	const providerName = SOCIAL_PROVIDER_NAME[params.provider];

	return (
		<form className={`${b('form')} ${shake ? b('legacy-shake') : ''}`} onSubmit={handleSubmit}>
			<div className={b('social-signup-mark')}>
				<SocialLogo provider={params.provider} size={32} />
			</div>
			<p className={b('subtitle')}>{t('social_login.signup_description', {provider: providerName})}</p>

			{error && (
				<div className={b('banner')}>
					<span className={b('banner-dot')} />
					{error}
				</div>
			)}

			<div className={b('field')}>
				<label htmlFor="social-username" className={b('field-label')}>
					{t('zkt_signup.username_label')}
				</label>
				<input
					id="social-username"
					className={b('input', {filled: !!username})}
					type="text"
					autoComplete="username"
					autoCapitalize="none"
					autoCorrect="off"
					spellCheck={false}
					maxLength={18}
					value={username}
					onChange={(e) => setUsername(e.target.value)}
				/>
			</div>

			<label className={b('consent')}>
				<input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
				<span>
					<Trans
						i18nKey="signup.consent_label"
						components={{
							priv: <Link to="/privacy" target="_blank" rel="noopener noreferrer" />,
							terms: <Link to="/terms" target="_blank" rel="noopener noreferrer" />,
						}}
					/>
				</span>
			</label>

			<button type="submit" className={b('btn', {primary: true})} disabled={loading || !username.trim()}>
				{loading ? (
					<span className={b('btn-spinner')} />
				) : (
					<>
						{t('social_login.signup_submit')}
						<ArrowRight size={18} weight="bold" />
					</>
				)}
			</button>

			{/* Apple "Hide my email" gives a relay address, so an existing member is not
			    matched by email and would open a second account without their Pro. */}
			{params.isPrivateRelay && (
				<p className={b('social-signup-note')}>
					<Trans
						i18nKey="social_login.relay_existing_account"
						components={{login: <Link to={LINK_AFTER_LOGIN} className={b('link')} />}}
					/>
				</p>
			)}
		</form>
	);
}
