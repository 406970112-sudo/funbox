import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { linkSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const reuse = fileURLToPath(new URL('../reuse-web.mjs', import.meta.url));
const inject = fileURLToPath(new URL('../../../../frontend/scripts/inject-web-fallback.mjs', import.meta.url));
const verify = fileURLToPath(new URL('../../../../frontend/scripts/verify-web-build.mjs', import.meta.url));
const original = 'a'.repeat(40);
const second = 'b'.repeat(40);
const third = 'c'.repeat(40);
const builtAt = '2026-10-25T03:00:00.000Z';

function fixture(t) {
  const dist = mkdtempSync(join(tmpdir(), 'reuse-web-'));
  t.after(() => rmSync(dist, { recursive: true, force: true }));
  const js = join(dist, '_expo/static/js/web');
  mkdirSync(js, { recursive: true });
  mkdirSync(join(dist, 'miniprogram'));
  writeFileSync(join(dist, 'miniprogram/manifest.json'), '{"media":true}');
  writeFileSync(join(js, 'app.js'), 'const chunk="/_expo/static/js/web/route.js";');
  writeFileSync(join(js, 'route.js'), 'export {};');
  writeFileSync(join(dist, 'index.html'), '<html><head></head><body><div id="root"></div><script src="/_expo/static/js/web/app.js"></script></body></html>');
  execFileSync(process.execPath, [inject, dist], { env: { ...process.env, DEPLOY_COMMIT: original, WEB_BUILD_TIME: builtAt } });
  return dist;
}

test('repeated reuse updates only release commit, preserving asset URLs and build identity', t => {
  const dist = fixture(t);
  const read = name => readFileSync(join(dist, name), 'utf8');
  const html = read('index.html');
  const json = read('version.json');
  const js = read('_expo/static/js/web/app.js');
  linkSync(join(dist, 'index.html'), join(dist, 'previous.html'));
  linkSync(join(dist, 'version.json'), join(dist, 'previous.json'));
  for (const [from, to] of [[original, second], [second, third]]) {
    execFileSync(process.execPath, [reuse, dist, from, to]);
    assert.deepEqual(JSON.parse(read('version.json')), { buildId: original, commit: to, builtAt });
    assert.equal(read('index.html'), html.replace('funbox-build-commit" content="' + original, 'funbox-build-commit" content="' + to));
    assert.equal(read('_expo/static/js/web/app.js'), js);
    assert.equal(read('miniprogram/manifest.json'), '{"media":true}');
    assert.equal(read('previous.html'), html);
    assert.equal(read('previous.json'), json);
    execFileSync(process.execPath, [verify, dist]);
  }
});

test('refuses an unexpected release, invalid target or ambiguous metadata before writing', t => {
  const dist = fixture(t);
  const indexPath = join(dist, 'index.html');
  const versionPath = join(dist, 'version.json');
  const html = readFileSync(indexPath, 'utf8');
  const json = readFileSync(versionPath, 'utf8');
  const tag = html.match(/<meta name="funbox-build-commit"[^>]+>/)[0];
  for (const [from, to, candidate] of [
    [second, third, html],
    [original, 'invalid', html],
    [original, second, html.replace(tag, '')],
    [original, second, html.replace(tag, tag + tag)],
    [original, second, html.replace(tag, tag.replace(original, third))],
    [original, second, html.replace(builtAt, '2026-09-01T00:00:00.000Z')],
  ]) {
    writeFileSync(indexPath, candidate);
    assert.throws(() => execFileSync(process.execPath, [reuse, dist, from, to], { stdio: 'pipe' }));
    assert.equal(readFileSync(indexPath, 'utf8'), candidate);
    assert.equal(readFileSync(versionPath, 'utf8'), json);
  }
});
