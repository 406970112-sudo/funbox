import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [dist, previous, target] = process.argv.slice(2);
const sha = /^[0-9a-f]{40}$/i;
if (!dist || !sha.test(previous) || !sha.test(target)) {
  throw new Error('Usage: node reuse-web.mjs DIST_DIR PREVIOUS_SHA TARGET_SHA');
}

const versionPath = join(dist, 'version.json');
const indexPath = join(dist, 'index.html');
const version = JSON.parse(readFileSync(versionPath, 'utf8'));
const html = readFileSync(indexPath, 'utf8');
if (version.commit !== previous || typeof version.buildId !== 'string' || !version.buildId ||
    typeof version.builtAt !== 'string' || !Number.isFinite(Date.parse(version.builtAt))) {
  throw new Error('version.json does not describe the expected previous release');
}

function metadata(name, expected) {
  const pattern = new RegExp('<meta\\s+name="funbox-build-' + name + '"\\s+content="([^"]*)"', 'gi');
  const matches = [...html.matchAll(pattern)];
  if (matches.length !== 1 || matches[0][1] !== expected) {
    throw new Error('Unexpected funbox-build-' + name + ' metadata in index.html');
  }
  return matches[0][0];
}

// Replace files in the candidate so even hard links cannot change the previous release.
function replaceFile(path, contents) {
  const temp = path + '.tmp-' + process.pid;
  writeFileSync(temp, contents, { flag: 'wx' });
  renameSync(temp, path);
}

// Only the release commit changes. The browser and JS URLs still use the original build ID.
metadata('id', version.buildId);
metadata('time', version.builtAt);
const commitTag = metadata('commit', previous);
replaceFile(indexPath, html.replace(commitTag, commitTag.replace(previous, target)));
replaceFile(versionPath, JSON.stringify({ ...version, commit: target }) + '\n');
