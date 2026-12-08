import React from 'react';
import block from '../../../styles/bem';
import './AdminTag.scss';

const b = block('admin-tag');

/**
 * Says next to a name that the person writing is from the ZKT Timer team. The ring on
 * the avatar already hints at it, but a message from an admin has to read as official
 * at a glance in the conversation header too (owner, 2026-12-09).
 */
export default function AdminTag({user}: {user?: {admin?: boolean | null} | null}) {
	if (!user?.admin) return null;
	return <span className={b()}>Admin</span>;
}
