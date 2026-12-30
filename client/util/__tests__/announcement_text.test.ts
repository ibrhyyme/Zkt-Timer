import {hasSectionNav, parseAnnouncement} from '../announcement_text';

const headings = (text: string) => parseAnnouncement(text).map((s) => s.heading);

describe('parseAnnouncement', () => {
	it('reads headings, paragraphs, a list and the closing line', () => {
		expect(
			parseAnnouncement('Giriş cümlesi.\n\nSONSUZ\nBir vaka biter.\nYenisi gelir.\n\nKÜÇÜK YENİLİKLER\n- Bir\n- İki\n\nNereden başlayacağını bilmiyorsan sor.')
		).toEqual([
			{blocks: [{type: 'text', text: 'Giriş cümlesi.'}]},
			{heading: 'SONSUZ', blocks: [{type: 'text', text: 'Bir vaka biter.\nYenisi gelir.'}]},
			{heading: 'KÜÇÜK YENİLİKLER', blocks: [{type: 'list', items: ['Bir', 'İki']}]},
			{blocks: [{type: 'text', text: 'Nereden başlayacağını bilmiyorsan sor.'}]},
		]);
	});

	it('takes a heading with a blank line under it, and Windows line ends', () => {
		expect(headings('YENİLİKLER\r\n\r\n- Bir\r\n- İki')).toEqual(['YENİLİKLER']);
	});

	it.each([
		['ja', '全員が使えます。\n\nエンドレス\n次のケースが出ます。\n\nアタック\n1つのタイムで揃えます。'],
		['zh', '向所有人开放。\n\n无尽\n马上出现下一个。\n\n挑战\n打破纪录。'],
		['ko', '모두에게 열었어요.\n\n무한\n다음 상황이 나와요.\n\n어택\n기록을 깨 보세요.'],
		['th', 'เปิดให้ทุกคน\n\nไม่รู้จบ\nเคสใหม่มาทันที\n\nATTACK\nทำลายสถิติ'],
		['hi', 'सबके लिए।\n\nएंडलेस\nअगला आ जाता है।\n\nअटैक\nरिकॉर्ड तोड़ें।'],
	])('finds headings in a script without capitals: %s', (_lang, text) => {
		expect(headings(text)).toEqual([undefined, expect.any(String), expect.any(String)]);
	});

	it.each([
		['a plain announcement', 'ZKT Timer 1 milyon çözümü geçti.\n\nKutlamak için 7 gün Pro veriyoruz. Kod: 1MILLION\n\n"Detayları Gör"e bas.'],
		['one greeting line in Japanese', 'みなさんへ\nZKT Timerに新しい機能があります。'],
		['a code on its own line', 'Kodun:\n1MILLION\nhemen kullan.'],
		['capitals at the end', 'Güncelleme yayında.\n\nTEŞEKKÜRLER'],
		['a shouted sentence longer than a heading', 'BU HAFTA SUNUCU BAKIMI VAR VE UYGULAMA BİR SAAT BOYUNCA KAPALI KALACAK\nAyrıntı aşağıda.'],
	])('leaves %s as text', (_name, text) => {
		expect(headings(text).filter(Boolean)).toEqual([]);
	});

	it.each([
		['ja', '全員が使えます。\n\n[ヘルプ](/help)\n次のケースが出ます。\n\nアタック\n1つのタイムで揃えます。\n\n記録\n更新します。'],
		['zh', '向所有人开放。\n\n[帮助](/help)\n马上出现下一个。\n\n挑战\n打破纪录。\n\n记录\n更新。'],
		['ko', '모두에게 열었어요.\n\n[도움말](/help)\n다음 상황이 나와요.\n\n어택\n기록을 깨 보세요.\n\n기록\n새로워요.'],
		['th', 'เปิดให้ทุกคน\n\n[ช่วยเหลือ](/help)\nเคสใหม่มาทันที\n\nโจมตี\nทำลายสถิติ\n\nสถิติ\nใหม่ทุกวัน'],
		['hi', 'सबके लिए।\n\n[मदद](/help)\nअगला आ जाता है।\n\nअटैक\nरिकॉर्ड तोड़ें।\n\nरिकॉर्ड\nनया।'],
		['tr, in capitals', 'Giriş.\n\n[YARDIM](/HELP)\nmetin\n\nBİR\nmetin\n\nİKİ\nmetin'],
	])('leaves a line that is a link as text: %s', (_lang, text) => {
		const sections = parseAnnouncement(text);
		expect(sections.map((s) => s.heading)).toEqual([undefined, expect.any(String), expect.any(String)]);
		expect(JSON.stringify(sections[0].blocks)).toMatch(/\]\(\/help\)/i);
	});

	it('keeps every word of a plain text and its line breaks', () => {
		expect(parseAnnouncement('Bir\nİki\n\nÜç https://zktimer.app')).toEqual([
			{blocks: [{type: 'text', text: 'Bir\nİki'}, {type: 'text', text: 'Üç https://zktimer.app'}]},
		]);
	});

	it('returns nothing for an empty text', () => {
		expect(parseAnnouncement('')).toEqual([]);
	});
});

describe('hasSectionNav', () => {
	it('asks for four headings', () => {
		const text = (n: number) => Array.from({length: n}, (_, i) => `BÖLÜM ${'ABCD'[i]}\nmetin`).join('\n\n');
		expect(hasSectionNav(text(3))).toBe(false);
		expect(hasSectionNav(text(4))).toBe(true);
	});
});
