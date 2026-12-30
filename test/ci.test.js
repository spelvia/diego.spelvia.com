import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('CI runs every part of the browser tests, and no test is skipped', () => {
  const ci = read('.github/workflows/test.yml'), parts = /part: \[(.*)\]/.exec(ci)[1].split(', ').map(Number);
  assert.deepEqual(parts, parts.map((_, i) => i + 1));
  assert.ok(ci.includes(`--shard=\${{ matrix.part }}/${parts.length}`));
  const files = readdirSync(new URL('browser/', import.meta.url)).filter((f) => f.endsWith('.mjs') && f !== 'kit.mjs');
  assert.ok(files.length >= 16);
  for (const f of files) { assert.match(f, /\.spec\.mjs$/); assert.doesNotMatch(read(`test/browser/${f}`), /\btest\.(only|skip|fixme|fail)\b/, f); }
});

test('one version, as semver; only the release job may write to the repo', () => {
  const { version } = JSON.parse(read('package.json')), lock = JSON.parse(read('package-lock.json'));
  assert.match(version, /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/);
  assert.deepEqual([lock.version, lock.packages[''].version], [version, version]);
  const [before, release] = read('.github/workflows/deploy.yml').split('\n  release:');
  assert.ok(release.includes('contents: write') && release.includes('needs: [deploy, docs]'));
  assert.doesNotMatch(before + read('.github/workflows/test.yml'), /: write/);
});

test('the old address: by hand only, one fixed commit, and the build never sees the key', () => {
  const old = read('.github/workflows/old-address.yml'), [build, deploy] = old.split('\n  deploy:');
  assert.ok(/\non:\n  workflow_dispatch:\n\n/.test(old), 'nothing else starts it');
  assert.match(build, /\n {10}ref: [0-9a-f]{40} #/);
  assert.doesNotMatch(build, /secrets\.|environment:/); assert.doesNotMatch(deploy, /\n {10}ref:|npm run|npm test/); assert.doesNotMatch(old, /: write/);
  // Other Workers than the new ones, or a deploy of one would take the place of the other.
  const names = ['wrangler.jsonc', 'docs/wrangler.jsonc', 'old/app/wrangler.jsonc', 'old/docs/wrangler.jsonc'].map((f) => [/"name": "([^"]+)"/.exec(read(f))[1], /"pattern": "([^"]+)"/.exec(read(f))[1]]);
  assert.deepEqual(names, [['diego-studio', 'diego.spelvia.com'], ['diego-docs', 'docs.diego.spelvia.com'], ['pandora-site', 'pandora.spelvia.com'], ['pandora-docs', 'docs.pandora.spelvia.com']]);
  assert.match(read('old/docs/site/_redirects'), /^\/\* https:\/\/docs\.diego\.spelvia\.com\/:splat 302$/m);
});
