import React from 'react';
import './AdminUserList.scss';
import '../../common/choice_group/ChoiceGroup.scss';
import {gql} from '@apollo/client';
import dayjs from 'dayjs';
import relativeTime from 'dayjs/plugin/relativeTime';
import {Link, useHistory} from 'react-router-dom';
import {useDispatch} from 'react-redux';
import {useTranslation} from 'react-i18next';
import {ArrowDown, ArrowUp, ArrowsDownUp, EnvelopeSimple, MagnifyingGlass} from 'phosphor-react';
import block from '../../../styles/bem';
import {gqlQueryTyped} from '../../api';
import Input from '../../common/inputs/input/Input';
import Button, {CommonType} from '../../common/button/Button';
import AvatarImage from '../../common/avatar/avatar_image/AvatarImage';
import {openModal} from '../../../actions/general';
import {countryName} from '../../../util/country-name';
import {toastError} from '../../../util/toast';
import SendFilteredEmailModal from './SendFilteredEmailModal';
import {
	devicesOf,
	EMPTY_SELECTION,
	FILTER_GROUPS,
	FilterGroup,
	FilterSelection,
	isBanned,
	loginsOf,
	selectionCount,
	tierOf,
	toggleOption,
	toServerFilters,
} from './admin_user_list';

// No dayjs.locale() here: the locale is global and follows the app language (util/dates.ts).
dayjs.extend(relativeTime);

const b = block('admin-user-list');
const chip = block('choice-group');

const PAGE_SIZE = 50;
const SEARCH_DEBOUNCE_MS = 300;
// The bulk email collects every matching id; the search caps a page at 100.
const RECIPIENT_PAGE_SIZE = 100;

const ADMIN_USER_SEARCH_QUERY = gql`
	query AdminUserList($pageArgs: PaginationArgsInput, $filters: AdminUserFiltersInput, $sort: AdminUserSortInput) {
		adminUserSearch(pageArgs: $pageArgs, filters: $filters, sort: $sort) {
			hasMore
			total
			items {
				id
				username
				email
				first_name
				last_name
				created_at
				last_solve_at
				last_seen_at
				last_platform
				platforms_seen
				join_country
				banned_forever
				banned_until
				is_pro
				is_premium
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
				social_identities {
					provider
				}
				integrations {
					service_name
				}
			}
		}
	}
`;

const ADMIN_USER_RECIPIENTS_QUERY = gql`
	query AdminUserListRecipients($pageArgs: PaginationArgsInput, $filters: AdminUserFiltersInput) {
		adminUserSearch(pageArgs: $pageArgs, filters: $filters) {
			hasMore
			items {
				id
				username
				email
			}
		}
	}
`;

type SortField = 'created_at' | 'last_seen_at' | 'last_solve_at';
interface SortState {
	field: SortField;
	direction: 'asc' | 'desc';
}

function DateCell({value, empty, label}: {value?: string | null; empty: string; label: string}) {
	return (
		<td className={b('cell', {date: true})} data-label={label}>
			{value ? (
				<span className={b('date')}>
					<span className={b('date-main')}>{dayjs(value).format('DD MMM YYYY')}</span>
					<span className={b('date-sub')}>{dayjs(value).fromNow()}</span>
				</span>
			) : (
				<span className={b('muted')}>{empty}</span>
			)}
		</td>
	);
}

function UserRow({user, now}: {user: any; now: Date}) {
	const {t, i18n} = useTranslation();
	const history = useHistory();
	const href = `/admin/users/${user.id}`;
	const tier = tierOf(user);
	const logins = loginsOf(user);
	const devices = devicesOf(user);
	const fullName = [user.first_name, user.last_name].filter(Boolean).join(' ').trim();

	return (
		<tr className={b('row')} onClick={() => history.push(href)}>
			<td className={b('cell', {user: true})}>
				<div className={b('user')}>
					<AvatarImage user={user} profile={user.profile} small />
					<div className={b('user-text')}>
						<div className={b('name-line')}>
							<Link to={href} className={b('username')} onClick={(e) => e.stopPropagation()}>
								{user.username || user.email}
							</Link>
							{user.admin && <span className={b('tag', {role: true})}>{t('admin_users.list.opt_admin')}</span>}
							{user.mod && <span className={b('tag', {role: true})}>{t('admin_users.list.opt_mod')}</span>}
							{isBanned(user, now) && <span className={b('tag', {banned: true})}>{t('admin_users.banned')}</span>}
						</div>
						<div className={b('sub')}>
							{fullName && <span>{fullName}</span>}
							<span className={b('email')}>{user.email}</span>
						</div>
					</div>
				</div>
			</td>
			<td className={b('cell')} data-label={t('admin_users.list.col_tier')}>
				{tier === 'basic' ? (
					<span className={b('muted')}>{t('admin_users.list.opt_basic')}</span>
				) : (
					// A plan name, not a word: lang keeps Turkish casing from writing "PREMİUM".
					<span className={b('tier')} lang="en">
						{t(`admin_users.list.opt_${tier}`)}
					</span>
				)}
			</td>
			<td className={b('cell')} data-label={t('admin_users.list.col_logins')}>
				{logins.length ? (
					<span className={b('tags')}>
						{logins.map((l) => (
							<span key={l} className={b('tag')}>
								{t(`admin_users.list.opt_${l}`)}
							</span>
						))}
					</span>
				) : (
					<span className={b('muted')}>-</span>
				)}
			</td>
			<td className={b('cell')} data-label={t('admin_users.list.col_devices')}>
				{devices.devices.length ? (
					<span
						className={b('tags')}
						title={devices.fromPushTokens ? t('admin_users.list.devices_from_push') : undefined}
					>
						{devices.devices.map((d) => {
							const last = d === devices.last;
							return (
								<span
									key={d}
									className={b('tag', {last})}
									title={last ? t('admin_users.list.last_device') : undefined}
								>
									{t(`admin_users.list.opt_${d.toUpperCase()}`)}
								</span>
							);
						})}
					</span>
				) : (
					<span className={b('muted')}>-</span>
				)}
			</td>
			<DateCell value={user.last_seen_at} empty={t('admin_users.never_seen')} label={t('admin_users.list.col_last_seen')} />
			<DateCell value={user.last_solve_at} empty={t('admin_users.never_solved')} label={t('admin_users.list.col_last_solve')} />
			<DateCell value={user.created_at} empty="-" label={t('admin_users.list.col_created')} />
			<td className={b('cell')} data-label={t('admin_users.list.col_country')} title={user.join_country || undefined}>
				{user.join_country ? countryName(user.join_country, i18n.language) : <span className={b('muted')}>-</span>}
			</td>
		</tr>
	);
}

function SortHeader({label, field, sort, onSort}: {label: string; field: SortField; sort: SortState | null; onSort: (f: SortField) => void}) {
	const active = sort?.field === field;
	const Icon = !active ? ArrowsDownUp : sort.direction === 'asc' ? ArrowUp : ArrowDown;
	return (
		<th className={b('head')} aria-sort={active ? (sort.direction === 'asc' ? 'ascending' : 'descending') : undefined}>
			<button type="button" className={b('sort', {active})} onClick={() => onSort(field)}>
				{label}
				<Icon size={13} weight="bold" />
			</button>
		</th>
	);
}

export default function AdminUsers() {
	const {t} = useTranslation();
	const dispatch = useDispatch();
	const [query, setQuery] = React.useState('');
	const [search, setSearch] = React.useState('');
	const [selection, setSelection] = React.useState<FilterSelection>(EMPTY_SELECTION);
	const [sort, setSort] = React.useState<SortState | null>(null);
	const [page, setPage] = React.useState(0);
	const [users, setUsers] = React.useState<any[]>([]);
	const [total, setTotal] = React.useState(0);
	const [loading, setLoading] = React.useState(true);
	const [failed, setFailed] = React.useState(false);
	const [collecting, setCollecting] = React.useState(false);
	const [now, setNow] = React.useState(() => new Date());
	const requestId = React.useRef(0);

	// Typing waits for a pause before it asks the server.
	React.useEffect(() => {
		const id = window.setTimeout(() => {
			setSearch(query.trim());
			setPage(0);
		}, SEARCH_DEBOUNCE_MS);
		return () => window.clearTimeout(id);
	}, [query]);

	React.useEffect(() => {
		const id = ++requestId.current;
		setLoading(true);
		setFailed(false);
		gqlQueryTyped(
			ADMIN_USER_SEARCH_QUERY,
			{
				pageArgs: {page, pageSize: PAGE_SIZE, searchQuery: search},
				filters: toServerFilters(selection),
				sort: sort ?? undefined,
			},
			{fetchPolicy: 'network-only'}
		)
			.then((res: any) => {
				// A slower answer to an older search must not overwrite a newer one.
				if (id !== requestId.current) return;
				const data = res.data?.adminUserSearch;
				setUsers(data?.items ?? []);
				setTotal(data?.total ?? 0);
				setNow(new Date());
			})
			.catch((err) => {
				if (id !== requestId.current) return;
				console.error('[AdminUsers] search failed', err);
				setFailed(true);
			})
			.finally(() => {
				if (id === requestId.current) setLoading(false);
			});
	}, [search, selection, sort, page]);

	function toggle(group: FilterGroup, option: string) {
		setSelection((prev) => toggleOption(prev, group, option));
		setPage(0);
	}

	// First click shows the newest first; a second click on the same column flips it.
	function onSort(field: SortField) {
		setSort((prev) =>
			prev?.field === field ? {field, direction: prev.direction === 'desc' ? 'asc' : 'desc'} : {field, direction: 'desc'}
		);
		setPage(0);
	}

	function clearFilters() {
		setSelection(EMPTY_SELECTION);
		setQuery('');
		setSearch('');
		setPage(0);
	}

	async function openEmail() {
		if (collecting) return;
		setCollecting(true);
		try {
			const recipients: Array<{id: string; username: string; email: string}> = [];
			const filters = toServerFilters(selection);
			for (let p = 0; ; p++) {
				const res: any = await gqlQueryTyped(
					ADMIN_USER_RECIPIENTS_QUERY,
					{pageArgs: {page: p, pageSize: RECIPIENT_PAGE_SIZE, searchQuery: search}, filters},
					{fetchPolicy: 'network-only'}
				);
				const data = res.data?.adminUserSearch;
				recipients.push(...(data?.items ?? []));
				if (!data?.hasMore) break;
			}
			dispatch(
				openModal(<SendFilteredEmailModal users={recipients} />, {
					title: t('admin_users.list.email_title'),
					description: t('admin_users.recipients_count', {count: recipients.length}),
					width: 560,
				})
			);
		} catch (err) {
			toastError(err);
		} finally {
			setCollecting(false);
		}
	}

	const filtered = selectionCount(selection) > 0 || search !== '';
	const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
	const from = total === 0 ? 0 : page * PAGE_SIZE + 1;
	const to = page * PAGE_SIZE + users.length;

	let body: React.ReactNode;
	if (failed) body = t('admin_users.list.failed');
	else if (!loading && users.length === 0) body = t('admin_users.no_users_found');
	else if (loading && users.length === 0) body = t('admin_users.loading');

	return (
		<div className={b()}>
			<div className={b('toolbar')}>
				<div className={b('search')}>
					<Input
						icon={<MagnifyingGlass />}
						value={query}
						onChange={(e) => setQuery(e.target.value)}
						placeholder={t('admin_users.list.search_placeholder')}
						noMargin
					/>
				</div>
				<span className={b('total')} aria-live="polite">
					{loading ? t('admin_users.loading') : t('admin_users.list.total', {count: total})}
				</span>
				{filtered && <Button small text={t('admin_users.list.clear_filters')} onClick={clearFilters} />}
				{filtered && total > 0 && (
					<Button
						small
						theme={CommonType.PRIMARY}
						icon={<EnvelopeSimple weight="bold" />}
						iconFirst
						disabled={collecting}
						text={
							collecting ? t('admin_users.list.collecting') : t('admin_users.list.send_email', {count: total})
						}
						onClick={openEmail}
					/>
				)}
			</div>

			<div className={b('filters')}>
				{FILTER_GROUPS.map(({group, options}) => {
					const label = t(`admin_users.list.group_${group}`);
					return (
						<div key={group} className={b('filter')} role="group" aria-label={label}>
							<span className={b('filter-label')}>{label}</span>
							<div className={chip()}>
								{options.map((option) => {
									const selected = selection[group].includes(option);
									return (
										<button
											key={option}
											type="button"
											aria-pressed={selected}
											className={chip('option', {selected}) + ' ' + b('chip')}
											onClick={() => toggle(group, option)}
										>
											{t(`admin_users.list.opt_${option}`)}
										</button>
									);
								})}
							</div>
						</div>
					);
				})}
			</div>

			<div className={b('table-wrap')}>
				<table className={b('table')}>
					<thead>
						<tr>
							<th className={b('head')}>{t('admin_users.list.col_user')}</th>
							<th className={b('head')}>{t('admin_users.list.col_tier')}</th>
							<th className={b('head')}>{t('admin_users.list.col_logins')}</th>
							<th className={b('head')}>{t('admin_users.list.col_devices')}</th>
							<SortHeader label={t('admin_users.list.col_last_seen')} field="last_seen_at" sort={sort} onSort={onSort} />
							<SortHeader label={t('admin_users.list.col_last_solve')} field="last_solve_at" sort={sort} onSort={onSort} />
							<SortHeader label={t('admin_users.list.col_created')} field="created_at" sort={sort} onSort={onSort} />
							<th className={b('head')}>{t('admin_users.list.col_country')}</th>
						</tr>
					</thead>
					<tbody>
						{body ? (
							<tr>
								<td colSpan={8} className={b('state')}>
									{body}
								</td>
							</tr>
						) : (
							users.map((user) => <UserRow key={user.id} user={user} now={now} />)
						)}
					</tbody>
				</table>
			</div>

			{total > 0 && (
				<div className={b('pager')}>
					<span className={b('range')}>{t('admin_users.list.range', {from, to, total})}</span>
					<div className={b('pager-controls')}>
						<Button small text={t('admin_users.list.prev')} disabled={page === 0 || loading} onClick={() => setPage(page - 1)} />
						<span className={b('page')}>{t('admin_users.list.page', {page: page + 1, pages: pageCount})}</span>
						<Button
							small
							text={t('admin_users.list.next')}
							disabled={page >= pageCount - 1 || loading}
							onClick={() => setPage(page + 1)}
						/>
					</div>
				</div>
			)}
		</div>
	);
}
