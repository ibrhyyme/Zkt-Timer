/**
 * Announcements are stored as plain text, and older app versions show that text as it is. This
 * reads the shape out of it: a short line in capitals is a section heading, lines starting with
 * "- " are a list, the rest are paragraphs.
 *
 * Japanese, Chinese, Korean, Thai and Hindi have no capitals. There a heading is a short line
 * without sentence punctuation that opens a block and has its text right under it, and it takes
 * at least two of them in one announcement: a single such line may be a greeting.
 */

export type AnnouncementBlock = {type: 'text'; text: string} | {type: 'list'; items: string[]};

export interface AnnouncementSection {
	heading?: string;
	blocks: AnnouncementBlock[];
}

const MAX_HEADING_LENGTH = 60;
const MAX_CASELESS_HEADING_LENGTH = 40;
const BULLET = /^\s*[-•]\s+(?=\S)/;
/** An address, or a [text](/path) link: a heading is drawn as it is, so it cannot carry one. */
const LINK_IN_LINE = /https?:\/\/|\]\(/i;
const SENTENCE_MARK = /[.,!?;:…。、，！？；：｡।"“”「」]/;

function isCapitalsLine(line: string): boolean {
	return (
		line.length <= MAX_HEADING_LENGTH &&
		(line.match(/\p{Lu}/gu) || []).length >= 2 &&
		!/\p{Ll}/u.test(line) &&
		// A caseless script with an abbreviation in it ("PLL 연습") goes by the other rule.
		!/\p{Lo}/u.test(line)
	);
}

function isCaselessLine(line: string): boolean {
	return line.length <= MAX_CASELESS_HEADING_LENGTH && /\p{Lo}/u.test(line) && !SENTENCE_MARK.test(line);
}

/** Indexes of the lines that are section headings. */
function findHeadings(lines: string[]): Set<number> {
	const capitals: number[] = [];
	const caseless: number[] = [];

	lines.forEach((raw, i) => {
		const line = raw.trim();
		if (!line || BULLET.test(raw) || LINK_IN_LINE.test(line)) return;
		if (i > 0 && lines[i - 1].trim()) return;
		// Capitals at the very end are a shout ("TEŞEKKÜRLER!"), not a heading.
		if (!lines.slice(i + 1).some((next) => next.trim())) return;

		if (isCapitalsLine(line)) capitals.push(i);
		else if (isCaselessLine(line) && lines[i + 1].trim()) caseless.push(i);
	});

	return new Set(capitals.length + caseless.length >= 2 ? [...capitals, ...caseless] : capitals);
}

export function parseAnnouncement(content: string): AnnouncementSection[] {
	const lines = (content || '').replace(/\r\n?/g, '\n').split('\n');
	const headings = findHeadings(lines);
	const sections: AnnouncementSection[] = [];
	let blocks: AnnouncementBlock[] = [];
	let paragraph: string[] = [];

	function endParagraph() {
		if (paragraph.length) blocks.push({type: 'text', text: paragraph.join('\n')});
		paragraph = [];
	}

	function startSection(heading?: string) {
		endParagraph();
		blocks = [];
		sections.push(heading === undefined ? {blocks} : {heading, blocks});
	}

	startSection();
	lines.forEach((line, i) => {
		if (headings.has(i)) {
			startSection(line.trim());
		} else if (!line.trim()) {
			endParagraph();
		} else if (BULLET.test(line)) {
			endParagraph();
			const item = line.replace(BULLET, '').trim();
			const last = blocks[blocks.length - 1];
			if (last?.type === 'list') last.items.push(item);
			else blocks.push({type: 'list', items: [item]});
		} else {
			paragraph.push(line.trimEnd());
		}
	});
	endParagraph();

	// A paragraph after the closing list ("not sure where to start? ...") is about the whole
	// announcement, not about the last section.
	const last = sections[sections.length - 1];
	const count = last.blocks.length;
	if (last.heading && count >= 2 && last.blocks[count - 1].type === 'text' && last.blocks[count - 2].type === 'list') {
		sections.push({blocks: [last.blocks.pop()]});
	}

	return sections.filter((section) => section.heading || section.blocks.length);
}

/** Below this the whole announcement is a glance; a section list would only take room. */
const MIN_HEADINGS_FOR_NAV = 4;

export function hasSectionNav(content: string): boolean {
	return parseAnnouncement(content).filter((section) => section.heading).length >= MIN_HEADINGS_FOR_NAV;
}
