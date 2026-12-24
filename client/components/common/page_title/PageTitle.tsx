import React, { ReactNode } from 'react';
import './PageTitle.scss';
import block from '../../../styles/bem';
import MobileNav from '../../layout/nav/mobile_nav/MobileNav';
import AccountDropdown from '../../layout/nav/account_dropdown/AccountDropdown';

const b = block('page-title');

interface Props {
	pageName: string;
	children?: ReactNode;
	icon?: string;
	inline?: boolean;
	/** Keep the title on a computer too (K6: a content page carries one 30px title on
	 * every screen). Without it the title is phone-only, as the top nav names the page. */
	desktop?: boolean;
	/** False when the page has its own h1 in the content: this bar then only names the page. */
	heading?: boolean;
}

export default function PageTitle(props: Props) {
	const { pageName, children, icon, inline, desktop, heading = true } = props;
	const Title = heading ? 'h1' : 'div';

	let iconBody = null;
	if (icon) {
		iconBody = <i className={icon} />;
	}

	return (
		<div className={b({ inline: !!inline, desktop: !!desktop })}>
			<Title className={b('title')}>
				<span className={b('title-text')}>
					{iconBody}
					{pageName}
				</span>
				<div className={b('mobile-cluster')}>
					<MobileNav />
					<div className="zt-page-title--account-dropdown-mobile">
						<AccountDropdown />
					</div>
				</div>
			</Title>

			{children ? <div className={b('content')}>{children}</div> : null}
		</div>
	);
}
