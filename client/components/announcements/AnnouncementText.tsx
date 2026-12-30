import React, {useId} from 'react';
import {AnnouncementSection} from '../../util/announcement_text';
import {renderRichText} from '../../util/rich_text';
import block from '../../styles/bem';
import './AnnouncementText.scss';

const b = block('announcement-text');

interface Props {
	sections: AnnouncementSection[];
	/** Takes the links to our own pages; without it they load the page. */
	openPath?: (path: string) => void;
}

/** The text of an announcement in its sections. The admin form's preview draws the same thing. */
export default function AnnouncementText({sections, openPath}: Props) {
	const id = useId();

	return (
		<div className={b()}>
			{sections.map((section, i) => {
				const headingId = `${id}-${i}`;
				return (
					<section
						key={i}
						className={b('section')}
						data-section={i}
						aria-labelledby={section.heading ? headingId : undefined}
					>
						{section.heading && (
							<h3 id={headingId} className={b('heading')} tabIndex={-1}>
								{section.heading}
							</h3>
						)}
						{section.blocks.map((item, j) =>
							item.type === 'list' ? (
								<ul key={j} className={b('list')}>
									{item.items.map((text, k) => (
										<li key={k}>{renderRichText(text, openPath)}</li>
									))}
								</ul>
							) : (
								<p key={j} className={b('paragraph')}>
									{renderRichText(item.text, openPath)}
								</p>
							)
						)}
					</section>
				);
			})}
		</div>
	);
}
