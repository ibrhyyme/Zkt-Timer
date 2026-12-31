import htmlTemplate, {HtmlPagePayload} from '../html_template';

const tag = (html: string) => ({toString: () => html});

const payload: HtmlPagePayload = {
	html: '<main>app</main>',
	cleanState: '{}',
	helmet: {
		title: tag('<title>t</title>'),
		meta: tag(''),
		link: tag(''),
		script: tag('<script data-react-helmet="true" type="application/ld+json">{}</script>'),
	} as any,
	distBase: '/dist',
	resourceBase: '/public',
	cssFileName: 'app.min.css',
	jsFileName: 'app.min.js',
	lang: 'en',
	path: '/',
	hasLoadingCover: true,
};

const scriptTags = (html: string): string[] => html.match(/<script[^>]*>/g) || [];

// Under a nonce policy a script tag without the nonce does not run, and the page stays blank.
describe('the page template', () => {
	it('puts the nonce on every script that runs', () => {
		const running = scriptTags(htmlTemplate({...payload, nonce: 'abc+/=='})).filter(
			(script) => !script.includes('application/ld+json')
		);
		expect(running).toHaveLength(5);
		for (const script of running) expect(script).toContain(' nonce="abc+/=="');
	});

	it('is the same page without one', () => {
		process.env.RELEASE_NAME = 'test';
		const plain = htmlTemplate(payload);
		expect(plain).not.toContain('nonce');
		expect(htmlTemplate({...payload, nonce: 'abc+/=='}).split(' nonce="abc+/=="').join('')).toBe(plain);
	});
});
