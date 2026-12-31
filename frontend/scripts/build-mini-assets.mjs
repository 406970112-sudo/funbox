import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import miniAssetSource from './mini-asset-source.cjs';

const destination = resolve(process.argv[2] || 'dist', 'miniprogram');
const files = {};
let bytes = 0;

// Only these public media directories belong in the web release.
const publicAssets = {
  atelier: ['png', 'jpg'],
  lulu: ['png', 'jpg'],
  brand: ['png'], icons: ['png', 'jpg'], patterns: ['png'],
  festivals: ['png'], 'festival-badge': ['png'], 'festival-header': ['png'], 'festival-weather': ['png'],
  'holiday-clay': ['png'],
  roles: ['png', 'jpg'], 'role-covers': ['jpg'], 'admin-roles': ['jpg'], 'theme-covers': ['jpg'],
  'score-invites': ['jpg'], notebook: ['png'], meetups: ['png', 'jpg'], workbench: ['png'],
  sea: ['jpg', 'png'],
  jujutsu: ['jpg', 'png'],
  naruto: ['jpg', 'png'],
  'share-rewards': ['png'],
  'table-props': ['png', 'mp3'], points: ['png'],
  illustrations: ['png'], avatars: ['jpg'], share: ['jpg'], 'three-card': ['png', 'mp3'],
  sangong: ['mp3'],
  fishing: ['png', 'jpg', 'mp3'],
  paws: ['png', 'jpg', 'mp3'],
  panda: ['png', 'mp3'],
  hotstreet: ['png', 'jpg'],
  holdem: ['png', 'mp3'], sichuan: ['png', 'mp3'], zombie: ['png', 'jpg', 'mp3'], 'add-guide': ['png'],
  gomoku: ['png', 'jpg', 'mp3'], xiangqi: ['png', 'jpg', 'mp3'],
};
for (const [folder, extensions] of Object.entries(publicAssets)) {
  const directory = miniAssetSource(folder);
  mkdirSync(join(destination, folder), { recursive: true });
  const names = readdirSync(directory).filter(name => /^[a-z0-9-]+\.[a-z0-9]+$/.test(name) && extensions.includes(name.split('.')[1]));
  for (const ext of extensions) {
    if (!names.some(name => name.endsWith('.' + ext))) throw new Error('Missing ' + ext + ' assets in ' + directory);
  }
  for (const name of names.sort()) {
    const data = readFileSync(join(directory, name));
    const ext = name.split('.')[1];
    const valid = ext === 'mp3'
      ? data.subarray(0, 3).toString() === 'ID3' || (data[0] === 0xff && (data[1] & 0xe6) === 0xe2)
      : data.subarray(0, 8).toString('hex').startsWith(ext === 'png' ? '89504e470d0a1a0a' : 'ffd8ff');
    if (!valid) throw new Error('Invalid asset: ' + name);
    // wx.getFileInfo can check SHA-1 on the downloaded file before replacing the cached copy.
    const digest = createHash('sha1').update(data).digest('hex');
    const key = folder + '/' + name;
    files[key] = digest;
    writeFileSync(join(destination, key.replace('.', '.' + digest + '.')), data);
    bytes += data.length;
  }
}
writeFileSync(join(destination, 'manifest.json'), JSON.stringify({ files }, null, 2) + '\n');
console.log('Published ' + Object.keys(files).length + ' mini program assets (' + bytes + ' bytes).');
