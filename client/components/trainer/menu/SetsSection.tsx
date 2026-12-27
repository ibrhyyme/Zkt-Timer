/** SetsSection: the menu's way to My Sets and Community Sets. */
import React from 'react';
import {useTranslation} from 'react-i18next';
import {Plus, Stack, Storefront} from 'phosphor-react';
import block from '../../../styles/bem';
import {useMe} from '../../../util/hooks/useMe';
import {useMySets} from '../../../lib/alg_sets/store';
import {readAlgSetCache} from '../../../lib/alg_sets/cache';
import {COMMUNITY_PATH, MY_SETS_PATH} from '../../../util/trainer/url/trainer_url';
import CaseThumb from './CaseThumb';
import MenuRow from './MenuRow';
import './TrainerMenu.scss';

const b = block('trainer-menu');

export default function SetsSection() {
	const {t} = useTranslation();
	const me = useMe();
	const mySets = useMySets();
	// What this device knows, without a request: My Sets asks the server when it opens.
	const list = mySets.data ?? readAlgSetCache(me?.id).list;
	const sets = list ? [...list.own, ...list.saved.flatMap(({set}) => set ?? [])] : [];
	const covers = sets.flatMap((set) => set.preview).slice(0, 4);

	return (
		<section className={b('section', {sets: true})}>
			<h2 className={b('section-title')}>{t('trainer.menu.sets')}</h2>
			<div className={b('card', {list: true, pair: true})}>
				{sets.length ? (
					<MenuRow
						to={MY_SETS_PATH}
						picture={
							covers.length === 4 ? (
								<span className={b('row-four')}>
									{covers.map((item) => (
										<CaseThumb key={item.id} info={item} className={b('row-four-case')} />
									))}
								</span>
							) : (
								<Stack size={24} />
							)
						}
						title={t('trainer.sets.my_sets')}
						detail={sets.map((set) => set.name).join(', ')}
					/>
				) : (
					<MenuRow
						to={MY_SETS_PATH}
						picture={<Plus size={24} />}
						title={t('trainer.sets.new')}
						detail={t('trainer.hub.sets_feat1')}
					/>
				)}
				<MenuRow
					to={COMMUNITY_PATH}
					picture={<Storefront size={24} />}
					title={t('trainer.hub.community_title')}
					detail={t('trainer.hub.community_desc')}
				/>
			</div>
		</section>
	);
}
