import React from 'react';
import './AdminUsers.scss';
import {gqlQueryTyped} from '../../api';
import Input from '../../common/inputs/input/Input';
import {useInput} from '../../../util/hooks/useInput';
import {gql} from '@apollo/client';
import dayjs from 'dayjs';
import AvatarImage from '../../common/avatar/avatar_image/AvatarImage';
import relativeTime from 'dayjs/plugin/relativeTime';
import {useDispatch} from 'react-redux';
import {openModal} from '../../../actions/general';
import ManageUser from '../manage_user/ManageUser';
import {useTranslation} from 'react-i18next';
import {countryName} from '../../../util/country-name';
import SendFilteredEmailModal from './SendFilteredEmailModal';
import {ArrowDown, ArrowsDownUp, ArrowUp, EnvelopeSimple} from 'phosphor-react';

// No dayjs.locale() here: the locale is global and follows the app language (util/dates.ts).
// Setting it when this module loads turned every date and month name in the app Turkish.
dayjs.extend(relativeTime);

interface UserAccountData {
	id: string;
	username: string;
	email: string;
	verified: boolean;
	email_verified: boolean;
	created_at: string;
	last_solve_at?: string;
	last_seen_at?: string;
	join_country?: string;
	join_ip?: string;
	banned_forever: boolean;
	banned_until?: string;
	is_pro: boolean;
	admin: boolean;
	mod: boolean;
	profile?: {
		pfp_image?: {
			storage_path?: string;
		};
	};
	pushTokens?: {
		platform: string;
	}[];
}

const ADMIN_USER_SEARCH_QUERY = gql`
	query AdminUserSearch($pageArgs: PaginationArgsInput, $filters: AdminUserFiltersInput, $sort: AdminUserSortInput) {
		adminUserSearch(pageArgs: $pageArgs, filters: $filters, sort: $sort) {
			hasMore
			total
			items {
				id
				username
				email
				verified
				email_verified
				created_at
				last_solve_at
				last_seen_at
				join_country
				join_ip
				banned_forever
				is_pro
				banned_until
				admin
				mod
				profile {
					pfp_image {
						storage_path
					}
				}
				pushTokens {
					platform
				}
				integrations {
					service_name
				}
			}
		}
	}
`;

function UserTableRow({user, onUpdated}: {user: UserAccountData; onUpdated: () => void}) {
	const dispatch = useDispatch();
	const {t, i18n} = useTranslation();

	const badges = [];
	if (user.admin) badges.push({label: 'Admin', color: 'red'});
	if (user.mod) badges.push({label: 'Mod', color: 'orange'});
	if (user.is_pro) badges.push({label: 'Pro', color: 'pro'});
	if (user.email_verified) badges.push({label: t('admin_users.verified'), color: 'green'});
	if (user.verified) badges.push({label: t('admin_users.approved'), color: 'blue'});
	if (user.banned_forever || user.banned_until) badges.push({label: t('admin_users.banned'), color: 'gray'});

	const hasWca = (user as any).integrations?.some((i: any) => i.service_name === 'wca');
	if (hasWca) badges.push({label: 'WCA', color: 'teal'});

	// Second federation, same treatment: which identity a member carries is the
	// thing you scan this list for.
	const hasZkt = (user as any).integrations?.some((i: any) => i.service_name === 'zkt');
	if (hasZkt) badges.push({label: 'ZKT', color: 'blue'});

	const platforms = user.pushTokens ? [...new Set(user.pushTokens.map((pt) => pt.platform))] : [];
	const platformColors: Record<string, string> = {WEB: 'blue', ANDROID: 'green', IOS: 'gray'};
	platforms.forEach((p) => badges.push({label: p, color: platformColors[p] || 'gray'}));

	const handleManage = () => {
		dispatch(openModal(<ManageUser userId={user.id} onUserUpdated={onUpdated} />, {width: 1100}));
	};

	return (
		<tr className="zt-admin-users__row" onClick={handleManage}>
			<td className="zt-admin-users__cell zt-admin-users__cell--user">
				<div className="zt-admin-users__user-info">
					<div className="zt-admin-users__avatar-wrapper">
						<AvatarImage user={user} profile={user.profile} />
					</div>
					<div className="zt-admin-users__user-details">
						<div className="zt-admin-users__username">{user.username}</div>
						<div className="zt-admin-users__email">{user.email}</div>
					</div>
				</div>
			</td>
			<td className="zt-admin-users__cell zt-admin-users__cell--date">
				<div className="zt-admin-users__date-main">{dayjs(user.created_at).format('DD MMM YYYY')}</div>
				<div className="zt-admin-users__date-sub">{dayjs(user.created_at).fromNow()}</div>
			</td>
			<td className="zt-admin-users__cell zt-admin-users__cell--date">
				{user.last_seen_at ? (
					<>
						<div className="zt-admin-users__date-main">{dayjs(user.last_seen_at).format('DD MMM YYYY')}</div>
						<div className="zt-admin-users__date-sub">{dayjs(user.last_seen_at).fromNow()}</div>
					</>
				) : (
					<span className="zt-admin-users__no-data">{t('admin_users.never_seen')}</span>
				)}
			</td>
			<td className="zt-admin-users__cell zt-admin-users__cell--country" title={user.join_country || undefined}>
				{user.join_country ? countryName(user.join_country, i18n.language) : '-'}
			</td>
			<td className="zt-admin-users__cell zt-admin-users__cell--ip">{user.join_ip || '-'}</td>
			<td className="zt-admin-users__cell zt-admin-users__cell--badges">
				<div className="zt-admin-users__badges">
					{badges.map((badge) => (
						<span key={badge.label} className={`zt-admin-users__badge zt-admin-users__badge--${badge.color}`}>
							{badge.label}
						</span>
					))}
				</div>
			</td>
			<td className="zt-admin-users__cell zt-admin-users__cell--actions">
				<button className="zt-admin-users__manage-btn" onClick={(e) => { e.stopPropagation(); handleManage(); }}>
					{t('admin_users.manage')}
				</button>
			</td>
		</tr>
	);
}

type SortField = 'created_at' | 'last_seen_at';
type SortDirection = 'asc' | 'desc';

interface SortState {
	field: SortField;
	direction: SortDirection;
}

function SortableHeaderCell({
	label,
	field,
	sort,
	onToggle,
}: {
	label: string;
	field: SortField;
	sort: SortState | null;
	onToggle: (field: SortField) => void;
}) {
	const active = sort?.field === field;
	const Icon = !active ? ArrowsDownUp : sort?.direction === 'asc' ? ArrowUp : ArrowDown;

	return (
		<th className="zt-admin-users__header-cell">
			<button
				type="button"
				className={`zt-admin-users__sort-btn${active ? ' zt-admin-users__sort-btn--active' : ''}`}
				onClick={() => onToggle(field)}
			>
				{label}
				<Icon size={13} weight="bold" />
			</button>
		</th>
	);
}

const FILTERS = [
	{key: 'ADMIN', label: 'Admin', color: '#ef4444'},
	{key: 'MOD', label: 'Mod', color: '#f97316'},
	{key: 'PRO', label: 'Pro', color: '#a855f7'},
	{key: 'VERIFIED', label: 'Dogrulanmis', color: '#22c55e'},
	{key: 'APPROVED', label: 'Onayli', color: '#3b82f6'},
	{key: 'BANNED', label: 'Banned', color: '#6b7280'},
	{key: 'WCA', label: 'WCA', color: '#14b8a6'},
	{key: 'ZKT', label: 'ZKT', color: '#3b82f6'},
	{key: 'WEB', label: 'Web', color: '#3b82f6'},
	{key: 'ANDROID', label: 'Android', color: '#22c55e'},
	{key: 'IOS', label: 'iOS', color: '#6b7280'},
];

function buildServerFilters(activeFilters: string[]) {
	if (activeFilters.length === 0) return undefined;

	const filters: any = {};
	const platforms: string[] = [];

	for (const key of activeFilters) {
		switch (key) {
			case 'ADMIN': filters.admin = true; break;
			case 'MOD': filters.mod = true; break;
			case 'PRO': filters.is_pro = true; break;
			case 'VERIFIED': filters.email_verified = true; break;
			case 'APPROVED': filters.verified = true; break;
			case 'BANNED': filters.banned = true; break;
			case 'WCA': filters.has_wca = true; break;
			case 'ZKT': filters.has_zkt = true; break;
			case 'WEB': platforms.push('WEB'); break;
			case 'ANDROID': platforms.push('ANDROID'); break;
			case 'IOS': platforms.push('IOS'); break;
		}
	}

	if (platforms.length > 0) filters.platforms = platforms;
	return filters;
}

export default function AdminUsers() {
	const {t} = useTranslation();
	const [query, setQuery] = useInput('');
	const [users, setUsers] = React.useState<UserAccountData[]>([]);
	const [loading, setLoading] = React.useState(false);
	const [page, setPage] = React.useState(0);
	const [hasMore, setHasMore] = React.useState(true);
	const [total, setTotal] = React.useState(0);
	const [activeFilters, setActiveFilters] = React.useState<string[]>([]);
	const [sort, setSort] = React.useState<SortState | null>(null);
	const [showEmailModal, setShowEmailModal] = React.useState(false);

	const filtersRef = React.useRef(activeFilters);
	filtersRef.current = activeFilters;

	const sortRef = React.useRef(sort);
	sortRef.current = sort;

	async function fetchData(currentPage: number, currentFilters?: string[], currentSort?: SortState) {
		setLoading(true);
		try {
			const filters = buildServerFilters(currentFilters ?? filtersRef.current);
			const res = await gqlQueryTyped(
				ADMIN_USER_SEARCH_QUERY,
				{
					pageArgs: {
						page: currentPage,
						searchQuery: query,
						pageSize: 50,
					},
					filters,
					sort: currentSort ?? sortRef.current ?? undefined,
				},
				{
					fetchPolicy: 'network-only',
				}
			);

			if (!res.data.adminUserSearch) {
				console.error('AdminUserSearch returned null response');
				return;
			}

			setUsers(res.data.adminUserSearch.items);
			setHasMore(res.data.adminUserSearch.hasMore);
			setTotal(res.data.adminUserSearch.total);
		} catch (error) {
			console.error('Error fetching admin users:', error);
		} finally {
			setLoading(false);
		}
	}

	React.useEffect(() => {
		setPage(0);
		fetchData(0);
	}, [query]);

	function toggleFilter(key: string) {
		const next = activeFilters.includes(key) ? activeFilters.filter((f) => f !== key) : [...activeFilters, key];
		setActiveFilters(next);
		setPage(0);
		fetchData(0, next);
	}

	// First click on a column sorts oldest-first, clicking the same column again flips to
	// newest-first. Switching columns always restarts at oldest-first.
	function toggleSort(field: SortField) {
		const current = sortRef.current;
		const next: SortState =
			current?.field === field
				? {field, direction: current.direction === 'asc' ? 'desc' : 'asc'}
				: {field, direction: 'asc'};

		setSort(next);
		setPage(0);
		fetchData(0, undefined, next);
	}

	const handlePrevPage = () => {
		if (page > 0) {
			const newPage = page - 1;
			setPage(newPage);
			fetchData(newPage);
		}
	};

	const handleNextPage = () => {
		if (hasMore) {
			const newPage = page + 1;
			setPage(newPage);
			fetchData(newPage);
		}
	};

	return (
		<div className="zt-admin-users">
			<div className="zt-admin-users__container">
				<div className="zt-admin-users__header">
						<h1 className="zt-admin-users__title">{t('admin_users.page_title')}</h1>
					<div className="zt-admin-users__search">
						<Input value={query} onChange={setQuery} placeholder={t('admin_users.search_placeholder')} />
					</div>
					<div className="zt-admin-users__stats">{t('admin_users.total_users', {count: total})}</div>
					<div style={{display: 'flex', flexWrap: 'wrap', gap: '6px', marginTop: '12px', alignItems: 'center'}}>
						{FILTERS.map((f) => {
							const active = activeFilters.includes(f.key);
							return (
								<button
									key={f.key}
									type="button"
									onClick={() => toggleFilter(f.key)}
									style={{
										padding: '4px 12px',
										borderRadius: '12px',
										fontSize: '0.75rem',
										fontWeight: 600,
										cursor: 'pointer',
										transition: 'all 0.15s',
										border: 'none',
										backgroundColor: active ? f.color : 'rgba(255,255,255,0.06)',
										color: active ? '#fff' : 'rgba(255,255,255,0.5)',
									}}
								>
									{f.label}
								</button>
							);
						})}
						{activeFilters.length > 0 && users.length > 0 && (
							<button
								onClick={() => setShowEmailModal(true)}
								style={{
									marginLeft: '8px',
									padding: '4px 14px',
									borderRadius: '12px',
									fontSize: '0.75rem',
									fontWeight: 600,
									cursor: 'pointer',
									border: 'none',
									backgroundColor: '#3b82f6',
									color: '#fff',
									display: 'flex',
									alignItems: 'center',
									gap: '4px',
								}}
							>
								<EnvelopeSimple size={14} weight="bold" />
								{t('admin_users.send_email_filtered')} ({total})
							</button>
						)}
					</div>
				</div>

				{loading ? (
					<div className="zt-admin-users__loading">{t('admin_users.loading')}</div>
				) : (
					<>
						<div className="zt-admin-users__table-wrapper">
							<table className="zt-admin-users__table">
								<thead>
									<tr className="zt-admin-users__header-row">
										<th className="zt-admin-users__header-cell">{t('admin_users.user')}</th>
										<SortableHeaderCell
											label={t('admin_users.register_date')}
											field="created_at"
											sort={sort}
											onToggle={toggleSort}
										/>
										<SortableHeaderCell
											label={t('admin_users.last_seen')}
											field="last_seen_at"
											sort={sort}
											onToggle={toggleSort}
										/>
										<th className="zt-admin-users__header-cell">{t('admin_users.country')}</th>
										<th className="zt-admin-users__header-cell">IP</th>
										<th className="zt-admin-users__header-cell">{t('admin_users.status')}</th>
										<th className="zt-admin-users__header-cell" style={{textAlign: 'right'}}>
										<div style={{display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '6px'}}>
											<button onClick={handlePrevPage} disabled={page === 0} className="zt-admin-users__pagination-btn">←</button>
											<span style={{fontSize: '0.8rem', opacity: 0.6}}>{page + 1}</span>
											<button onClick={handleNextPage} disabled={!hasMore} className="zt-admin-users__pagination-btn">→</button>
										</div>
									</th>
									</tr>
								</thead>
								<tbody>
									{users.map((user) => (
										<UserTableRow key={user.id} user={user} onUpdated={() => fetchData(page)} />
									))}
								</tbody>
							</table>
						</div>

						{users.length === 0 && !loading && (
							<div className="zt-admin-users__empty">{t('admin_users.no_users_found')}</div>
						)}
					</>
				)}
			</div>

			{showEmailModal && (
				<SendFilteredEmailModal
					users={users.map((u) => ({id: u.id, username: u.username, email: u.email}))}
					onClose={() => setShowEmailModal(false)}
				/>
			)}
		</div>
	);
}
