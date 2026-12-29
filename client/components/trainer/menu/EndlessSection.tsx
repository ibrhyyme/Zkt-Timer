/**
 * EndlessSection: the smart cube practices without a stop, for getting faster at what one knows. The
 * categories used most stand here by name, the others behind "Other" in a window; OLL to PLL is a row
 * of its own.
 */
import React, {useEffect} from 'react';
import {useDispatch} from 'react-redux';
import {Link} from 'react-router-dom';
import {useTranslation} from 'react-i18next';
import {CaretDown} from 'phosphor-react';
import block from '../../../styles/bem';
import {openModal} from '../../../actions/general';
import {markFeatureTipSeen} from '../../../lib/feature_tips/store';
import {categoryDisplayName} from '../../../util/trainer/catalog';
import {DRILL_PICTURE, drillTitle, ENDLESS_MAIN, endlessOther, endlessPath} from '../drills/drill_modes';
import type {EndlessGroup} from '../drills/drill_modes';
import CaseThumb from './CaseThumb';
import MenuRow from './MenuRow';
import type {MenuData} from './menu_data';
import './TrainerMenu.scss';

const b = block('trainer-menu');

/** Null: Roux is a name in every language. */
const GROUP_KEY: Record<EndlessGroup, string | null> = {
	last_layer: 'trainer.menu.endless_last_layer',
	last_pair: 'trainer.menu.endless_last_pair',
	roux: null,
};

interface OtherProps {
	/** Categories the library on this device has. */
	library: string[];
	/** Given by the modal: closes it. */
	onComplete?: () => void;
}

function EndlessOther({library, onComplete}: OtherProps) {
	const {t} = useTranslation();
	return (
		<div className={b('other')}>
			{endlessOther(library).map(({group, categories}) => {
				const nameKey = GROUP_KEY[group];
				return (
					<section key={group}>
						<h3 className={b('other-title')}>{nameKey ? t(nameKey) : 'Roux'}</h3>
						<div className={b('other-links')}>
							{categories.map((category) => (
								<Link key={category} className={b('row-link')} to={endlessPath(category)} onClick={() => onComplete()}>
									{categoryDisplayName(category)}
								</Link>
							))}
						</div>
					</section>
				);
			})}
		</div>
	);
}

export default function EndlessSection({data}: {data: MenuData | null}) {
	const {t} = useTranslation();
	const dispatch = useDispatch();
	const pll = data?.caseOf('PLL::F perm');

	useEffect(() => markFeatureTipSeen('endless'), []);

	const openOther = () => {
		dispatch(
			openModal(<EndlessOther library={Object.keys(data.categories)} />, {
				title: t('trainer.menu.endless'),
				width: 460,
				compact: true,
			})
		);
	};

	return (
		<section className={b('section')}>
			<h2 className={b('section-title')}>{t('trainer.menu.endless')}</h2>
			<div className={b('card', {list: true})}>
				<div className={b('row', {static: true})}>
					<span className={b('row-pic')}>
						<CaseThumb info={DRILL_PICTURE['endless-f2l']} className={b('row-case')} />
					</span>
					<span className={b('row-body')}>
						<span className={b('row-title')}>{t('trainer.menu.endless_desc')}</span>
						<span className={b('row-links', {six: true})}>
							{ENDLESS_MAIN.map((category) => (
								<Link key={category} className={b('row-link')} to={endlessPath(category)}>
									{category}
								</Link>
							))}
							<button type="button" className={b('row-link')} disabled={!data} onClick={openOther}>
								{t('trainer.menu.endless_other')}
								<CaretDown size={12} weight="bold" aria-hidden="true" />
							</button>
						</span>
					</span>
				</div>
				<MenuRow
					to="/trainer/oll-to-pll"
					picture={pll ? <CaseThumb info={pll} className={b('row-case')} /> : null}
					title={drillTitle('oll-to-pll', t)}
					detail={t('trainer.drill.flow_desc')}
				/>
			</div>
		</section>
	);
}
