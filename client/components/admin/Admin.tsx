import React from 'react';
import './Admin.scss';
import block from '../../styles/bem';
import PageTitle from '../common/page_title/PageTitle';
import {Link} from 'react-router-dom';
import {
	SquaresFour,
	ChartLineUp,
	Users,
	CrownSimple,
	CalendarCheck,
	Flag,
	Image,
	ListNumbers,
	Sword,
	Megaphone,
	EnvelopeSimple,
	Ticket,
	GearSix,
	Wrench,
	Cube,
	Magnet,
	ClockCounterClockwise,
	Bug,
	CaretDown,
	IconProps,
} from 'phosphor-react';
import {useTranslation} from 'react-i18next';
import {useMe} from '../../util/hooks/useMe';

const b = block('admin');

interface NavItem {
	id: string;
	link: string;
	labelKey: string;
	Icon: React.ComponentType<IconProps>;
}

interface NavGroup {
	/** Null for the dashboard, which stands above the groups. */
	labelKey: string | null;
	items: NavItem[];
}

const NAV_GROUPS: NavGroup[] = [
	{
		labelKey: null,
		items: [
			{id: 'dashboard', link: '/admin/dashboard', labelKey: 'admin_nav.dashboard', Icon: SquaresFour},
			{id: 'analytics', link: '/admin/analytics', labelKey: 'admin_nav.analytics', Icon: ChartLineUp},
		],
	},
	{
		labelKey: 'admin_nav.group_members',
		items: [
			{id: 'users', link: '/admin/users', labelKey: 'admin_nav.users', Icon: Users},
			{id: 'pro-users', link: '/admin/pro-users', labelKey: 'admin_nav.pro_users', Icon: CrownSimple},
			{id: 'regular-solvers', link: '/admin/regular-solvers', labelKey: 'admin_nav.regular_solvers', Icon: CalendarCheck},
		],
	},
	{
		labelKey: 'admin_nav.group_moderation',
		items: [
			{id: 'reports', link: '/admin/reports', labelKey: 'admin_nav.reports', Icon: Flag},
			{id: 'media', link: '/admin/media', labelKey: 'admin_nav.media', Icon: Image},
			{id: 'algorithms', link: '/admin/algorithms', labelKey: 'admin_nav.algorithms', Icon: ListNumbers},
			{id: 'online-battle', link: '/admin/online-battle', labelKey: 'admin_nav.online_battle', Icon: Sword},
		],
	},
	{
		labelKey: 'admin_nav.group_outreach',
		items: [
			{id: 'announcements', link: '/admin/announcements', labelKey: 'admin_nav.announcements', Icon: Megaphone},
			{id: 'email', link: '/admin/email', labelKey: 'admin_nav.email', Icon: EnvelopeSimple},
			{id: 'promo-codes', link: '/admin/promo-codes', labelKey: 'admin_nav.promo', Icon: Ticket},
		],
	},
	{
		labelKey: 'admin_nav.group_site',
		items: [
			{id: 'site-config', link: '/admin/site-config', labelKey: 'admin_nav.site_config', Icon: GearSix},
			{id: 'tools', link: '/admin/tools', labelKey: 'admin_nav.tools', Icon: Wrench},
			{id: 'smart-telemetry', link: '/admin/smart-telemetry', labelKey: 'admin_nav.smart_telemetry', Icon: Cube},
			{id: 'magnet-telemetry', link: '/admin/magnet-telemetry', labelKey: 'admin_nav.magnet_telemetry', Icon: Magnet},
			{id: 'crashes', link: '/admin/crashes', labelKey: 'admin_nav.crashes', Icon: Bug},
			{id: 'audit-log', link: '/admin/audit-log', labelKey: 'admin_nav.audit_log', Icon: ClockCounterClockwise},
		],
	},
];

const ALL_ITEMS = NAV_GROUPS.flatMap((group) => group.items);

interface Props {
	path: string;
	children: React.ReactNode;
}

export default function Admin(props: Props) {
	const {path, children} = props;
	// /admin/users/<id> belongs to Users.
	const page = path.split('/')[2];
	const me = useMe();
	const {t} = useTranslation();
	const [open, setOpen] = React.useState(false);
	const dropdownRef = React.useRef<HTMLDivElement>(null);

	React.useEffect(() => {
		if (!open) return;
		function handleClickOutside(e: MouseEvent) {
			if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
				setOpen(false);
			}
		}
		function handleEscape(e: KeyboardEvent) {
			if (e.key === 'Escape') setOpen(false);
		}
		document.addEventListener('mousedown', handleClickOutside);
		document.addEventListener('keydown', handleEscape);
		return () => {
			document.removeEventListener('mousedown', handleClickOutside);
			document.removeEventListener('keydown', handleEscape);
		};
	}, [open]);

	// Competition management moved to the standalone /organizer pages; mods no
	// longer reach /admin/* at all (see server/router.tsx), so admin-only here.
	if (!me?.admin) {
		return null;
	}

	const active = ALL_ITEMS.find((item) => item.id === page) ?? ALL_ITEMS[0];

	// One list, two shapes: the desktop rail and the phone dropdown panel.
	function renderGroups(onPick?: () => void) {
		return NAV_GROUPS.map((group, index) => (
			<div key={group.labelKey ?? index} className={b('group')}>
				{group.labelKey && <div className={b('group-label')}>{t(group.labelKey)}</div>}
				{group.items.map(({id, link, labelKey, Icon}) => (
					<Link key={id} to={link} className={b('item', {active: id === active.id})} onClick={onPick}>
						<Icon size={18} weight={id === active.id ? 'fill' : 'regular'} className={b('item-icon')} />
						<span className={b('item-label')}>{t(labelKey)}</span>
					</Link>
				))}
			</div>
		));
	}

	const ActiveIcon = active.Icon;

	return (
		<div className={b()}>
			<PageTitle pageName="Admin">
				<div className={b('dropdown')} ref={dropdownRef}>
					<button
						type="button"
						className={b('dropdown-trigger', {open})}
						aria-expanded={open}
						onClick={() => setOpen((v) => !v)}
					>
						<ActiveIcon size={18} weight="fill" />
						<span className={b('dropdown-trigger-label')}>{t(active.labelKey)}</span>
						<CaretDown size={16} weight="bold" className={b('dropdown-trigger-caret', {open})} />
					</button>
					{open && <div className={b('dropdown-panel')}>{renderGroups(() => setOpen(false))}</div>}
				</div>
			</PageTitle>
			<div className={b('layout')}>
				<nav className={b('rail')} aria-label="Admin">
					{renderGroups()}
				</nav>
				<div className={b('content')}>{children}</div>
			</div>
		</div>
	);
}
