const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createHash } = require('node:crypto');
const { PNG } = require('pngjs');
const { icons, tones } = require('../../scripts/generate-notebook-icons.cjs');
const miniAssetSource = require('../../frontend/scripts/mini-asset-source.cjs');
const { assetUrl } = require('../utils/online-assets');
const root = path.resolve(__dirname, '../packages/notebook');

test('online notebook icons are available on first launch with unclipped centered artwork', () => {
  assert.ok(!fs.existsSync(path.join(root, 'assets')));
  for (const name of Object.keys(icons)) {
    let expectedAlpha;
    for (const tone of Object.keys(tones)) {
      const key = `notebook/${name}-${tone}.png`;
      const data = fs.readFileSync(miniAssetSource(key));
      const digest = createHash('sha1').update(data).digest('hex');
      assert.equal(assetUrl(key), `https://xwhub.cn/miniprogram/notebook/${name}-${tone}.${digest}.png`);
      const png = PNG.sync.read(data);
      assert.equal(png.width, 96, name);
      assert.equal(png.height, 96, name);
      const alpha = [];
      let left = 96, right = 0, top = 96, bottom = 0;
      for (let y = 0; y < 96; y++) for (let x = 0; x < 96; x++) {
        const a = png.data[(y * 96 + x) * 4 + 3];
        alpha.push(a);
        if (a > 0) { left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y); }
      }
      assert.ok(left >= 4 && right <= 91 && top >= 4 && bottom <= 91, `${name}: transparent padding on all sides`);
      assert.ok(Math.abs((left + right) / 2 - 47.5) <= 8, `${name}: horizontal center`);
      assert.ok(Math.abs((top + bottom) / 2 - 47.5) <= 8, `${name}: vertical center`);
      if (expectedAlpha) assert.deepEqual(alpha, expectedAlpha, `${name}: tones preserve geometry`);
      expectedAlpha = alpha;
    }
  }
});

test('nb-icon validates properties, preserves square size, and falls back to a supported asset', () => {
  let component;
  vm.runInNewContext(fs.readFileSync(path.join(root, 'components/nb-icon/index.js'), 'utf8'), { Component: x => { component = x; } });
  assert.equal(component.properties.size.value, 40);
  const context = { setData(x) { this.data = x; } };
  const observe = component.observers['name, tone, size'];
  const markup = fs.readFileSync(path.join(root, 'components/nb-icon/index.wxml'), 'utf8');
  assert.match(markup, /<fb-asset\b[^>]*src="{{source}}"[^>]*fallback=""[^>]*>[\s\S]*{{fallback}}[\s\S]*<\/fb-asset>/);
  for (const name of Object.keys(icons)) {
    for (const [tone, ink] of Object.entries(tones)) {
      observe.call(context, name, tone, 32);
      assert.equal(context.data.source, `notebook/${name}-${tone}.png`);
      assert.equal(context.data.displaySize, 32);
      assert.equal(context.data.fallbackInk, ink);
      assert.ok(context.data.fallback);
    }
  }
  observe.call(context, '../unknown', 'unknown', -1);
  assert.equal(context.data.source, 'notebook/document-default.png');
  assert.equal(context.data.displaySize, 40);
});

test('home icon variants accept notebook colors without generating asset URLs', () => {
  let component;
  vm.runInNewContext(fs.readFileSync(path.join(root, 'components/nb-icon/index.js'), 'utf8'), { Component: x => { component = x; } });
  const context = { data: { ...component.data }, setData(x) { Object.assign(this.data, x); } };
  const observe = component.observers['name, tone, size'];
  for (const [name, tone] of [['lock','inherit'], ['unlock','inherit'], ['document','inherit'], ['checklist','inherit'], ['pin','solid'], ['star','gold']]) {
    observe.call(context, name, tone, 48);
    assert.equal(context.data.shape, name);
    assert.equal(context.data.source, '');
  }
  component.observers.color.call(context, '#7B61FF');
  assert.equal(context.data.ink, '#7B61FF');
  component.observers.color.call(context, '#ffff00; display:none');
  assert.equal(context.data.ink, component.data.ink);
  observe.call(context, 'lock', 'default', 40);
  assert.equal(context.data.shape, '');
  assert.match(context.data.source, /lock-default\.png$/);
});

test('home exposes named create, management, and encryption controls using shared icons', () => {
  const markup = fs.readFileSync(path.join(root, 'index/index.wxml'), 'utf8');
  assert.match(markup, /class="encryption-management"[^>]*bindtap="openSecurity"/);
  const { blocks } = require('../utils/template-defaults')['notes.home'];
  assert.equal(blocks.find(b => b.type === 'header').onTap, 'manageBooks');
  assert.match(markup, /class="nb-manage-btn"[^>]*bindtap="handleTemplateTap"/);
  assert.equal(blocks.find(b => b.type === 'notebooks').newNote, '新建笔记');
  assert.match(markup, /<text>{{region.newNote}}<\/text>/);
  assert.doesNotMatch(markup, /assets\/icons\/|[›×✓]/);
  const config = JSON.parse(fs.readFileSync(path.join(root, 'index/index.json'), 'utf8'));
  assert.equal(config.usingComponents['nb-icon'], '../components/nb-icon/index');
});
