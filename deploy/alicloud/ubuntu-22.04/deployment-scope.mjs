import { execFileSync } from 'node:child_process';

// Compare the last successful production release with the target, not just HEAD^.
// Keep these shared Web inputs in sync with the editor, avatar and media imports.
const miniWebInputs = new Set([
  'miniprogram/packages/admin/utils/template-compiler.js',
  'miniprogram/packages/admin/utils/template-studio.js',
  'miniprogram/utils/avatar-presets.js',
  'miniprogram/utils/template-catalog.js',
  'miniprogram/utils/template-contract.js',
  'miniprogram/utils/template-defaults.js',
]);

function git(...args) {
  return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

function changedPaths(base, head) {
  if (!base || !head) throw new Error('Missing deployment ref');
  const resolve = ref => git('rev-parse', '--verify', '--end-of-options', ref + '^{commit}').trim();
  const from = resolve(base);
  const to = resolve(head);
  git('merge-base', '--is-ancestor', from, to);
  // Include both sides of moves, even when the destination is a non-runtime directory.
  return git('diff', '--name-only', '--no-renames', '-z', from, to, '--').split('\0').filter(Boolean);
}

function scope(paths) {
  const targets = { web: false, backend: false, email: false };
  for (const path of paths) {
    if (path.startsWith('docs/') || path.endsWith('.md') || path.startsWith('.vscode/') ||
        path === '.gitignore' || path.startsWith('email-agent-backend/') ||
        /^(frontend|deploy\/alicloud\/ubuntu-22\.04|email-agent\/(frontend|backend))\/tests\//.test(path) ||
        /^scripts\/(e2e-|render-|sync-mini-|generate-|verify-mini-media\.|build-party-memory-card-design\.|serve-static-spa\.)/.test(path)) {
      continue;
    }
    if (path.startsWith('miniprogram/')) {
      if (miniWebInputs.has(path) || /^miniprogram\/assets\/(avatars|illustrations|share)\//.test(path)) {
        targets.web = true;
      }
    } else if (path.startsWith('frontend/') || path === 'package.json' || path === 'package-lock.json') {
      targets.web = true;
    } else if (path.startsWith('backend/')) {
      // Backend also embeds JSON templates and datasets. The registry feeds the Expo app too.
      if (!path.endsWith('_test.go')) targets.backend = true;
      if (path === 'backend/internal/access/feature_registry.json') targets.web = true;
    } else if (path.startsWith('email-agent/')) {
      targets.email = true;
    } else if (path === '.github/workflows/deploy-main.yml' || path.startsWith('deploy/alicloud/ubuntu-22.04/')) {
      // Exercise both runner builds. The email agent uses its own lockfiles and build scripts.
      targets.web = targets.backend = true;
    } else {
      // Unrecognized build inputs.
      return full;
    }
  }
  return targets;
}

const full = { web: true, backend: true, email: true };
let targets = full;
try {
  const paths = changedPaths(process.argv[2], process.argv[3]);
  targets = process.env.FULL_REBUILD === 'true' ? full : scope(paths);
} catch {
  console.error('Could not verify production history, building all services.');
}
// If a release needs publishing, never reuse missing outputs from an older deployment.
if (Object.values(targets).some(Boolean)) {
  if (process.env.HAS_WEB === 'false') targets.web = true;
  if (process.env.HAS_BACKEND === 'false') targets.backend = true;
  if (process.env.HAS_EMAIL === 'false') targets.email = true;
}
for (const [name, enabled] of Object.entries(targets)) console.log(name + '=' + enabled);
console.log('deploy=' + Object.values(targets).some(Boolean));
