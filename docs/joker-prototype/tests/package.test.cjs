const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname,'../miniprogram');
const files = fs.readdirSync(root,{recursive:true}).filter(p => fs.statSync(path.join(root,p)).isFile());
const read = file => fs.readFileSync(path.join(root,file),'utf8');
const resolve = (file, ref) => ref.startsWith('/') ? ref.slice(1) : path.join(path.dirname(file),ref);
const app = require('../miniprogram/app.json');

test('原生样稿的主包与巡演分包只含代码，WXSS 在线装饰统一走项目域名', () => {
  assert.equal(require('../project.config.json').miniprogramRoot,'miniprogram/');
  for (const file of files) {
    const code = read(file);
    assert.match(file,/\.(js|wxss|wxml|json)$/);
    assert.doesNotMatch(code,/data:(image|audio|video)\/|<web-view\b/i,file);
    if (file.endsWith('.wxss')) {
      for (const [,url] of code.matchAll(/url\(["']?([^)"']+)/gi))
        assert.match(url,/^https:\/\/xwhub\.cn\/miniprogram\//,file);
    }
    if (file.endsWith('.json')) JSON.parse(code);
  }
});

test('原生模板和样式依赖齐全，include 内部使用的模板在本文件作用域可见', () => {
  for (const file of files) {
    if (!file.endsWith('.wxml') && !file.endsWith('.wxss')) continue;
    const text = read(file);
    const imports = [text];
    for (const [,ref] of text.matchAll(/(?:<(?:include|import) src=|@import\s+)["']([^"']+)["']/g)) {
      const child = resolve(file,ref);
      assert.ok(files.includes(child),file+' -> '+child);
      if (text.includes('<import src="'+ref+'"')) imports.push(read(child));
    }
    for (const [,name] of text.matchAll(/<template [^>]*?is="([\w-]+)"/g)) {
      assert.ok(imports.some(part => part.includes('name="'+name+'"')),file+' -> '+name);
    }
  }
});

test('牌桌使用公共排序、选中与菜单图标，牌堆和星币保留弱网占位', () => {
  const page = file => read('packages/joker/' + file);
  const controls = page('index.wxml');
  const stage = page('stage.wxml');
  const sort = controls.match(/<button class="jk-sort"[\s\S]*?<\/button>/)[0];
  assert.match(sort,/class="media-sort /);
  assert.doesNotMatch(sort,/bar-arrow|⇅/);
  assert.match(page('stage.wxss'),/@import "\/templates\/media-controls.wxss"/);
  assert.match(read('templates/media-controls.wxss'),/\.media-sort::after/);
  assert.match(controls,/src="three-card\/card.png"[^>]*><view class="jk-blue-back"/);
  assert.match(page('fragments.wxml'),/src="points\/coin.png"[^>]*><view class="jk-coin-fallback"/);
  assert.match(stage,/class="jk-tick"[^>]*><view class="chat-tick"/);
  const links = stage.match(/<button class="menu-link[^>]*>.*?<\/button>/g);
  assert.ok(links.length);
  for (const link of links) assert.match(link,/hover-class="fb-tap-row".*class="info-chevron"/);
  assert.match(read('pages/discover/index.wxml'),/class="admin-tick"/);
});

test('内置模板与样稿清单一致，所有区块、动作、手势都绑定本地代码', () => {
  let controller;
  global.wx = {};
  global.Page = c => { controller = c; };
  require('../miniprogram/packages/joker/index.js');
  const {catalog,defaults,validate} = require('../miniprogram/utils/template-contract');
  const spec = require('../pilots/game.joker.json');
  const key = spec.pageKey;
  assert.deepEqual(catalog[key],require('../pilots/template-pages.json')[0]);
  assert.deepEqual(defaults[key],spec);
  assert.equal(validate(key,spec).contract,3);
  const pkg = app.subPackages[0];
  assert.equal(pkg.root+'/'+pkg.pages[0],catalog[key].route);
  assert.equal(catalog[key].feature,'joker');
  const body = read(catalog[key].route + '.wxml');
  for (const block of spec.blocks) {
    assert.ok(body.includes("region.type === '"+block.type+"'"),block.type);
    if (block.onTap) assert.equal(typeof controller[block.onTap],'function',block.type);
  }
  for (const file of files.filter(f => f.endsWith('.wxml') && f.startsWith(pkg.root+'/'))) {
    for (const [,handler] of read(file).matchAll(/(?:bind|catch):?\w+="([\w]+)"/g)) {
      assert.equal(typeof controller[handler],'function',file+' -> '+handler);
    }
  }
});
