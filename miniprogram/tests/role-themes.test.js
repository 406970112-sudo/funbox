const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const { ROLE_THEMES } = require("../utils/role-themes");
const { FESTIVALS } = require("../utils/festivals");
const { applyNavigationBarTheme } = require("../utils/theme");
const read = name => fs.readFileSync(path.resolve(__dirname, "..", name), "utf8");

test("all role effects have visible initial phases, distinct artwork and motion controls", t => {
  let definition;
  global.Component = options => { definition = options; };
  require("../components/fb-role-weather/index");
  t.after(() => { delete global.Component; });
  const layer = { data: { ...definition.data }, setData(patch) { Object.assign(this.data, patch); } };
  const select = (id, motion, compact = false) => {
    definition.observers["kind, motion, compact"].call(layer, id, motion, compact);
    return layer.data.drops.length;
  };
  const art = read("components/fb-role-weather/motifs.wxss");
  const motifs = new Set();
  for (const { key } of ROLE_THEMES) {
    const full = select(key, "full");
    assert.ok(full >= 15);
    assert.equal(new Set(layer.data.drops.map(d => d.style)).size, full);
    assert.ok(layer.data.drops.every(d => d.style.includes("--offset:-")));
    motifs.add(layer.data.motif);
    for (const type of ["grain", "accent"]) assert.ok(art.includes("." + layer.data.motif + " ." + type + " {"));
    const light = select(key, "light");
    assert.ok(light > 0 && light < full);
    assert.ok(select(key, "full", true) < full);
    assert.equal(select(key, "off"), 0);
  }
  assert.equal(motifs.size, 17);
  definition.pageLifetimes.hide.call(layer);
  assert.ok(layer.data.paused);
  definition.pageLifetimes.show.call(layer);
  assert.ok(!layer.data.paused);
  assert.equal(read("templates/tab-page.wxml").match(/<fb-role-weather\b/g).length, 1);
  assert.match(read("components/fb-role-weather/index.wxss"), /pointer-events: none/);
});

function jpegSize(file) {
  const buf = fs.readFileSync(path.resolve(__dirname, "..", file));
  assert.equal(buf.readUInt16BE(0), 0xffd8);
  for (let pos = 2; pos < buf.length - 9;) {
    const type = buf.readUInt16BE(pos);
    if (type === 0xffc0 || type === 0xffc2) {
      return [buf.readUInt16BE(pos + 7), buf.readUInt16BE(pos + 5)];
    }
    pos += 2 + buf.readUInt16BE(pos + 2);
  }
  assert.fail("invalid JPEG: " + file);
}

test("store and owned grids render a native image over main-package fallback without the async component", () => {
  const markup = read("packages/points/index.wxml");
  const grid = markup.slice(markup.indexOf('<view class="grid">'));
  assert.match(grid, /wx:for="{{list}}"[\s\S]*?<template is="store-cover" data="{{item:item,card:true}}"/);
  assert.equal(markup.match(/is="store-cover" data="{{item:item,card:false}}"/g).length, 2);
  const cover = markup.split('<template name="store-cover">')[1].split('</template>')[0];
  assert.match(cover, /is="theme-art"[\s\S]*<image [^>]*src="{{item.coverSrc}}"[\s\S]*<fb-role-cover wx:if="{{!card && item.isRole}}"/);
  assert.doesNotMatch(cover, /lazy-load|wx:else/);
  assert.match(read("packages/points/index.wxss"), /grid-template-columns:repeat\(3,minmax\(0,1fr\)\)/);
  assert.ok(read("packages/role-covers/index.wxml").includes('/packages/role-covers/images/{{theme}}.jpg'));
  const config = require("../packages/points/index.json");
  assert.equal(config.usingComponents["fb-role-cover"], "/packages/role-covers/index");
  assert.equal(config.componentPlaceholder["fb-role-cover"], "view");
});

test("all 35 store covers have room for high-density crops within the two package budgets", () => {
  for (const { id } of ROLE_THEMES) {
    const [localW, localH] = jpegSize("packages/points/art/themes/" + id + ".jpg");
    assert.ok(localW >= 768 && localH >= 400, id);
    const [w, h] = jpegSize("packages/role-covers/images/" + id + ".jpg");
    assert.ok(w >= 1700 && h >= 900, id);
  }
  for (const id of ["new-year", ...FESTIVALS.map(f => f.id)]) {
    const [w, h] = jpegSize("packages/points/art/themes/" + id + ".jpg");
    assert.ok(w >= 1440 && h >= 760, id);
  }
  for (const name of ["points", "role-covers"]) {
    const dir = path.resolve(__dirname, "../packages", name);
    const bytes = fs.readdirSync(dir, { recursive: true })
      .map(file => fs.statSync(path.join(dir, file)))
      .reduce((sum, stat) => sum + (stat.isFile() ? stat.size : 0), 0);
    assert.ok(bytes < 2 * 1024 * 1024, name + " " + bytes);
  }
});

test("role cards preserve aspect ratio and use HD art with a local fallback", () => {
  for (const route of ["pages/index/panel", "pages/discover/panel", "pages/profile/panel", "pages/theme-settings/index"]) {
    const config = require("../" + route + ".json");
    assert.equal(config.usingComponents["fb-role-hd"], "/packages/admin/role-art/index");
    assert.equal(config.componentPlaceholder["fb-role-hd"], "view");
  }
  for (const file of ["pages/index/panel", "pages/profile/panel", "templates/discover-entry", "templates/theme-art", "packages/admin/role-art/index"]) {
    assert.doesNotMatch(read(file + ".wxml"), /(?:role-thumb|role-portrait|class="hd")[^>]*scaleToFill/);
  }
  for (const { key, src } of ROLE_THEMES) {
    const base = "packages/admin/role-art/images/" + key;
    const [w, h] = jpegSize(base + ".jpg");
    const [tw, th] = jpegSize(src.slice(1));
    assert.ok(w >= 1400 && h >= 400);
    assert.ok(Math.abs(w / h - tw / th) < .03);
    assert.ok(jpegSize(base + "-profile.jpg")[0] >= 960);
  }
});

test("navigation, overscroll and the first gradient stop use the same role background", t => {
  let bar, bg;
  global.wx = { setNavigationBarColor(v) { bar = v; }, setBackgroundColor(v) { bg = v; } };
  t.after(() => { delete global.wx; });
  for (const role of ROLE_THEMES) {
    applyNavigationBarTheme(role.id);
    assert.equal(bar.backgroundColor, role.base);
    assert.equal(bg.backgroundColorTop, role.base);
    assert.equal(bg.backgroundColorBottom, role.base);
  }
  assert.match(read("templates/role-themes.wxss"), /linear-gradient\(180deg, var\(--role-base\) 0,/);
});
