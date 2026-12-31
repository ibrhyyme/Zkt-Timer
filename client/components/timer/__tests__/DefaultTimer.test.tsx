let mockMe: unknown = null;
let mockProps: {infoBelow?: boolean} = {};
jest.mock('../Timer', () => ({
	__esModule: true,
	default: (props: {infoBelow?: boolean}) => {
		mockProps = props;
		return null;
	},
}));
jest.mock('../../../util/hooks/useMe', () => ({useMe: () => mockMe}));
jest.mock('../../../util/hooks/useGeneral', () => ({useGeneral: () => false}));
jest.mock('../../../util/hooks/useSettings', () => ({useSettings: () => null}));
jest.mock('../../../util/hooks/useActiveSessionId', () => ({useActiveSessionId: () => 's1'}));
jest.mock('../../../util/hooks/useSolveDb', () => ({useSolveDb: () => undefined}));
jest.mock('../../../db/solves/query', () => ({buildBucketFilter: () => ({})}));

import React from 'react';
import ReactDOM from 'react-dom/server';
import {I18nextProvider} from 'react-i18next';
import {SUPPORTED_LANGUAGES} from '../../../../shared/i18n_language';
import {createI18nInstance} from '../../../../server/i18n_server';
import DefaultTimer from '../DefaultTimer';

function infoBelow(i18n: ReturnType<typeof createI18nInstance>): boolean | undefined {
	ReactDOM.renderToStaticMarkup(
		<I18nextProvider i18n={i18n}>
			<DefaultTimer />
		</I18nextProvider>
	);
	return mockProps.infoBelow;
}

describe('the text under the timer', () => {
	beforeAll(() => {
		(global as any).CSS = {supports: () => true};
	});

	afterAll(() => {
		delete (global as any).CSS;
	});

	afterEach(() => {
		mockMe = null;
	});

	it('is there for a visitor in every language but Vietnamese', () => {
		const without = SUPPORTED_LANGUAGES.filter((lang) => !infoBelow(createI18nInstance(lang)));
		expect(without).toEqual(['vi']);
	});

	it('follows a language change', async () => {
		const i18n = createI18nInstance('en');
		expect(infoBelow(i18n)).toBe(true);
		await i18n.changeLanguage('vi');
		expect(infoBelow(i18n)).toBe(false);
		await i18n.changeLanguage('tr');
		expect(infoBelow(i18n)).toBe(true);
	});

	it('is not there for an account', () => {
		mockMe = {id: 'u1'};
		expect(infoBelow(createI18nInstance('en'))).toBe(false);
	});
});
