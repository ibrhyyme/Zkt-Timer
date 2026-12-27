/**
 * TrainerModeHeader: the header every trainer page shares, also Online Battle's. A breadcrumb bar:
 * a round back button, then the path from the menu to this page ("Trainer / 3x3 / OLL"). Earlier
 * crumbs are links, the last one is the current page in bold. On a phone only the last crumb shows
 * next to the back button. The bar has no box: page background and a hairline, the type carries it.
 *
 * Center: a slot (study mode switch, efficiency type picker). Right: actions (borderless icon
 * buttons, `__btn`; filled `__ble` for the one primary action).
 */
import React, {ReactNode} from 'react';
import {CaretLeft, CaretRight} from 'phosphor-react';
import {useTranslation} from 'react-i18next';
import block from '../../../styles/bem';
import './TrainerModeHeader.scss';

const b = block('trainer-header');

export interface TrainerCrumb {
	label: string;
	/** Earlier crumbs are links; the last one is the current page and ignores this. */
	onClick?: () => void;
}

interface Props {
	onBack: () => void;
	/** Path from the menu to this page; the last crumb is the current page. */
	trail: TrainerCrumb[];
	/** Slot between the trail and the actions (study mode switch, efficiency type picker). */
	center?: ReactNode;
	actions?: ReactNode;
}

export default function TrainerModeHeader(props: Props) {
	const {onBack, trail, center, actions} = props;
	const {t} = useTranslation();
	const last = trail.length - 1;

	return (
		<div className={b()}>
			<div className={b('left')}>
				<button type="button" className={b('back')} onClick={onBack} aria-label={t('trainer.back')}>
					<CaretLeft size={18} weight="bold" />
				</button>
				<nav className={b('trail')} aria-label={t('trainer.hub.breadcrumb')}>
					{trail.map((crumb, i) => {
						const current = i === last;
						return (
							<React.Fragment key={i}>
								{i > 0 ? (
									<span className={b('sep')} aria-hidden="true">
										<CaretRight size={12} weight="bold" />
									</span>
								) : null}
								{current ? (
									<span className={b('crumb', {current: true})} aria-current="page" title={crumb.label}>
										<span className={b('crumb-text')}>{crumb.label}</span>
									</span>
								) : (
									<button type="button" className={b('crumb', {link: true})} onClick={crumb.onClick}>
										<span className={b('crumb-text')}>{crumb.label}</span>
									</button>
								)}
							</React.Fragment>
						);
					})}
				</nav>
			</div>
			{center ? <div className={b('center')}>{center}</div> : null}
			{actions ? <div className={b('actions')}>{actions}</div> : null}
		</div>
	);
}
