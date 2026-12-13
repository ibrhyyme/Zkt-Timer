import React, {useState, useEffect} from 'react';
import {useTranslation} from 'react-i18next';
import {useQuery} from '@apollo/client';
import gql from 'graphql-tag';
import {gqlMutate} from '../../api';
import Button from '../../common/button/Button';
import block from '../../../styles/bem';
import '../site_config/SiteConfigPanel.scss';

// Same look as Site Settings: these tools used to live at the bottom of that page.
const b = block('site-config-panel');

const BACKFILL_WCA_IDS = gql`mutation { backfillWcaIds { total filled tokenFailed revoked noWcaId rateLimited error recordsTotal recordsFilled recordsError } }`;
const BACKFILL_ZKT_IDS = gql`mutation { backfillZktIds { total filled stillNull conflict error } }`;
const REINDEX_STATUS_FIELDS = 'totalCandidates processed filled skippedNoTurns downgraded error methodChanged running startedAt finishedAt';
const REINDEX_METHOD_STEPS = gql`mutation { reindexSmartCubeMethodSteps { ${REINDEX_STATUS_FIELDS} } }`;
const REINDEX_METHOD_STEPS_STATUS = gql`query { methodStepsReindexStatus { ${REINDEX_STATUS_FIELDS} } }`;
const WCA_STATS = gql`query { wcaStats { totalUsers wcaConnected wcaWithId wcaWithoutId wcaWithoutUserId wcaRevoked wcaBackfillPending zktConnected zktWithId zktWithoutId zktRevoked bothConnected } }`;

type T = (key: string, opts?: Record<string, unknown>) => string;

/** Joins the non-zero parts of a job result into one line. */
function summarize(t: T, parts: Array<[string, number, Record<string, unknown>?]>, head: string): string {
	const out = [head];
	for (const [key, n, extra] of parts) {
		if (n > 0) out.push(t(`admin_tools.${key}`, {n, ...extra}));
	}
	return out.join(' | ');
}

// The reindex runs as a background job; this is what the page shows of it.
function describeReindex(t: T, r: any): string {
	if (!r) return '';
	const progress = t('admin_tools.res_processed', {done: r.processed, total: r.totalCandidates || '?'});
	if (r.running) return t('admin_tools.res_running', {progress});
	const line = summarize(
		t,
		[
			['ri_filled', r.filled],
			['ri_method', r.methodChanged],
			['ri_skipped', r.skippedNoTurns],
			['ri_downgraded', r.downgraded],
			['res_errors', r.error],
		],
		progress
	);
	return r.finishedAt
		? `${line} | ${t('admin_tools.ri_finished', {when: new Date(r.finishedAt).toLocaleString()})}`
		: line;
}

interface WcaStats {
	totalUsers: number;
	wcaConnected: number;
	wcaWithId: number;
	wcaWithoutId: number;
	wcaWithoutUserId: number;
	wcaRevoked: number;
	wcaBackfillPending: number;
	zktConnected: number;
	zktWithId: number;
	zktWithoutId: number;
	zktRevoked: number;
	bothConnected: number;
}

/** A tool row: what it does, a run button, and the last result under it. */
function ToolRow(props: {
	label: string;
	desc: string;
	busy: boolean;
	result: string | null;
	onRun: () => void;
}) {
	const {t} = useTranslation();
	const {label, desc, busy, result, onRun} = props;
	return (
		<>
			<div className={b('row')}>
				<div className={b('row-text')}>
					<div className={b('row-label')}>{label}</div>
					<div className={b('row-desc')}>{desc}</div>
				</div>
				<Button small primary text={busy ? t('admin_tools.running') : t('admin_tools.run')} disabled={busy} onClick={onRun} />
			</div>
			{result && <div className={b('result')}>{result}</div>}
		</>
	);
}

export default function AdminTools() {
	const {t} = useTranslation();

	const {data: statsData, refetch: refetchStats, loading: statsLoading} = useQuery<{wcaStats: WcaStats}>(WCA_STATS, {
		fetchPolicy: 'no-cache',
	});
	const stats = statsData?.wcaStats;

	const [wcaBusy, setWcaBusy] = useState(false);
	const [wcaResult, setWcaResult] = useState<string | null>(null);
	const [zktBusy, setZktBusy] = useState(false);
	const [zktResult, setZktResult] = useState<string | null>(null);

	const [reindexBusy, setReindexBusy] = useState(false);
	const [reindexResult, setReindexResult] = useState<string | null>(null);
	// Polled only while a run is in progress; the first read on mount also shows the last
	// run's result, or a run started from another tab or by another admin.
	const [reindexPolling, setReindexPolling] = useState(false);
	const {data: reindexStatusData} = useQuery(REINDEX_METHOD_STEPS_STATUS, {
		pollInterval: reindexPolling ? 3000 : 0,
		fetchPolicy: 'no-cache',
	});
	const reindexStatus = reindexStatusData?.methodStepsReindexStatus;
	const reindexRunning = Boolean(reindexStatus?.running);
	useEffect(() => {
		if (!reindexStatus) return;
		setReindexPolling(reindexStatus.running);
		setReindexResult(describeReindex(t, reindexStatus));
	}, [reindexStatus, t]);

	function failure(err: unknown) {
		return t('admin_tools.error', {message: (err as any)?.message ?? ''});
	}

	async function runWcaBackfill() {
		setWcaBusy(true);
		setWcaResult(null);
		try {
			const res = await gqlMutate(BACKFILL_WCA_IDS);
			const r = res?.data?.backfillWcaIds;
			setWcaResult(
				r
					? summarize(
							t,
							[
								['wca_filled', r.filled],
								['wca_newcomer', r.noWcaId],
								['wca_token', r.tokenFailed],
								['wca_revoked', r.revoked],
								['wca_rate', r.rateLimited],
								['res_errors', r.error],
								['wca_record_errors', r.recordsError],
							],
							`${t('admin_tools.res_processed', {done: r.filled + r.noWcaId, total: r.total})} | ${t(
								'admin_tools.wca_records',
								{filled: r.recordsFilled, total: r.recordsTotal}
							)}`
						)
					: t('admin_tools.no_result')
			);
			refetchStats();
		} catch (err) {
			setWcaResult(failure(err));
		} finally {
			setWcaBusy(false);
		}
	}

	async function runZktBackfill() {
		setZktBusy(true);
		setZktResult(null);
		try {
			const res = await gqlMutate(BACKFILL_ZKT_IDS);
			const r = res?.data?.backfillZktIds;
			setZktResult(
				r
					? summarize(
							t,
							[
								['zkt_filled', r.filled],
								['zkt_still', r.stillNull],
								['zkt_conflict', r.conflict],
								['res_errors', r.error],
							],
							t('admin_tools.zkt_scanned', {n: r.total})
						)
					: t('admin_tools.no_result')
			);
			refetchStats();
		} catch (err) {
			setZktResult(failure(err));
		} finally {
			setZktBusy(false);
		}
	}

	async function runReindex() {
		if (!window.confirm(t('admin_tools.method_steps_confirm'))) return;
		setReindexBusy(true);
		setReindexResult(null);
		try {
			// Returns at once: the job runs on the server and is polled above.
			// If one is already running, this returns that run instead.
			const res = await gqlMutate(REINDEX_METHOD_STEPS);
			const r = res?.data?.reindexSmartCubeMethodSteps;
			if (r) {
				setReindexResult(describeReindex(t, r));
				setReindexPolling(Boolean(r.running));
			} else {
				setReindexResult(t('admin_tools.no_result'));
			}
		} catch (err) {
			setReindexResult(failure(err));
		} finally {
			setReindexBusy(false);
		}
	}

	// A ZKT ID is issued with the member's first published result, so "with ZKT ID"
	// means "linked and has competed".
	const statCards: Array<[string, number | undefined]> = [
		['stat_total_users', stats?.totalUsers],
		['stat_wca_linked', stats?.wcaConnected],
		['stat_wca_with_id', stats?.wcaWithId],
		['stat_wca_without_id', stats?.wcaWithoutId],
		['stat_wca_without_user_id', stats?.wcaWithoutUserId],
		['stat_wca_revoked', stats?.wcaRevoked],
		['stat_wca_backfill_pending', stats?.wcaBackfillPending],
		['stat_zkt_linked', stats?.zktConnected],
		['stat_zkt_with_id', stats?.zktWithId],
		['stat_zkt_not_competed', stats?.zktWithoutId],
		['stat_zkt_revoked', stats?.zktRevoked],
		['stat_both', stats?.bothConnected],
	];

	return (
		<div className={b()}>
			<section className={b('section')}>
				<div className={b('section-head')}>
					<h3 className={b('section-title')}>{t('admin_tools.identity_title')}</h3>
					<Button small text={t('admin_tools.refresh')} disabled={statsLoading} onClick={() => refetchStats()} />
				</div>
				<div className={b('stats-grid')}>
					{statCards.map(([key, value]) => (
						<div key={key} className={b('stat-card')}>
							<div className={b('stat-label')}>{t(`admin_tools.${key}`)}</div>
							<div className={b('stat-value')}>{statsLoading ? '...' : (value ?? '-')}</div>
						</div>
					))}
				</div>
			</section>

			<section className={b('section')}>
				<h3 className={b('section-title')}>{t('admin_tools.repair_title')}</h3>
				<ToolRow
					label={t('admin_tools.wca_backfill')}
					desc={t('admin_tools.wca_backfill_desc')}
					busy={wcaBusy}
					result={wcaResult}
					onRun={runWcaBackfill}
				/>
				<ToolRow
					label={t('admin_tools.zkt_backfill')}
					desc={t('admin_tools.zkt_backfill_desc')}
					busy={zktBusy}
					result={zktResult}
					onRun={runZktBackfill}
				/>
				<ToolRow
					label={t('admin_tools.method_steps')}
					desc={t('admin_tools.method_steps_desc')}
					busy={reindexBusy || reindexRunning}
					result={reindexResult}
					onRun={runReindex}
				/>
			</section>
		</div>
	);
}
