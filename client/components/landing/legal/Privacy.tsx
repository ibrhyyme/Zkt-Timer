import React from 'react';
import {useTranslation} from 'react-i18next';
import {useHistory, useLocation} from 'react-router-dom';
import {ArrowLeft} from 'phosphor-react';
import './Legal.scss';
import block from '../../../styles/bem';
import {isNative} from '../../../util/platform';
import {useSiteConfig} from '../../../util/hooks/useSiteConfig';
import Header from '../../layout/header/Header';

const b = block('landing-legal');

export default function Privacy() {
	const {t, i18n} = useTranslation();
	const history = useHistory();
	const location = useLocation();
	// The solve video is described once it is open to everyone (solve_video_enabled).
	const solveVideo = !!useSiteConfig()?.solve_video_enabled;
	const isNonTurkish = !i18n.language?.startsWith('tr');

	return (
		<div className={b()}>
			<Header path={location.pathname} />
			{isNative() && (
				<button type="button" className={b('back-btn')} onClick={() => history.goBack()}>
					<ArrowLeft weight="bold" size={20} />
				</button>
			)}
			<h1>{t('privacy.title')}</h1>
			{/* App + developer identity — required by Google Play (privacy policy must name the
			    app or the legal entity from the Play listing). */}
			<p className={b('identity')}>{t('privacy.app_identity')}</p>
			<p>{t(solveVideo ? 'privacy.last_update_solve_video' : 'privacy.last_update')}</p>
			<p dangerouslySetInnerHTML={{__html: t('privacy.intro_1')}} />
			<p>{t('privacy.intro_2')}</p>

			<h2>{t('privacy.section_1_title')}</h2>
			<p>{t('privacy.section_1_text')}</p>

			<h2>{t('privacy.section_2_title')}</h2>
			<p>{t('privacy.section_2_text')}</p>
			<ul>
				<li>{t('privacy.section_2_item_1')}</li>
				<li>{t('privacy.section_2_item_2')}</li>
				<li>{t('privacy.section_2_item_3')}</li>
				<li>{t('privacy.section_2_item_4')}</li>
				<li>{t('privacy.section_2_item_5')}</li>
				<li>{t('privacy.section_2_item_6')}</li>
				<li>{t('privacy.section_2_item_7')}</li>
				<li>{t('privacy.section_2_item_8')}</li>
				<li>{t('privacy.section_2_item_9')}</li>
				<li>{t('privacy.section_2_item_10')}</li>
				<li>{t('privacy.section_2_item_11')}</li>
			</ul>

			<h2>{t('privacy.section_3_title')}</h2>
			<p>{t('privacy.section_3_text')}</p>
			<ul>
				<li dangerouslySetInnerHTML={{__html: t('privacy.section_3_item_1')}} />
				<li dangerouslySetInnerHTML={{__html: t('privacy.section_3_item_2')}} />
				<li dangerouslySetInnerHTML={{__html: t('privacy.section_3_item_3')}} />
				<li dangerouslySetInnerHTML={{__html: t('privacy.section_3_item_4')}} />
				<li dangerouslySetInnerHTML={{__html: t('privacy.section_3_item_5')}} />
				<li dangerouslySetInnerHTML={{__html: t('privacy.section_3_item_6')}} />
				<li dangerouslySetInnerHTML={{__html: t('privacy.section_3_item_7')}} />
				<li dangerouslySetInnerHTML={{__html: t('privacy.section_3_item_8')}} />
				<li dangerouslySetInnerHTML={{__html: t(solveVideo ? 'privacy.section_3_item_9_solve_video' : 'privacy.section_3_item_9')}} />
				<li dangerouslySetInnerHTML={{__html: t('privacy.section_3_item_10')}} />
			</ul>

			<h2>{t('privacy.section_4_title')}</h2>
			<p>{t('privacy.section_4_text')}</p>
			<ul>
				<li>{t('privacy.section_4_item_1')}</li>
				<li>{t('privacy.section_4_item_2')}</li>
				<li>{t('privacy.section_4_item_3')}</li>
				<li>{t('privacy.section_4_item_4')}</li>
				<li>{t('privacy.section_4_item_5')}</li>
			</ul>
			<p>{t('privacy.section_4_footer')}</p>

			<h2>{t('privacy.section_5_title')}</h2>
			<p>{t('privacy.section_5_text')}</p>
			<ul>
				<li>{t('privacy.section_5_item_1')}</li>
				<li>{t('privacy.section_5_item_2')}</li>
				<li>{t('privacy.section_5_item_3')}</li>
				<li>{t('privacy.section_5_item_4')}</li>
				<li>{t('privacy.section_5_item_5')}</li>
				<li>{t('privacy.section_5_item_6')}</li>
				<li>{t('privacy.section_5_item_7')}</li>
				<li>{t('privacy.section_5_item_8')}</li>
				<li>{t('privacy.section_5_item_9')}</li>
				<li>{t('privacy.section_5_item_10')}</li>
			</ul>
			<p>{t('privacy.section_5_footer')}</p>
			<p>{t('privacy.section_5_international')}</p>

			<h2>{t('privacy.public_title')}</h2>
			<p>{t('privacy.public_text')}</p>
			<ul>
				<li>{t('privacy.public_item_1')}</li>
				<li>{t('privacy.public_item_2')}</li>
				<li>{t('privacy.public_item_3')}</li>
			</ul>
			<p>{t('privacy.public_note')}</p>

			<h2>{t('privacy.retention_title')}</h2>
			<ul>
				<li>{t('privacy.retention_item_1')}</li>
				<li>{t('privacy.retention_item_2')}</li>
				<li>{t('privacy.retention_item_3')}</li>
				<li>{t('privacy.retention_item_4')}</li>
				<li>{t('privacy.retention_item_5')}</li>
				<li>{t('privacy.retention_item_6')}</li>
				<li>{t('privacy.retention_item_7')}</li>
			</ul>

			<h2>{t('privacy.children_title')}</h2>
			<p>{t('privacy.children_text')}</p>

			<h2>{t('privacy.section_6_title')}</h2>
			<p>{t('privacy.section_6_text')}</p>
			<ul>
				<li>{t('privacy.section_6_item_1')}</li>
				<li>{t('privacy.section_6_item_2')}</li>
				<li>{t('privacy.section_6_item_3')}</li>
				<li>{t('privacy.section_6_item_4')}</li>
				<li>{t('privacy.section_6_item_5')}</li>
				<li>{t('privacy.section_6_item_6')}</li>
				<li>{t('privacy.section_6_item_7')}</li>
				<li>{t('privacy.section_6_item_8')}</li>
			</ul>
			<p dangerouslySetInnerHTML={{__html: t('privacy.section_6_contact')}} />

			{/* Direct messages get their own section because the rules differ from the rest
			    of the data we hold: nobody reads them, they expire, and the only route by
			    which staff ever see message text is a report the user files themselves. */}
			<h2>{t('privacy.messaging_title')}</h2>
			<p>{t('privacy.messaging_text')}</p>
			<ul>
				<li>{t('privacy.messaging_item_1')}</li>
				<li>{t('privacy.messaging_item_2')}</li>
				<li>{t('privacy.messaging_item_3')}</li>
				<li>{t('privacy.messaging_item_4')}</li>
				<li>{t('privacy.messaging_item_5')}</li>
				<li>{t('privacy.messaging_item_6')}</li>
			</ul>

			<hr />

			<h2 className={b('part-title')}>{t('privacy.cookie_title')}</h2>
			<p>{t('privacy.cookie_intro')}</p>

			<h2>{t('privacy.cookie_section_1_title')}</h2>
			<p>{t('privacy.cookie_section_1_text')}</p>

			<h2>{t('privacy.cookie_section_2_title')}</h2>
			<ul>
				<li dangerouslySetInnerHTML={{__html: t('privacy.cookie_section_2_item_1')}} />
				<li dangerouslySetInnerHTML={{__html: t('privacy.cookie_section_2_item_2')}} />
				<li dangerouslySetInnerHTML={{__html: t('privacy.cookie_section_2_item_3')}} />
				<li dangerouslySetInnerHTML={{__html: t('privacy.cookie_section_2_item_4')}} />
				<li dangerouslySetInnerHTML={{__html: t('privacy.cookie_section_2_item_5')}} />
			</ul>

			<h2>{t('privacy.cookie_section_3_title')}</h2>
			<p>{t('privacy.cookie_section_3_text')}</p>
			<p dangerouslySetInnerHTML={{__html: t('privacy.cookie_contact')}} />

			{isNonTurkish && (
				<>
					<hr />
					<p><em>{t('privacy.legal_notice')}</em></p>
				</>
			)}
		</div>
	);
}
