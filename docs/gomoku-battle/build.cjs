// Build a file:// preview. Keep both phones on the same engine, assets and WXSS.
const fs = require('node:fs');
const path = require('node:path');
const mini = path.resolve(__dirname, '../../miniprogram');
const read = file => fs.readFileSync(path.resolve(__dirname, file), 'utf8');
const { assetUrl } = require('../../miniprogram/utils/online-assets');
const pilot = JSON.parse(read('../../backend/internal/miniadmin/pilots/game.gomoku.json'));
const copy = Object.fromEntries(pilot.blocks.map(block => [block.type, block]));
const artwork = Object.keys(require('../../miniprogram/config/asset-seed'))
  .filter(key => /^(gomoku\/|avatars\/(boy-cap|cat|girl-braids)\.jpg$)/.test(key));
const assets = Object.fromEntries(artwork.map(key => [key, assetUrl(key)]));

function styles() {
  const base = read(mini + '/app.wxss').split('.fb-brand {')[0];
  const styles = ['templates/board-corners', 'templates/room-create', 'templates/score-entry',
    'templates/board-ui', 'packages/gomoku/table/index'].map(name => read(mini + '/' + name + '.wxss'));
  // Use each phone's content box for rpx, viewport heights and breakpoints.
  const original = [base, ...styles].join('\n')
    .replace(/^@import.*$/gm, '').replace(/^page *\{/gm, '.board-game {')
    .replace(/([\d.]+)rpx/g, (_, n) => +(n / 7.5).toFixed(5) + 'cqw')
    .replace(/(\d+)vh/g, '$1cqh')
    .replace(/@media\s*\((m(?:ax|in)-(?:height|width))/g, '@container ($1')
    .replace(/\bimage\b(?=\s*\{)/g, 'img');
  return [original, read('phone.css'), read('lobby.css')].join('\n');
}

// Only the small, dependency-free CommonJS modules used by this preview.
function modules() {
  const definitions = new Map();
  function wrap(id) {
    if (definitions.has(id)) return id;
    const code = read(mini + '/' + id + '.js').replace(/require\(["']([^"']+)["']\)/g, (_, target) => {
      const dependency = path.posix.join(path.posix.dirname(id), target);
      return 'load(' + JSON.stringify(wrap(dependency)) + ')';
    });
    definitions.set(id, JSON.stringify(id) + ': (module) => {\n' + code + '\n}');
    return id;
  }
  const table = wrap('packages/gomoku/table/board');
  const rules = wrap('packages/gomoku/match');
  const view = wrap('utils/board-view');
  const qr = wrap('libs/qrcode/index');
  return `/* ${read(mini + '/libs/qrcode/LICENSE')} */
const modules = {${[...definitions.values()].join(',\n')}};
const cache = new Map();
function load(id) {
  if (!cache.has(id)) {
    const module = { exports: {} };
    modules[id](module);
    cache.set(id, module.exports);
  }
  return cache.get(id);
}
const table = load('${table}'), rules = load('${rules}'), clockView = load('${view}'), QRCode = load('${qr}');`;
}
function build() {
  const code = [
    modules(), 'const copy = ' + JSON.stringify(copy) + ', assets = ' + JSON.stringify(assets) + ';',
    ...['game.js', 'lobby.js', 'table.js', 'sheets.js', 'app.js'].map(read),
  ].join('\n');
  const html = read('page.html')
    .replace('/* frame */', () => read('frame.css'))
    .replace('/* phone */', () => styles())
    .replace('/* preview */', () => code);
  if (/data:(image|audio)|;base64,|@import\b/.test(html)) throw Error('Unexpected embedded asset or stylesheet');
  return html;
}
if (require.main === module) {
  const out = path.resolve(process.argv[2] || path.join(__dirname, 'dist/index.html'));
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, build());
  console.log(out);
}
module.exports = { build };
