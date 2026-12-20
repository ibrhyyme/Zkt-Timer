import React, { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { resourceUri } from '../../../util/storage';
import block from '../../../styles/bem';
import {timerPath} from '../../../util/timer_path';

const b = block('zkt-auth');

export type AuthMode =
	| 'login'
	| 'signup'
	| 'wca-callback'
	| 'wca-conflict'
	| 'zkt-callback'
	| 'zkt-conflict'
	| 'email-taken'
	| 'auth-failure'
	| 'legacy';

interface Props {
	mode: AuthMode;
	setMode: (mode: AuthMode) => void;
	children: ReactNode;
}

export default function AuthCard({ mode, setMode, children }: Props) {
	const { t } = useTranslation();

	const showTabs = mode === 'login' || mode === 'signup';

	return (
		<div className={b('card')}>
			<div className={b('logo-container')}>
				<img
					src={resourceUri('/images/zkt-logo.png?v=2')}
					alt="Zeka Küpü Türkiye"
					className={b('logo')}
				/>
			</div>

			{showTabs && (
				<div className={b('tabs-underline')}>
					<button
						type="button"
						className={b('tab-underline', { active: mode === 'login' })}
						onClick={() => setMode('login')}
					>
						{t('login_wrapper.login')}
					</button>
					<button
						type="button"
						className={b('tab-underline', { active: mode === 'signup' })}
						onClick={() => setMode('signup')}
					>
						{t('login_wrapper.signup')}
					</button>
				</div>
			)}

			<div className={b('mode-stage')}>
				<div key={mode} className={b('mode-pane')}>
					{children}
				</div>
			</div>

			{/* Only on the two entry modes, never mid-flow (a WCA callback or a
			    conflict pane is a step the visitor has to finish). The timer does not
			    require an account, so someone who landed here by accident is offered
			    the way out rather than a dead end. */}
			{showTabs && (
				<div className={b('escape-links')}>
					<Link to={timerPath()}>{t('login.try_without_account')}</Link>
					<span aria-hidden="true">·</span>
					<Link to="/help">{t('login.help')}</Link>
				</div>
			)}
		</div>
	);
}
