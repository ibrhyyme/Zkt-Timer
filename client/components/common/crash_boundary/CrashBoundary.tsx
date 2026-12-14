import React from 'react';
import i18n from '../../../i18n/i18n';
import block from '../../../styles/bem';
import {reportClientError} from '../../../util/crash/report';
import './CrashBoundary.scss';

const b = block('crash-fallback');

interface State {
	failed: boolean;
}

/**
 * Root error boundary (client/components/App.tsx). Without it one render or effect error
 * unmounts the whole React root and leaves an empty page. It sits outside every provider
 * (Apollo, Redux, Router), so the fallback uses none of them: plain markup, i18next
 * directly and a reload button. Renders nothing of its own while healthy, so the server
 * markup still hydrates unchanged.
 */
export default class CrashBoundary extends React.Component<{children: React.ReactNode}, State> {
	state: State = {failed: false};

	static getDerivedStateFromError(): State {
		return {failed: true};
	}

	componentDidCatch(error: unknown, info: React.ErrorInfo) {
		reportClientError('boundary', error, info?.componentStack);
		// The boot cover of the native shell would otherwise hide the fallback.
		document.getElementById('boot-cover')?.remove();
	}

	render() {
		if (!this.state.failed) return this.props.children;
		return (
			<div className={b()} role="alert">
				<h1 className={b('title')}>{i18n.t('crash_fallback.title')}</h1>
				<p className={b('text')}>{i18n.t('crash_fallback.text')}</p>
				<button type="button" className={b('reload')} onClick={() => window.location.reload()}>
					{i18n.t('crash_fallback.reload')}
				</button>
			</div>
		);
	}
}
