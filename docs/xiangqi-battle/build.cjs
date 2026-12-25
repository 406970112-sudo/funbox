// Build one directly playable file. Only JS and CSS are bundled, media stays online.
const fs = require('node:fs');
const path = require('node:path');
const { build: model } = require('./build-model.cjs');
const read = file => fs.readFileSync(path.resolve(__dirname, file), 'utf8');
const mini = file => read('../../miniprogram/' + file);
const { assetUrl } = require('../../miniprogram/utils/online-assets');
const keys = Object.keys(require('../../miniprogram/config/asset-seed')).filter(key =>
  /^(three-card\/(voice-tools|chat|chat-faces|shocked-cat)\.png|table-props\/props-icons\.png|xiangqi\/|gomoku\/.*\.(mp3|jpg)$|points\/xiangqi.png|avatars\/(cat|boy-shirt|girl-bow).jpg)/.test(key));
const urls = Object.fromEntries(keys.map(key => [key, assetUrl(key)]));

function styles() {
  // Each phone has its own viewport and 750 rpx width. Keep the original px rules.
  const tokens = mini('app.wxss').match(/page\s*\{([\s\S]*?)\n\}/)[1].split('min-height')[0];
  const wxss = ['templates/board-corners', 'templates/xiangqi-board', 'templates/board-ui',
    'packages/xiangqi/table/index'].map(name => mini(name + '.wxss')).join('\n');
  return ':root {' + tokens + '}\n' + wxss
    .replace(/^@import .*;$|^page \{.*\}$/gm, '')
    .replace(/^button(?=[ {])/gm, ':where(.board-game) button')
    .replace(/(\d+)rpx\b/g, (_, n) => Number((n / 7.5).toFixed(5)) + 'cqw')
    .replace(/@media\s*\((m(?:ax|in)-(?:height|width):)/g, '@container game ($1')
    .replace(/(\d+)vh\b/g, '$1cqh')
    .replace(/([ >])view\b/g, '$1div').replace(/([ >])text(?=[ :{,.])/g, '$1span')
    .replace('.transport slider', '.transport input')
    .replace(/\.fields switch/g, '.fields input');
}

function encoder() {
  const lib = '../../miniprogram/libs/qrcode/';
  const modules = fs.readdirSync(path.join(__dirname, lib)).filter(name => name.endsWith('.js')).sort()
    .map(file => `'./${file.slice(0, -3)}': (module, require) => {\n${read(lib + file)}\n}`).join(',\n');
  return `/* ${read(lib + 'LICENSE')} */
  window.QRCode = (() => {
    const modules = {${modules}};
    const instances = {};
    function require(key) {
      if (!instances[key]) {
        const mod = instances[key] = {};
        modules[key](mod, require);
      }
      return instances[key].exports;
    }
    return require('./index');
  })();`;
}

function build() {
  const page = read('preview.html.in');
  const css = [styles(), read('shell.css'), read('battle.css'), read('lobby.css'), read('talk.css')].join('\n');
  const script = [
    `const media = ${JSON.stringify(urls)}; window.assetUrl = key => media[key] || '';`,
    encoder(), model(), read('talk.js'), read('lobby.js'), read('render.js'), read('app.js')
  ].join('\n');
  return page.replace('/* style */', () => css).replace('/* script */', () => script)
    .replaceAll('LOGO_URL', urls['points/xiangqi.png']);
}

if (require.main === module) {
  const out = path.join(__dirname, 'dist');
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, 'index.html'), build());
  console.log(path.join(out, 'index.html'));
}
module.exports = { build, urls };
