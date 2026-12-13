import fs from 'fs';
import path from 'path';
import {ADMIN_AUDIT_ACTIONS} from '../../../../../shared/admin_audit';

// A new action without its name in every language would show the raw key in the log.
describe('every audit action has a name in all five languages', () => {
	for (const lang of ['tr', 'en', 'es', 'ru', 'zh']) {
		it(lang, () => {
			const file = path.join(__dirname, '../../../../i18n/locales', lang, 'translation.json');
			const audit = JSON.parse(fs.readFileSync(file, 'utf8')).admin_audit ?? {};
			const missing = ADMIN_AUDIT_ACTIONS.filter((a) => !audit[`action_${a}`]);
			expect(missing).toEqual([]);
		});
	}
});
