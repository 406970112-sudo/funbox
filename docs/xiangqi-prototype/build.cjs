// Keep the preview portable, including when opened directly with file://.
const fs = require('node:fs');
const path = require('node:path');
const { hash } = require('node:crypto');
const { stripTypeScriptTypes } = require('node:module');
const read = name => fs.readFileSync(path.resolve(__dirname, name));
const mini = '../../miniprogram/';
const assets = {
  logo: mini + 'assets/icons/funbox-logo.png',
  host: mini + 'assets/avatars/boy-shirt.jpg',
  friend: mini + 'assets/avatars/girl-bow.jpg',
  cap: mini + 'assets/avatars/boy-cap.jpg',
  cat: mini + 'packages/gomoku/art/cat.jpg',
  wood: mini + 'packages/gomoku/art/maple.jpg',
  art: 'art/atlas.png',
  disks: 'art/disks.png',
  mountains: 'art/mountains.jpg',
};

function build() {
  const css = Object.entries(assets).map(([name, file]) => {
    const mime = file.endsWith('.jpg') ? 'jpeg' : 'png';
    return `--${name}:url("data:image/${mime};base64,${read(file).toString('base64')}");`;
  }).join('\n');
  const rules = ['xiangqi-engine', 'xiangqi-board-geometry'].map(name =>
    stripTypeScriptTypes(String(read('../../frontend/features/games/' + name + '.ts')))).join('\n');
  // The two game modules share the same named exports in Node tests and here.
  const scripts = ['game.mjs', 'records.mjs', 'sounds.js', 'view.js', 'app.js'].map(name =>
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
${read('style.css')}
</style>
</head>
<body>
<header><h1><i class="logo"></i>你的功能盒 <span>/</span> 中国象棋</h1><div id="tools"></div></header>
<main aria-label="中国象棋交互预览"></main>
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
