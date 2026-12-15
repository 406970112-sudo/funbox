import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const source = fileURLToPath(new URL('../../miniprogram/assets/', import.meta.url));
const destination = resolve(process.argv[2] || 'dist', 'miniprogram');
const files = {};
let bytes = 0;

// Only these public artwork directories belong in the web release.
for (const [folder, ext] of Object.entries({ illustrations: 'png', avatars: 'jpg', share: 'jpg' })) {
  const directory = join(source, folder);
  mkdirSync(join(destination, folder), { recursive: true });
  const names = readdirSync(directory).filter(name => /^[a-z0-9-]+\.(jpg|png)$/.test(name) && name.endsWith('.' + ext));
  if (!names.length) throw new Error('Missing mini program images in ' + directory);
  for (const name of names.sort()) {
    const data = readFileSync(join(directory, name));
    const signature = ext === 'png' ? '89504e470d0a1a0a' : 'ffd8ff';
    if (data.subarray(0, signature.length / 2).toString('hex') !== signature) throw new Error('Invalid image: ' + name);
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
