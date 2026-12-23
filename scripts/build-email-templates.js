/*
 * Compiles server/resources/mjml_templates/*.mjml into server/resources/email_templates/*.html.
 * Run it after editing a template and commit both: node scripts/build-email-templates.js
 *
 * The server sends the committed HTML (server/services/ses.ts), so the MJML compiler is not a
 * dependency; npx fetches this pinned version when the script runs. sources.json holds the hash of
 * each compiled source, and a test fails when a template was edited but not compiled.
 */
const {execSync} = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const MJML = 'mjml@4.18.0';
const RESOURCES = path.join(__dirname, '..', 'server', 'resources');
const OUT_DIR = path.join(RESOURCES, 'email_templates');

// Line endings differ between Windows and CI checkouts.
const readText = (file) => fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');

const hashes = {};
for (const file of fs.readdirSync(path.join(RESOURCES, 'mjml_templates'))) {
	const source = path.join(RESOURCES, 'mjml_templates', file);
	const name = file.replace('.mjml', '');
	const output = path.join(OUT_DIR, `${name}.html`);
	// Without an empty `fonts` map MJML adds a <link> to fonts.googleapis.com whenever a registered
	// font (e.g. Roboto) appears in a font stack, which deliverability checks flag.
	execSync(
		`npx -y ${MJML} "${source}" --config.validationLevel strict --config.fonts {} --config.beautify false -o "${output}"`,
		{stdio: 'inherit'}
	);
	fs.writeFileSync(output, readText(output));
	hashes[name] = crypto.createHash('sha256').update(readText(source)).digest('hex');
}
fs.writeFileSync(path.join(OUT_DIR, 'sources.json'), JSON.stringify(hashes, null, '\t') + '\n');
