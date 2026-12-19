// Build the offline review copy directly from the project's game engine and local art.
const fs = require('node:fs');
const path = require('node:path');
const { hash } = require('node:crypto');
const { stripTypeScriptTypes } = require('node:module');

const source = file => fs.readFileSync(path.resolve(__dirname, file), 'utf8');
const assets = {
  logo: '../../miniprogram/assets/icons/funbox-logo.png',
  keyboard: '../../miniprogram/assets/icons/keyboard-clay.png',
  scan: '../../miniprogram/assets/icons/scan-clay.png',
  host: '../../miniprogram/assets/icons/room-avatar.jpg',
  friend: '../../miniprogram/assets/avatars/girl-braids.jpg',
  cat: '../../miniprogram/assets/avatars/cat.jpg',
  pieces: 'art/pieces.png',
  maple: 'art/maple.jpg',
};

function gameSource() {
  const engine = stripTypeScriptTypes(source('../../frontend/features/games/gomoku-engine.ts'));
  return engine + '\n' + source('match.js');
}

function build() {
  const images = Object.entries(assets).map(([name, filename]) => {
    const ext = filename.endsWith('.jpg') ? 'jpeg' : 'png';
    const bytes = fs.readFileSync(path.resolve(__dirname, filename));
    return `--${name}:url("data:image/${ext};base64,${bytes.toString('base64')}");`;
  });
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>你的功能盒 · 五子棋对战</title>
<link rel="icon" href="data:,">
<style>
:root { ${images.join('\n')} }
${source('style.css')}
</style>
</head>
<body>
<header class="top">
  <h1><i class="logo"></i>你的功能盒 <span>/</span> 五子棋对战</h1>
  <div id="tools"></div>
</header>
<main aria-label="五子棋交互预览"></main>
<script type="module">
${gameSource()}
${source('view.js')}
${source('app.js')}
</script>
</body>
</html>
`;
}

if (require.main === module) {
  const file = path.resolve(process.argv[2] || path.join(__dirname, 'dist/index.html'));
  const html = build();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, html);
  // Share a distinct URL for each revision while keeping the README link usable.
  let preview = file;
  if (!process.argv[2]) {
    const version = hash('sha256', html).slice(0, 10);
    preview = path.join(path.dirname(file), `gomoku-${version}.html`);
    fs.writeFileSync(preview, html);
  }
  console.log(preview);
}
module.exports = { build, gameSource };
