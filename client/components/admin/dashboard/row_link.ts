import React from 'react';

/** A row that opens something (a member's admin page, a day), by mouse or keyboard. */
export function rowLinkProps(open: () => void) {
	return {
		role: 'link' as const,
		tabIndex: 0,
		onClick: open,
		onKeyDown: (e: React.KeyboardEvent) => {
			if (e.key === 'Enter' || e.key === ' ') {
				e.preventDefault();
				open();
			}
		},
	};
}
