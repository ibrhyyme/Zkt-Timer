/**
 * Fills client/i18n/locales/<lang>/translation.json from the English file with Gemini.
 *
 *   node scripts/translate-locale.mjs <lang> [options]
 *
 * By default it translates only the keys the language is missing, key by key, so after
 * a new English key lands this one command fills it in every machine-translated language:
 *
 *   node scripts/translate-locale.mjs all            # every language in GLOSSARIES
 *   node scripts/translate-locale.mjs de             # one language
 *
 * Options:
 *   --redo=seo,welcome_cards   translate these key prefixes again even if present
 *   --only=seo                 limit the run to these key prefixes
 *   --count                    count input tokens only (free), no translation
 *   --model=gemini-3.8-flash   model id (default below)
 *   --resume=batches/<id>      collect a submitted job whose process died (one language)
 *   --batch                    send the first pass through the Batch API (half price, slower);
 *                              for whole-language runs, not for a few new keys
 *
 * The five hand-written languages (tr, en, es, ru, zh) are never touched: their copy is
 * written by hand (i18n-translation skill). Per-language terms and tone live in
 * scripts/translate-glossary.mjs.
 *
 * Needs GEMINI_API_KEY in the environment. The key is sent as a header, never printed.
 */

import fs from 'fs';
import path from 'path';
import {fileURLToPath} from 'url';
import {GLOSSARIES} from './translate-glossary.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LOCALES_DIR = path.join(__dirname, '../client/i18n/locales');
const HAND_WRITTEN = ['tr', 'en', 'es', 'ru', 'zh'];

const DEFAULT_MODEL = 'gemini-3.8-flash';
// USD per 1M tokens, standard tier, valid to 2026-12-31 (aistudio.google.com/docs/pricing).
// Output price includes thinking tokens.
const PRICES = {
	'gemini-3.8-flash': {input: 0.75, output: 3.75},
	'gemini-3-flash-preview': {input: 0.5, output: 3.0},
};
const BATCH_SOURCE_CHARS = 6000;
const CONCURRENCY = 4;
const MAX_RETRIES = 5;

// Keys whose value stays English in every language (i18n-translation skill).
const KEEP_ENGLISH = ['welcome_footer.copyright'];
// The admin's ready-made messages exist in Turkish and English only (owner, 2026-12-31).
const TR_EN_ONLY = 'admin_templates.items.';

const args = process.argv.slice(2);
const langArg = args.find((a) => !a.startsWith('--'));
const opt = (name) => {
	const hit = args.find((a) => a.startsWith(`--${name}`));
	if (!hit) return null;
	const eq = hit.indexOf('=');
	return eq === -1 ? true : hit.slice(eq + 1);
};
const prefixes = (value) => (typeof value === 'string' ? value.split(',').filter(Boolean) : []);
const REDO = prefixes(opt('redo'));
const ONLY = prefixes(opt('only'));
const COUNT_ONLY = !!opt('count');
const MODEL = typeof opt('model') === 'string' ? opt('model') : DEFAULT_MODEL;
// Batch API: half price, answered within 24 h (usually minutes). For whole-language runs.
const USE_BATCH = !!opt('batch') || !!opt('resume');
// Collect an already submitted job (name from the log) instead of paying for a new one.
const RESUME = typeof opt('resume') === 'string' ? opt('resume') : null;

if (!langArg) {
	console.error('Usage: node scripts/translate-locale.mjs <lang|all> [--redo=a,b] [--only=a,b] [--count]');
	process.exit(1);
}
const LANGS = langArg === 'all' ? Object.keys(GLOSSARIES) : langArg.split(',');
for (const lang of LANGS) {
	if (HAND_WRITTEN.includes(lang)) {
		console.error(`${lang} is written by hand; this script only fills machine-translated languages.`);
		process.exit(1);
	}
	if (!GLOSSARIES[lang]) {
		console.error(`No glossary for "${lang}" in scripts/translate-glossary.mjs.`);
		process.exit(1);
	}
}

const API_KEY = process.env.GEMINI_API_KEY;
if (!API_KEY) {
	console.error('GEMINI_API_KEY environment variable is required.');
	process.exit(1);
}
const API_BASE = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}`;

// ---------------------------------------------------------------------------
// Flatten / rebuild

/** Leaf paths in document order. Arrays keep their index as a path segment. */
function flatten(node, prefix = '', out = new Map()) {
	if (typeof node === 'string') {
		out.set(prefix, node);
	} else if (Array.isArray(node)) {
		node.forEach((v, i) => flatten(v, `${prefix}.${i}`, out));
	} else if (node && typeof node === 'object') {
		for (const [k, v] of Object.entries(node)) flatten(v, prefix ? `${prefix}.${k}` : k, out);
	}
	return out;
}

const PLURAL_RE = /^(.*)_(zero|one|two|few|many|other)$/;

/** CLDR plural categories i18next will ask for in `lang`, in i18next suffix order. */
function pluralCategories(lang) {
	const order = ['zero', 'one', 'two', 'few', 'many', 'other'];
	const cats = new Intl.PluralRules(lang).resolvedOptions().pluralCategories;
	return order.filter((c) => cats.includes(c));
}

/**
 * Rebuilds the target tree in English key order. Plural groups are written with the
 * target language's categories at the position of the English group.
 */
function rebuild(enNode, values, lang, prefix = '') {
	if (typeof enNode === 'string') return values.get(prefix);
	if (Array.isArray(enNode)) {
		const arr = enNode.map((v, i) => rebuild(v, values, lang, `${prefix}.${i}`));
		return arr.some((v) => v === undefined) ? undefined : arr;
	}
	const out = {};
	const doneGroups = new Set();
	for (const [k, v] of Object.entries(enNode)) {
		const full = prefix ? `${prefix}.${k}` : k;
		const m = typeof v === 'string' && k.match(PLURAL_RE);
		if (m && isPluralGroup(enNode, m[1])) {
			if (doneGroups.has(m[1])) continue;
			doneGroups.add(m[1]);
			for (const cat of pluralCategories(lang)) {
				const key = `${m[1]}_${cat}`;
				const val = values.get(prefix ? `${prefix}.${key}` : key);
				if (val !== undefined) out[key] = val;
			}
			continue;
		}
		const child = rebuild(v, values, lang, full);
		if (child !== undefined && !(typeof child === 'object' && !Array.isArray(child) && Object.keys(child).length === 0)) {
			out[k] = child;
		}
	}
	return out;
}

function isPluralGroup(obj, base) {
	return typeof obj[`${base}_one`] === 'string' && typeof obj[`${base}_other`] === 'string';
}

// ---------------------------------------------------------------------------
// Work items

/**
 * One item per English leaf, except plural groups, which become one item that asks for
 * every plural form the target language needs.
 */
function buildItems(en, enFlat) {
	const items = [];
	const seenGroups = new Set();
	for (const [key, text] of enFlat) {
		const m = key.match(PLURAL_RE);
		if (m) {
			const parentPath = m[1].split('.').slice(0, -1);
			const base = m[1].split('.').pop();
			let parent = en;
			for (const seg of parentPath) parent = parent?.[seg];
			if (parent && isPluralGroup(parent, base)) {
				if (seenGroups.has(m[1])) continue;
				seenGroups.add(m[1]);
				items.push({kind: 'plural', base: m[1], one: enFlat.get(`${m[1]}_one`), other: enFlat.get(`${m[1]}_other`)});
				continue;
			}
		}
		items.push({kind: 'text', key, en: text});
	}
	return items;
}

const matchesAny = (key, list) => list.some((p) => key === p || key.startsWith(`${p}.`));

function itemKey(item) {
	return item.kind === 'plural' ? item.base : item.key;
}

function needsWork(item, existing, lang) {
	const key = itemKey(item);
	if (ONLY.length && !matchesAny(key, ONLY)) return false;
	if (matchesAny(key, REDO)) return true;
	if (item.kind === 'plural') return pluralCategories(lang).some((c) => !existing.has(`${item.base}_${c}`));
	return !existing.has(item.key);
}

// ---------------------------------------------------------------------------
// Validation

const multiset = (s, re) => (s.match(re) || []).slice().sort().join('\u0000');
const PLACEHOLDER_RE = /\{\{[^}]+\}\}/g;
const TAG_RE = /<\/?[a-zA-Z][a-zA-Z0-9]*(?:\s[^<>]*)?\/?>/g;

// {{suffix}} is the English ordinal ("st", "nd"); the server sends it empty for every other
// language, so a translation may drop it and write the ordinal its own way.
const OPTIONAL_PLACEHOLDERS = ['{{suffix}}'];
const placeholders = (s) => multiset(s.split(OPTIONAL_PLACEHOLDERS[0]).join(''), PLACEHOLDER_RE);

function checkText(source, out) {
	if (typeof out !== 'string' || !out.trim()) return 'empty';
	if (placeholders(source) !== placeholders(out)) return 'placeholders differ';
	if (multiset(source, TAG_RE) !== multiset(out, TAG_RE)) return 'tags differ';
	if ((source.match(/\n/g) || []).length !== (out.match(/\n/g) || []).length) return 'line breaks differ';
	return null;
}

function checkPlural(item, out, lang) {
	if (!out || typeof out !== 'object') return 'plural forms missing';
	for (const cat of pluralCategories(lang)) {
		const src = cat === 'one' ? item.one : item.other;
		// A "one" form may drop {{count}} ("one solve"), every other form keeps the placeholders.
		const err = cat === 'one' ? (typeof out[cat] === 'string' && out[cat].trim() ? null : 'empty') : checkText(src, out[cat]);
		if (err) return `plural ${cat}: ${err}`;
	}
	return null;
}

// ---------------------------------------------------------------------------
// Prompt

function systemPrompt(lang) {
	const g = GLOSSARIES[lang];
	const cats = pluralCategories(lang);
	return `You translate the user interface of ZKT Timer, a speedcubing (Rubik's Cube) timer web and mobile app, from English into ${g.name}.

Tone: ${g.register}
Write the way a ${g.name}-speaking cuber would expect a modern app to talk: natural, short, never word for word. Keep the light, friendly tone of the English; a playful line must stay kind, never sarcastic. Keep each text about as long as the English one: labels and buttons especially must stay short, they sit in tight UI.

Cubing glossary (use these words consistently):
${g.terms}

Never translate: ZKT Timer, Zkt Timer, ZKT, WCA, WCA Live, Pro, Premium, DNF, DNS, +2, Ao5, Ao12, Ao50, Ao100, Mo3, Bo3, PB, OLL, PLL, F2L, ZBLL, COLL, CLL, EG, CFOP, Roux, ZZ, EOCross, xcross, 1v1, Stackmat, GAN, MoYu, QiYi, Giiker, Bluetooth, iOS, Android, App Store, Google Play, csTimer, puzzle names (2x2, 3x3, 4x4 ... 7x7, Pyraminx, Megaminx, Skewb, Square-1, Clock, 3BLD, OH, FMC), move notation (R U R' U', M2, x y z), keyboard key names, emoji.

Search terms: in keys under "seo." that end in _title, _description or _keywords, use the words people in this market really search for: ${g.seo}. Keep "ZKT Timer" in titles. Keywords stay a comma-separated list.

Input: a JSON array of items. Each has an "id", the "key" (its place in the app, use it as context: e.g. "...button" is a button, "...title" a heading, "seo.*" text for search engines) and the English text "en".
Plural items have "one" and "other" English forms instead of "en", and "forms": the plural categories you must return for ${g.name} (${cats.join(', ')}). Return an object with exactly those categories, each a complete sentence for that count.

Rules:
- Return ONLY a JSON object mapping each id to its translation (a string, or the forms object for plural items). Every id, nothing else.
- Keep {{placeholders}} exactly as written (same names, braces), inside the translated sentence where the grammar needs them. Exception: {{suffix}} is an English ordinal ending ("st", "nd") and is empty in ${g.name}; drop it and write the ordinal the ${g.name} way around {{ranking}} (e.g. German "Platz {{ranking}}").
- Keep HTML and pseudo tags exactly (<strong>, </strong>, <br/>, <b>, <code>, <a ...>, <terms>, <login>, <pwd>, <priv>) around the matching words.
- Keep line breaks (\\n) where the English has them.
- Keep "→", "…", bullets and similar symbols.
- No em dash (—) in the output; use a comma, colon or period instead.
- Do not promise anything is "free" unless the English says so.`;
}

function promptPayload(batch, lang) {
	return batch.map((item) =>
		item.kind === 'plural'
			? {id: item.id, key: item.base, one: item.one, other: item.other, forms: pluralCategories(lang)}
			: {id: item.id, key: item.key, en: item.en},
	);
}

function requestBody(batch, lang) {
	return {
		system_instruction: {parts: [{text: systemPrompt(lang)}]},
		contents: [{role: 'user', parts: [{text: JSON.stringify(promptPayload(batch, lang))}]}],
		generationConfig: {
			temperature: 0.2,
			responseMimeType: 'application/json',
			thinkingConfig: {thinkingLevel: 'low'},
		},
	};
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function callGemini(endpoint, body, attempt = 1) {
	let res;
	try {
		res = await fetch(`${API_BASE}:${endpoint}`, {
			method: 'POST',
			headers: {'Content-Type': 'application/json', 'x-goog-api-key': API_KEY},
			body: JSON.stringify(body),
		});
	} catch (err) {
		if (attempt > MAX_RETRIES) throw err;
		await sleep(5000 * attempt);
		return callGemini(endpoint, body, attempt + 1);
	}
	if (res.status === 429 || res.status >= 500) {
		if (attempt > MAX_RETRIES) throw new Error(`Gemini ${res.status} after ${MAX_RETRIES} retries`);
		await sleep(10000 * attempt);
		return callGemini(endpoint, body, attempt + 1);
	}
	if (!res.ok) throw new Error(`Gemini ${res.status}: ${(await res.text()).slice(0, 500)}`);
	return res.json();
}

const usage = {input: 0, output: 0, thinking: 0, calls: 0};

async function translateBatch(batch, lang) {
	const data = await callGemini('generateContent', requestBody(batch, lang));
	const meta = data.usageMetadata || {};
	usage.input += meta.promptTokenCount || 0;
	usage.output += meta.candidatesTokenCount || 0;
	usage.thinking += meta.thoughtsTokenCount || 0;
	usage.calls += 1;
	const text = data.candidates?.[0]?.content?.parts?.filter((p) => !p.thought).map((p) => p.text).join('');
	if (!text) throw new Error(`Empty response (${data.candidates?.[0]?.finishReason || 'no candidate'})`);
	return JSON.parse(text);
}

/** Sends all requests as one Batch API job and waits for it. Returns parsed results by index. */
async function runBatchJob(batches, lang) {
	const job = RESUME ? {name: RESUME} : await callGemini('batchGenerateContent', {
		batch: {
			display_name: `zkt-locale-${lang}-${Date.now()}`,
			input_config: {
				requests: {
					requests: batches.map((batch, i) => ({request: requestBody(batch, lang), metadata: {key: String(i)}})),
				},
			},
		},
	});
	const name = job.name;
	console.log(`  [${lang}] batch job ${name} submitted`);
	let op = job;
	for (;;) {
		const state = op.metadata?.state || op.response?.state;
		if (op.done || /SUCCEEDED|FAILED|CANCELLED|EXPIRED/.test(String(state))) break;
		await sleep(30000);
		const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/${name}`, {headers: {'x-goog-api-key': API_KEY}});
		if (res.ok) op = await res.json();
	}
	if (op.error) throw new Error(`batch ${name}: ${JSON.stringify(op.error).slice(0, 300)}`);
	const inlined = op.response?.inlinedResponses?.inlinedResponses || [];
	const results = [];
	inlined.forEach((entry, pos) => {
		const index = Number(entry.metadata?.key ?? pos);
		const data = entry.response;
		if (!data) return;
		const meta = data.usageMetadata || {};
		// Batch tokens bill at half the standard price; counted as halves so the total stays honest.
		usage.input += (meta.promptTokenCount || 0) / 2;
		usage.output += (meta.candidatesTokenCount || 0) / 2;
		usage.thinking += (meta.thoughtsTokenCount || 0) / 2;
		usage.calls += 1;
		const text = data.candidates?.[0]?.content?.parts?.filter((p) => !p.thought).map((p) => p.text).join('');
		try {
			results[index] = JSON.parse(text);
		} catch {
			results[index] = null;
		}
	});
	console.log(`  [${lang}] batch job done: ${inlined.length}/${batches.length} answers`);
	return results;
}

function makeBatches(items) {
	const batches = [];
	let cur = [];
	let size = 0;
	for (const item of items) {
		const len = item.kind === 'plural' ? item.one.length + item.other.length : item.en.length;
		if (cur.length && size + len > BATCH_SOURCE_CHARS) {
			batches.push(cur);
			cur = [];
			size = 0;
		}
		cur.push(item);
		size += len;
	}
	if (cur.length) batches.push(cur);
	return batches;
}

// ---------------------------------------------------------------------------
// File IO: 2-space JSON with the line ending the other locale files use.

function eolOf(file) {
	return fs.readFileSync(file, 'utf-8').includes('\r\n') ? '\r\n' : '\n';
}

function writeLocale(file, obj, eol) {
	fs.mkdirSync(path.dirname(file), {recursive: true});
	fs.writeFileSync(file, JSON.stringify(obj, null, 2).replace(/\n/g, eol) + eol, 'utf-8');
}

// ---------------------------------------------------------------------------

async function runLanguage(lang, en, enFlat, eol) {
	const file = path.join(LOCALES_DIR, lang, 'translation.json');
	const existing = fs.existsSync(file) ? flatten(JSON.parse(fs.readFileSync(file, 'utf-8'))) : new Map();
	const values = new Map(existing);

	for (const key of KEEP_ENGLISH) values.set(key, enFlat.get(key));
	// An empty English text stays empty (e.g. a price suffix a plan does not have).
	for (const [key, text] of enFlat) if (text === '') values.set(key, '');

	const todo = buildItems(en, enFlat)
		.filter((item) => !KEEP_ENGLISH.includes(itemKey(item)))
		.filter((item) => !itemKey(item).startsWith(TR_EN_ONLY))
		.filter((item) => item.kind !== 'text' || item.en !== '')
		.filter((item) => needsWork(item, existing, lang))
		.map((item, i) => ({...item, id: String(i + 1)}));

	const batches = makeBatches(todo);
	console.log(`\n[${lang}] ${todo.length} item(s) to translate in ${batches.length} request(s).`);
	if (!todo.length) {
		writeLocale(file, rebuild(en, values, lang), eol);
		return {lang, failed: []};
	}

	if (COUNT_ONLY) {
		let tokens = 0;
		for (const batch of batches) {
			const body = requestBody(batch, lang);
			const res = await callGemini('countTokens', {
				generateContentRequest: {model: `models/${MODEL}`, ...body},
			});
			tokens += res.totalTokens || 0;
		}
		const sourceChars = todo.reduce((s, it) => s + (it.kind === 'plural' ? it.one.length + it.other.length : it.en.length), 0);
		console.log(`[${lang}] input tokens: ${tokens}, English source characters: ${sourceChars}`);
		usage.input += tokens;
		return {lang, failed: []};
	}

	const failed = [];
	const apply = (item, out) => {
		const err = item.kind === 'plural' ? checkPlural(item, out, lang) : checkText(item.en, out);
		if (err) return err;
		if (item.kind === 'plural') {
			for (const cat of pluralCategories(lang)) values.set(`${item.base}_${cat}`, out[cat].replace(/—/g, ','));
		} else {
			values.set(item.key, out.replace(/\s*—\s*/g, ', '));
		}
		return null;
	};

	let done = 0;
	const retry = [];
	const queue = USE_BATCH ? [] : batches.slice();
	if (USE_BATCH) {
		const results = await runBatchJob(batches, lang);
		batches.forEach((batch, i) => {
			const result = results[i];
			for (const item of batch) {
				const err = result ? apply(item, result[item.id]) : 'batch request failed';
				if (err) retry.push({...item, reason: err});
			}
		});
		writeLocale(file, rebuild(en, values, lang), eol);
	}
	const worker = async () => {
		while (queue.length) {
			const batch = queue.shift();
			let result;
			try {
				result = await translateBatch(batch, lang);
			} catch (err) {
				console.warn(`  [${lang}] batch failed: ${err.message}`);
				retry.push(...batch);
				continue;
			}
			for (const item of batch) {
				const err = apply(item, result[item.id]);
				if (err) retry.push({...item, reason: err});
			}
			done += 1;
			process.stdout.write(`  [${lang}] ${done}/${batches.length}\r`);
			writeLocale(file, rebuild(en, values, lang), eol);
		}
	};
	await Promise.all(Array.from({length: CONCURRENCY}, worker));

	// Second pass: failed items one small batch at a time.
	if (retry.length) {
		console.log(`\n  [${lang}] retrying ${retry.length} item(s)`);
		for (const batch of makeBatches(retry).flatMap((b) => chunk(b, 10))) {
			let result = {};
			try {
				result = await translateBatch(batch, lang);
			} catch (err) {
				console.warn(`  [${lang}] retry batch failed: ${err.message}`);
			}
			for (const item of batch) {
				const err = apply(item, result[item.id]);
				if (err) failed.push(`${itemKey(item)} (${err})`);
			}
		}
	}

	writeLocale(file, rebuild(en, values, lang), eol);
	console.log(`\n[${lang}] written. ${failed.length ? `${failed.length} left in English: ${failed.join(', ')}` : 'All items passed the checks.'}`);
	return {lang, failed};
}

function chunk(arr, n) {
	const out = [];
	for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
	return out;
}

async function main() {
	const enFile = path.join(LOCALES_DIR, 'en', 'translation.json');
	const en = JSON.parse(fs.readFileSync(enFile, 'utf-8'));
	const enFlat = flatten(en);
	const eol = eolOf(enFile);

	const results = [];
	for (const lang of LANGS) results.push(await runLanguage(lang, en, enFlat, eol));

	const price = PRICES[MODEL];
	const outputTokens = usage.output + usage.thinking;
	console.log(`\nModel ${MODEL}: ${usage.calls} call(s), input ${usage.input} tokens, output ${usage.output} + thinking ${usage.thinking} tokens.`);
	if (price) {
		const usd = (usage.input * price.input + (COUNT_ONLY ? 0 : outputTokens * price.output)) / 1e6;
		console.log(`${COUNT_ONLY ? 'Input-only cost' : 'Cost'}: about $${usd.toFixed(2)}.`);
	}
	const failedTotal = results.reduce((s, r) => s + r.failed.length, 0);
	if (failedTotal) process.exitCode = 2;
}

main();
