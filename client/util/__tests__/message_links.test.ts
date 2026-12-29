import {firstYoutubeVideo, inAppPage, parseMessageBody, toSafeHref, youtubeVideoId} from '../message-links';
import {SUPPORTED_LANGUAGES} from '../../../shared/i18n_language';

const links = (body: string) =>
	parseMessageBody(body)
		.filter((s) => s.type === 'link')
		.map((s) => (s as any).href);

const rebuilt = (body: string) =>
	parseMessageBody(body)
		.map((s) => (s.type === 'link' ? s.label : s.value))
		.join('');

describe('parseMessageBody', () => {
	it('leaves plain text alone', () => {
		expect(parseMessageBody('R U R\' U\' merhaba')).toEqual([{type: 'text', value: "R U R' U' merhaba"}]);
	});

	it('finds an http url in the middle of a sentence', () => {
		expect(links('bak buna https://example.com/a?b=1 guzelmis')).toEqual(['https://example.com/a?b=1']);
	});

	it('accepts a bare www host and gives it a scheme', () => {
		expect(links('www.zktimer.app adresine bak')).toEqual(['https://www.zktimer.app/']);
	});

	it('keeps sentence punctuation out of the address', () => {
		expect(links('sitesi https://example.com.')).toEqual(['https://example.com/']);
		expect(links('buraya bak: https://example.com/x, sonra')).toEqual(['https://example.com/x']);
	});

	it('keeps a closing bracket that belongs to the url', () => {
		expect(links('https://tr.wikipedia.org/wiki/Kup_(oyun)')).toEqual(['https://tr.wikipedia.org/wiki/Kup_(oyun)']);
	});

	it('drops a closing bracket that belongs to the sentence', () => {
		expect(links('(bak https://example.com/x)')).toEqual(['https://example.com/x']);
	});

	it('never loses a character of the original body', () => {
		const bodies = [
			'bak buna https://example.com/a?b=1 guzelmis',
			'(bak https://example.com/x) sonra www.zktimer.app.',
			'link yok burada',
			'https://a.com https://b.com arka arkaya',
			'3. adimda U R U\' R\' yap',
		];
		bodies.forEach((body) => expect(rebuilt(body)).toBe(body));
	});

	it('finds several links in one message', () => {
		expect(links('https://a.com ve https://b.com')).toEqual(['https://a.com/', 'https://b.com/']);
	});

	it('does not turn ordinary dotted words into links', () => {
		expect(links('3.adimda dosya.txt ve v1.2 surumu')).toEqual([]);
	});

	it('refuses schemes other than http and https', () => {
		// The pattern cannot match these, and the guard rejects them as well.
		expect(links('javascript:alert(1) ve data:text/html,<b>x</b>')).toEqual([]);
		expect(toSafeHref('javascript:alert(1)')).toBeNull();
	});

	it('treats a message that is only a link as one link', () => {
		expect(parseMessageBody('https://example.com')).toEqual([
			{type: 'link', href: 'https://example.com/', label: 'https://example.com'},
		]);
	});
});

describe('youtubeVideoId', () => {
	it('reads the id from every shape YouTube uses', () => {
		expect(youtubeVideoId('https://www.youtube.com/watch?v=dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ');
		expect(youtubeVideoId('https://youtu.be/dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ');
		expect(youtubeVideoId('https://www.youtube.com/shorts/dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ');
		expect(youtubeVideoId('https://m.youtube.com/watch?v=dQw4w9WgXcQ&t=90s')).toBe('dQw4w9WgXcQ');
		expect(youtubeVideoId('https://www.youtube.com/embed/dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ');
		expect(youtubeVideoId('https://youtu.be/dQw4w9WgXcQ?t=42')).toBe('dQw4w9WgXcQ');
	});

	it('ignores anything that is not a video', () => {
		expect(youtubeVideoId('https://www.youtube.com/@zktimer')).toBeNull();
		expect(youtubeVideoId('https://example.com/watch?v=dQw4w9WgXcQ')).toBeNull();
		expect(youtubeVideoId('https://www.youtube.com/watch?v=short')).toBeNull();
		expect(youtubeVideoId('not a url')).toBeNull();
	});

	it('does not fall for a lookalike host', () => {
		expect(youtubeVideoId('https://youtube.com.evil.tr/watch?v=dQw4w9WgXcQ')).toBeNull();
		expect(youtubeVideoId('https://notyoutube.com/watch?v=dQw4w9WgXcQ')).toBeNull();
	});
});

describe('firstYoutubeVideo', () => {
	it('cards only the first video in a message', () => {
		const segments = parseMessageBody('https://youtu.be/dQw4w9WgXcQ ve https://youtu.be/aQw4w9WgXcQ');
		expect(firstYoutubeVideo(segments)?.id).toBe('dQw4w9WgXcQ');
	});

	it('returns nothing when there is no video', () => {
		expect(firstYoutubeVideo(parseMessageBody('https://example.com'))).toBeNull();
	});
});

describe('our own addresses', () => {
	it('links a bare zktimer.app page and keeps the sentence around it', () => {
		const body = 'Hepsi zktimer.app/pro sayfasında, gerisi (zktimer.app/help).';
		expect(links(body)).toEqual(['https://zktimer.app/pro', 'https://zktimer.app/help']);
		expect(rebuilt(body)).toBe(body);
	});

	it.each([
		'zktimer.app.baska.com/pro',
		'xzktimer.app/pro',
		'ğzktimer.app/pro',
		'baska.zktimer.app/pro',
		'my-zktimer.app/pro',
		'zktimer.app@baska.com/pro',
		'biri@zktimer.app/pro',
		'zktimer.app',
	])('leaves %s as text', (body) => {
		expect(links(body)).toEqual([]);
		expect(rebuilt(body)).toBe(body);
	});

	it('opens the Pro page inside the native app, with or without the scheme', () => {
		expect(inAppPage(links('zktimer.app/pro')[0])).toBe('/pro');
		expect(inAppPage(links('https://zktimer.app/pro.')[0])).toBe('/pro');
	});

	it.each([...SUPPORTED_LANGUAGES])('the thank-you for buying Pro links exactly the Pro page in %s', (code) => {
		// eslint-disable-next-line @typescript-eslint/no-var-requires
		const {body} = require(`../../i18n/locales/${code}/translation.json`).pro_thanks;
		expect(links(body)).toEqual(['https://zktimer.app/pro']);
	});

	it.each([
		'zktimer.app/redeem?code=ABC',
		'zktimer.app/pro?code=ABC',
		'zktimer.app/pro#billing',
		'zktimer.app/pro/x',
		'zktimer.app/oauth/wca?code=1',
		'zktimer.app/help',
		'zktimer.app/login',
		'zktimer.app/account/connected-accounts',
		'http://zktimer.app/pro',
		'https://zktimer.app:8443/pro',
		'https://biri@zktimer.app/pro',
		'https://zktimer.app@baska.com/pro',
		'https://zktimer.app.baska.com/pro',
		'https://baska.com/pro',
	])('sends %s to the browser', (body) => {
		expect(links(body)).toHaveLength(1);
		expect(inAppPage(links(body)[0])).toBeNull();
	});
});
