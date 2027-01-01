// The address for support comes from the environment of the build, and is in no file.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PLACEHOLDER, supportEmail } from '../docs/support-email.mjs';

const root = fileURLToPath(new URL('../', import.meta.url)), read = (p) => readFileSync(root + p, 'utf8'), required = { SUPPORT_EMAIL_REQUIRED: '1' };

test('only a plain address, and the real one in production', () => {
  for (const ok of ['help@example.org', 'a.b+c@mail.example.co.uk']) assert.equal(supportEmail({ SUPPORT_EMAIL: ok }), ok);
  assert.equal(supportEmail({ ...required, SUPPORT_EMAIL: 'help@real.test' }), 'help@real.test');
  assert.equal(supportEmail({}), PLACEHOLDER); assert.equal(supportEmail({ SUPPORT_EMAIL: '' }), PLACEHOLDER);
  for (const bad of ['help', 'help@', '@real.test', 'help@real', ' help@real.test', 'help@real.test\n', 'a@real.test,b@real.test', 'a@real.test?bcc=b@real.test', '"><script>@real.test', 'a..b@real.test', 'a@-real.test', 'a@real..test', 'A <a@real.test>', `${'a'.repeat(250)}@real.test`])
    for (const env of [{}, required]) assert.throws(() => supportEmail({ ...env, SUPPORT_EMAIL: bad }), /not a plain mail address/, bad);
  assert.throws(() => supportEmail(required), /SUPPORT_EMAIL is not set/);
  assert.throws(() => supportEmail({ ...required, SUPPORT_EMAIL: PLACEHOLDER }), /still the placeholder/);
});

test('the production build of the manual stops without it', () => {
  const build = (env) => spawnSync(process.execPath, ['--input-type=module', '-e', "console.log((await import('./docs/docusaurus.config.js')).default.customFields.supportEmail)"], { cwd: root, encoding: 'utf8', env: { PATH: process.env.PATH, ...env } });
  const without = build(required);
  assert.notEqual(without.status, 0); assert.match(without.stderr, /SUPPORT_EMAIL is not set/);
  assert.equal(build({ ...required, SUPPORT_EMAIL: 'help@real.test' }).stdout.trim(), 'help@real.test');
  assert.match(read('.github/workflows/deploy.yml'), /npm run build # a broken link.*\n {8}working-directory: docs\n {8}env:\n {10}SUPPORT_EMAIL: \$\{\{ vars\.SUPPORT_EMAIL \}\}\n {10}SUPPORT_EMAIL_REQUIRED: 1\n/);
});

test('no file has an address of ours', () => {
  const files = execFileSync('git', ['ls-files', '-co', '--exclude-standard'], { cwd: root, encoding: 'utf8' }).trim().split('\n').filter((f) => existsSync(root + f));
  assert.ok(files.length > 100);
  for (const f of files) assert.doesNotMatch(read(f), /[\w.+-]@(?:[\w-]+\.)*spelvia\.com/i, f);
});

test('Apple links to /privacy and /support: both are there, in the menu and at the end of every page', () => {
  const config = read('docs/docusaurus.config.js'), menu = read('docs/sidebars.js');
  for (const p of ['privacy', 'support']) {
    assert.ok(read(`docs/content/${p}.mdx`).includes('<SupportEmail />'), p); assert.doesNotMatch(read(`docs/content/${p}.mdx`), /^slug:/m);
    assert.ok(read('src/App.svelte').includes(`https://docs.diego.spelvia.com/${p}"`), `the app links to ${p}`);
    assert.ok(menu.includes(`'${p}'`) && config.includes(`to: '/${p}'`), p);
  }
});
