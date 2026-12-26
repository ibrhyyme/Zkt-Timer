import React from 'react';
import {useTranslation} from 'react-i18next';
import {CaretLeft, CaretRight} from 'phosphor-react';
import ChoiceGroup from '../../common/choice_group/ChoiceGroup';
import IconButton from '../../common/icon_button/IconButton';
import {shiftPeriod} from '../../../../shared/util/report_period';
import {canGoForward} from './activity_report';
import {istanbulTodayKey, periodLabel} from './report_format';
import {RevenueBucket, revenueOf} from './store_revenue_view';

interface Props {
	/** By month, oldest first. */
	buckets: RevenueBucket[];
}

/** What the stores took in: one month at a time or everything on record, by plan. */
export default function StoreRevenue({buckets}: Props) {
	const {t, i18n} = useTranslation();
	const today = istanbulTodayKey();
	const [scope, setScope] = React.useState<'month' | 'all'>('month');
	const [date, setDate] = React.useState(today);

	const month = date.slice(0, 7);
	const {total, plans} = revenueOf(buckets, scope === 'all' ? null : month);
	const firstMonth = buckets[0]?.month ?? month;

	const num = new Intl.NumberFormat(i18n.language);
	const lira = new Intl.NumberFormat(i18n.language, {style: 'currency', currency: 'TRY', maximumFractionDigits: 0});
	const dollar = new Intl.NumberFormat(i18n.language, {style: 'currency', currency: 'USD'});
	const money = (tryAmount: number | null, usd: number) => (tryAmount === null ? dollar.format(usd) : lira.format(tryAmount));

	const tiles = [
		{label: t('admin_dashboard.revenue_net'), value: money(total.net_try, total.net_usd), sub: dollar.format(total.net_usd)},
		{label: t('admin_dashboard.revenue_gross'), value: money(total.gross_try, total.gross_usd), sub: dollar.format(total.gross_usd)},
		{
			label: t('admin_dashboard.revenue_payments'),
			value: num.format(total.payments),
			sub: total.refunds > 0 ? t('admin_dashboard.revenue_refunds', {n: num.format(total.refunds)}) : undefined,
		},
	];

	return (
		<div className="zt-admin-dashboard__store-revenue">
			<div className="zt-admin-dashboard__modal-nav">
				<ChoiceGroup<'month' | 'all'>
					label={t('admin_dashboard.report_period')}
					value={scope}
					onChange={setScope}
					options={[
						{value: 'month', label: t('admin_dashboard.period_month')},
						{value: 'all', label: t('admin_dashboard.report_period_all')},
					]}
				/>
				{scope === 'month' && (
					<div className="zt-admin-dashboard__modal-stepper">
						<IconButton
							icon={<CaretLeft weight="bold" />}
							label={t('admin_dashboard.period_previous')}
							size="sm"
							variant="ghost"
							disabled={month <= firstMonth}
							onClick={() => setDate(shiftPeriod('month', date, -1))}
						/>
						<span className="zt-admin-dashboard__modal-period">{periodLabel('month', date, i18n.language)}</span>
						<IconButton
							icon={<CaretRight weight="bold" />}
							label={t('admin_dashboard.period_next')}
							size="sm"
							variant="ghost"
							disabled={!canGoForward('month', date, today)}
							onClick={() => setDate(shiftPeriod('month', date, 1))}
						/>
					</div>
				)}
			</div>

			<div className="zt-admin-dashboard__modal-tiles">
				{tiles.map((tile) => (
					<div key={tile.label} className="zt-admin-dashboard__modal-tile">
						<span className="zt-admin-dashboard__modal-tile-label">{tile.label}</span>
						<span className="zt-admin-dashboard__modal-tile-value">{tile.value}</span>
						{tile.sub && <span className="zt-admin-dashboard__modal-tile-sub">{tile.sub}</span>}
					</div>
				))}
			</div>

			<div className="zt-admin-dashboard__report-scroll">
				<table className="zt-admin-dashboard__report-table">
					<thead>
						<tr>
							<th>{t('admin_dashboard.revenue_plan')}</th>
							<th className="zt-admin-dashboard__report-cell--num">{t('admin_dashboard.revenue_net')}</th>
							<th className="zt-admin-dashboard__report-cell--num">{t('admin_dashboard.revenue_gross')}</th>
							<th className="zt-admin-dashboard__report-cell--num">{t('admin_dashboard.revenue_payments')}</th>
						</tr>
					</thead>
					<tbody>
						{plans.map((p) => (
							<tr key={p.plan}>
								<th scope="row">{t(`admin_pro_users.source_${p.plan}`)}</th>
								<td className="zt-admin-dashboard__report-cell--num">{money(p.net_try, p.net_usd)}</td>
								<td className="zt-admin-dashboard__report-cell--num">{money(p.gross_try, p.gross_usd)}</td>
								<td className="zt-admin-dashboard__report-cell--num">{num.format(p.payments)}</td>
							</tr>
						))}
					</tbody>
				</table>
			</div>

			<p className="zt-admin-dashboard__activity-note">{t('admin_dashboard.revenue_note')}</p>
		</div>
	);
}
