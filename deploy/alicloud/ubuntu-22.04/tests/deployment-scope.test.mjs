import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('../deployment-scope.mjs', import.meta.url));

function fixture(t, env = {}) {
  const cwd = mkdtempSync(join(tmpdir(), 'deployment-scope-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
  git('init', '-q');
  function commit(...paths) {
    for (const name of paths) {
      const path = join(cwd, name);
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, 'fixture');
    }
    git('add', '-A');
    git('-c', 'user.name=test', '-c', 'user.email=test@example.org', '-c', 'commit.gpgsign=false',
      'commit', '--allow-empty', '-qm', 'fixture');
    return git('rev-parse', 'HEAD');
  }
  function check(base, head, ...targets) {
    const stdout = execFileSync(process.execPath, [cli, base, head], {
      cwd, env: { PATH: process.env.PATH, ...env }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
    });
    assert.equal(stdout, ['web', 'backend', 'email'].map(name =>
      `${name}=${targets.includes(name)}\n`).join('') + `deploy=${targets.length > 0}\n`);
  }
  return { cwd, commit, check };
}

test('skips docs, prototypes, tests and client-only changes', t => {
  const { commit, check } = fixture(t);
  const base = commit();
  check(base, base);
  check(base, commit('AGENTS.md', '.github/workflows/mini-media.yml', 'docs/原型/demo.js', 'miniprogram/packages/game/page.js',
    'miniprogram/app.json', 'miniprogram/tests/fixture.js', 'frontend/tests/view.test.mjs',
    'backend/internal/score/room_test.go', 'email-agent/README.md', 'scripts/e2e-holdem.cjs'));
});

test('detects web runtime inputs including shared mini-program modules and media', t => {
  const { commit, check } = fixture(t);
  let base = commit();
  for (const name of [
    'frontend/assets/zombie/sound.mp3', 'package-lock.json', 'frontend/assets/share/card.jpg',
    'frontend/assets/avatars/a.jpg', 'frontend/assets/illustrations/a.png',
    'miniprogram/packages/admin/utils/template-compiler.js', 'miniprogram/utils/template-defaults.js',
    'miniprogram/utils/avatar-presets.js',
  ]) {
    const head = commit(name);
    check(base, head, 'web');
    base = head;
  }
});

test('includes embedded files, cross-service dependencies and previously undeployed changes', t => {
  const { commit, check } = fixture(t);
  const base = commit();
  const backend = commit('backend/internal/miniadmin/pilots/game.json');
  check(base, backend, 'backend');
  const email = commit('email-agent/backend/src/index.ts');
  check(backend, email, 'email');
  check(base, commit('README.md'), 'backend', 'email');
  check(email, commit('backend/internal/access/feature_registry.json'), 'web', 'backend');
});

test('a rename out of a runtime directory still triggers its release', t => {
  const { cwd, commit, check } = fixture(t);
  const base = commit('frontend/assets/banner.png');
  renameSync(join(cwd, 'frontend/assets/banner.png'), join(cwd, 'README.md'));
  check(base, commit(), 'web');
});

test('builds both runner targets for pipeline changes, all targets for unknown paths or unreliable history', t => {
  const { commit, check } = fixture(t);
  const all = ['web', 'backend', 'email'];
  const first = commit();
  const next = commit('unknown-config');
  check(first, next, ...all);
  check(next, commit('.github/workflows/deploy-main.yml'), 'web', 'backend');
  commit('deploy/alicloud/ubuntu-22.04/update-server.sh');
  check('HEAD~1', 'HEAD', 'web', 'backend');
  check(next, commit('email-agent/backend/package-lock.json'), ...all);
  check(next, first, ...all);
  check('', 'HEAD', ...all);
  check('0'.repeat(40), 'HEAD', ...all);
});

test('manual deployments rebuild everything and missing outputs disable reuse', t => {
  const manual = fixture(t, { FULL_REBUILD: 'true' });
  const first = manual.commit();
  manual.check(first, first, 'web', 'backend', 'email');
  const { commit, check } = fixture(t, { HAS_BACKEND: 'false', HAS_EMAIL: 'false' });
  const base = commit();
  check(base, commit('docs/note.md'));
  check(base, commit('frontend/entry.ts'), 'web', 'backend', 'email');
});
