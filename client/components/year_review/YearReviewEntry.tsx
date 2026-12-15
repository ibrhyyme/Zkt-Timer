import React from 'react';
import { useTranslation } from 'react-i18next';
import block from '../../styles/bem';
import Button from '../common/button/Button';
import { isYearReviewSeason, YEAR_REVIEW_YEAR } from '../../lib/year_review/slides';
import './YearReview.scss';

const b = block('year-entry');

/**
 * The year in review's way in on your own profile: a card above the bio for the season
 * (until YEAR_REVIEW_UNTIL), drawn with the profile so nothing moves in after it.
 */
export default function YearReviewEntry() {
	const { t } = useTranslation();
	if (!isYearReviewSeason()) return null;
	const year = YEAR_REVIEW_YEAR;

	return (
		<div className={b()}>
			<div className={b('mark')} aria-hidden="true">
				{String(year).slice(2)}
			</div>
			<div className={b('body')}>
				<span className={b('title')}>{t('year_review.entry_title', { year })}</span>
				<span className={b('text')}>{t('year_review.entry_text')}</span>
			</div>
			<Button primary small text={t('year_review.entry_button')} to={`/year/${year}`} />
		</div>
	);
}
