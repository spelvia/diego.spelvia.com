import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('every browser suite runs in CI, once', () => {
  const all = [...read('test/browser/all.mjs').matchAll(/^ {2}'?([\w-]+)'?: \['/gm)].map((m) => m[1]);
  const ci = /suites: \[(.*)\]/.exec(read('.github/workflows/test.yml'))[1].split(/[ ,]+/);
  assert.ok(all.length >= 13);
  assert.deepEqual(ci.sort(), all.sort());
});

test('one version, as semver; only the release job may write to the repo', () => {
  const { version } = JSON.parse(read('package.json')), lock = JSON.parse(read('package-lock.json'));
  assert.match(version, /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/);
  assert.deepEqual([lock.version, lock.packages[''].version], [version, version]);
  const [before, release] = read('.github/workflows/deploy.yml').split('\n  release:');
  assert.ok(release.includes('contents: write') && release.includes('needs: [deploy, docs]'));
  assert.doesNotMatch(before + read('.github/workflows/test.yml'), /: write/);
});
