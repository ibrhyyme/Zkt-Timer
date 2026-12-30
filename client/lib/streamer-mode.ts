import { UserAccount } from '../../server/schemas/UserAccount.schema';

// Streamer Mode is a niche feature: only admins and these accounts may see/use the
// toggle. Single source of truth for that gate, reused by the header button, the mobile
// quick-settings toggle, the mirror class and Offline Battle. Account ids, not e-mails:
// this repo is public.
const STREAMER_USER_IDS = [
	'5e887eff-5976-4c1f-b248-20f98dcf721b', // algomert
	'951b1ffa-6d6f-427a-bffa-b8807620f9e7', // ABT
];

export function canUseStreamerMode(me?: UserAccount | null): boolean {
	return !!me && (me.admin || STREAMER_USER_IDS.includes(me.id));
}
