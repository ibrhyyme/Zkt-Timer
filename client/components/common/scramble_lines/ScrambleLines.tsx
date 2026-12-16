import React from 'react';
import './ScrambleLines.scss';
import block from '../../../styles/bem';

const b = block('scramble-lines');

/**
 * A scramble written in lines (Megaminx): the block sits where the text is aligned, and every
 * line in it starts at the same x, so the moves stand in columns as on a scramble sheet.
 * Centring each line on its own shifted the lines ending in U against those ending in U'.
 * A scramble without line breaks is returned as it is.
 */
export default function ScrambleLines({ scramble }: { scramble: string }) {
	if (!scramble || !scramble.includes('\n')) return <>{scramble}</>;
	const lines = scramble.split('\n').map((line) => line.trim());
	const longest = Math.max(...lines.map((line) => line.length));
	return (
		<span className={b()} style={{ '--zt-line-chars': longest } as React.CSSProperties}>
			{lines.join('\n')}
		</span>
	);
}
