// Keep the preview portable, including when opened directly with file://.
const fs = require('node:fs');
const path = require('node:path');
const { hash } = require('node:crypto');
const { stripTypeScriptTypes } = require('node:module');
const read = name => fs.readFileSync(path.resolve(__dirname, name));
const mini = '../../miniprogram/';
const assets = {
  logo: '../../frontend/assets/brand/funbox-logo.png',
  host: '../../frontend/assets/avatars/boy-shirt.jpg',
  friend: '../../frontend/assets/avatars/girl-bow.jpg',
  cap: '../../frontend/assets/avatars/boy-cap.jpg',
  cat: '../../frontend/assets/avatars/cat.jpg',
  keyboard: '../../frontend/assets/icons/keyboard-clay.png',
  scan: '../../frontend/assets/icons/scan-clay.png',
  wood: '../../frontend/assets/gomoku/maple.jpg',
  art: 'art/atlas.png',
  disks: 'art/disks.png',
  mountains: 'art/mountains.jpg',
};

// Keep the form, editor and spring tabs on the same WXSS as the mini-program.
// Each preview screen is its own 750 rpx viewport, including on desktop.
function roomStyles() {
  return ['score-entry', 'room-create'].map(name =>
    String(read(mini + 'templates/' + name + '.wxss'))
      .replace(/^@import .*;$/gm, '')
      .replace(/@media \(max-width:/g, '@container (max-width:')
      .replace(/\sview\b/g, ' div')
      .replace(/> text\b/g, '> span')
      .replace(/\.mode-tab\.active\s*\{/g, '.mode-tab[aria-pressed=true] {')
      .replace(/\.create-selected\b/g, '.create-choice[aria-pressed=true]')
      .replace(/(\d+)rpx\b/g, (_, n) => Number((n / 7.5).toFixed(5)) + 'cqw')
  ).join('\n');
}

// Bundle the mini-program's CommonJS encoder and the existing jsQR decoder
// locally, so the offline file doesn't send invitation images anywhere.
function qrScripts() {
  const lib = mini + 'libs/qrcode/';
  const modules = fs.readdirSync(path.resolve(__dirname,lib))
    .filter(name => name.endsWith('.js')).sort().map(name =>
      `'./${name.slice(0,-3)}': (module,require) => {\n${read(lib+name)}\n}`).join(',\n');
  const decoder = require.resolve('jsqr');
  return `<!-- ${read(lib+'LICENSE')}\njsQR\n${fs.readFileSync(require.resolve('jsqr/LICENSE'))} -->
<script>
const QRCode = (() => {
  const modules = {${modules}};
  const cache = new Map();
  function require(id) {
    if (!cache.has(id)) {
      const module = {};
      modules[id](module,require);
      cache.set(id,module.exports);
    }
    return cache.get(id);
  }
  return require('./index');
})();
${fs.readFileSync(decoder)}
</script>`;
}

function build() {
  const css = Object.entries(assets).map(([name, file]) => {
    const mime = file.endsWith('.jpg') ? 'jpeg' : 'png';
    return `--${name}:url("data:image/${mime};base64,${read(file).toString('base64')}");`;
  }).join('\n');
  const rules = ['xiangqi-engine', 'xiangqi-board-geometry'].map(name =>
    stripTypeScriptTypes(String(read('../../frontend/features/games/' + name + '.ts')))).join('\n');
  // The two game modules share the same named exports in Node tests and here.
  const scripts = ['game.mjs', 'records.mjs', 'invite.mjs', 'sounds.js', 'view.js', 'links.js', 'app.js'].map(name =>
    String(read(name)).replace(/^import\s+\{[^}]+\}\s+from\s+'[^']+';/gm, '')).join('\n');
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>你的功能盒 · 中国象棋</title>
<link rel="icon" href="data:,">
<style>
:root { ${css} }
${roomStyles()}
${read('style.css')}
</style>
</head>
<body>
<header><h1><i class="logo"></i>你的功能盒 <span>/</span> 中国象棋</h1><div id="tools"></div></header>
<main aria-label="中国象棋交互预览"></main>
${qrScripts()}
<script type="module">
${rules}
${scripts}
</script>
</body>
</html>`;
}
if (require.main === module) {
  const html = build();
  const out = path.join(__dirname, 'dist');
  fs.mkdirSync(out, { recursive:true });
  const file = path.join(out, 'xiangqi-' + hash('sha256', html).slice(0, 10) + '.html');
  fs.writeFileSync(path.join(out, 'index.html'), html);
  fs.writeFileSync(file, html);
  console.log(file);
}
module.exports = { build };
