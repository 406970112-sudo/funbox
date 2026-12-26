const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const seed = require("../config/asset-seed");
const source = require("../../frontend/scripts/mini-asset-source.cjs");
const fs = require("node:fs");
const { ROLE_THEMES, NARUTO_THEMES, SEA_THEMES, JUJUTSU_THEMES } = require("../utils/role-themes");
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
  assert.ok(seed[file], file);
  const buf = fs.readFileSync(source(file));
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

test("store and owned grids layer each cover over the theme preview and reserve HD downloads for detail and zoom", () => {
  const markup = read("packages/points/index.wxml");
  const grid = markup.slice(markup.indexOf('<view class="grid">'));
  assert.match(grid, /wx:for="{{list}}"[\s\S]*?<template is="store-cover" data="{{item:item,card:true}}"/);
  assert.equal(markup.match(/is="store-cover" data="{{item:item,card:false}}"/g).length, 2);
  const cover = markup.split('<template name="store-cover">')[1].split('</template>')[0];
  assert.match(cover, /is="theme-art"[\s\S]*<fb-asset [^>]*src="{{item.coverSrc}}" mode="aspectFill" fallback=""[\s\S]*<fb-asset wx:if="{{!card && item.isRole}}"[^>]*src="role-covers\/{{item.id}}.jpg" mode="aspectFill" fallback=""/);
  assert.doesNotMatch(cover, /lazy-load|wx:else/);
  assert.match(read("packages/points/index.wxss"), /grid-template-columns:repeat\(3,minmax\(0,1fr\)\)/);
  assert.ok(!require("../app.json").subPackages.some(pkg => pkg.root === "packages/role-covers"));
  assert.doesNotMatch(JSON.stringify(require("../packages/points/index.json")), /fb-role-cover/);
});

test("all 35 online store covers have room for high-density crops", () => {
  for (const { id } of ROLE_THEMES) {
    const [cardW, cardH] = jpegSize("theme-covers/" + id + ".jpg");
    assert.ok(cardW >= 768 && cardH >= 400, id);
    const [w, h] = jpegSize("role-covers/" + id + ".jpg");
    assert.ok(w >= 1700 && h >= 900, id);
  }
  for (const id of ["new-year", ...FESTIVALS.map(f => f.id)]) {
    const [w, h] = jpegSize("theme-covers/" + id + ".jpg");
    assert.ok(w >= 1440 && h >= 760, id);
  }
  const dir = path.resolve(__dirname, "../packages/points");
  const bytes = fs.readdirSync(dir, { recursive: true })
    .map(file => fs.statSync(path.join(dir, file)))
    .reduce((sum, stat) => sum + (stat.isFile() ? stat.size : 0), 0);
  assert.ok(bytes < 2 * 1024 * 1024, "points " + bytes);
});

test("role cards keep a matching preview underneath HD art and never wait for the admin subpackage", () => {
  for (const route of ["pages/index/panel", "pages/discover/panel", "pages/profile/panel", "pages/theme-settings/index"]) {
    assert.doesNotMatch(read(route + ".json"), /fb-role-hd|packages\/admin/);
  }
  for (const file of ["pages/index/panel", "pages/profile/panel", "templates/discover-entry"]) {
    const markup = read(file + ".wxml");
    assert.match(markup, /<fb-asset class="role-portrait[^"]*" src="{{roleTheme.src}}" mode="aspectFill"/);
    const suffix = file === "pages/profile/panel" ? "-profile" : "";
    const hd = 'src="admin-roles/{{roleTheme.key}}' + suffix + '.jpg" mode="aspectFill"';
    assert.ok(markup.indexOf(hd) > markup.indexOf('src="{{roleTheme.src}}"'), file);
  }
  assert.match(read("templates/theme-art.wxml"), /<fb-asset [^>]*role-thumb" src="{{item.src}}" mode="aspectFill"/);
  assert.match(read("pages/theme-settings/index.wxml"), /<fb-asset [^>]*src="admin-roles\/{{preview.key}}.jpg" mode="aspectFill"/);
  for (const { key, src } of ROLE_THEMES) {
    const base = "admin-roles/" + key;
    const [w, h] = jpegSize(base + ".jpg");
    const [tw, th] = jpegSize(src);
    assert.ok(w >= 1400 && h >= 400);
    assert.ok(Math.abs(w / h - tw / th) < .03);
    assert.ok(jpegSize(base + "-profile.jpg")[0] >= 960);
  }
});

test("海绵宝宝图库及偏好缩略图使用独立构图，海报失败后保留缩略图和暗底", () => {
  const picker = read("pages/theme-settings/index.wxml");
  const art = read("templates/theme-art.wxml");
  assert.match(art, /<fb-asset wx:if="{{item.sea}}" class="theme-art sea-thumb" src="{{item.src}}" mode="aspectFill"/);
  assert.match(read("pages/interaction-settings/index.wxml"), /is="theme-art" data="{{item:currentTheme}}"/);
  assert.match(picker, /is="theme-art" data="{{item:preview}}"[\s\S]+?wx:if="{{preview.sea}}"[^>]*src="sea\/{{preview.key}}-preview.jpg"[^>]*fallback=""[\s\S]+?wx:elif="{{preview.isRole && !preview.naruto && !preview.jujutsu}}"/);
  assert.match(read("pages/theme-settings/index.wxss"), /\.sea-hero \{ background: #07172c;/);
  for (const role of SEA_THEMES) {
    assert.ok(seed[role.icon], role.icon);
    const [w, h] = jpegSize(role.src);
    const [previewW, previewH] = jpegSize("sea/" + role.key + "-preview.jpg");
    assert.ok(Math.abs(w / h - 1.58) < .10, role.src);
    assert.ok(Math.abs(previewW / previewH - 2.1) < .15, role.key);
    assert.ok(previewW > w && previewH > h, role.key);
  }
});

test("火影主卡、个人资料及图标按角色独立加载，分享卡复用深浅底适配图", () => {
  const { shareSkin } = require("../components/share-rewards/theme");
  const { assetUrl } = require("../utils/online-assets");
  const keys = new Set();
  for (const role of NARUTO_THEMES) {
    for (const key of [role.src, role.profile]) {
      const [width, height] = jpegSize(key);
      assert.equal(width, height * 3, key);
      assert.ok(width >= 840, key);
    }
    for (const key of [role.src, role.profile, role.icon]) {
      assert.ok(!keys.has(key), key);
      keys.add(key);
      assert.ok(assetUrl(key).startsWith("https://xwhub.cn/miniprogram/naruto/"), key);
      assert.ok(assetUrl(key).includes(seed[key]), key);
    }
    const { art } = shareSkin("theme-" + role.id);
    assert.equal(art, role.light ? "share-rewards/default.png" : "share-rewards/role-rengoku.png");
    assert.ok(seed[art]);
  }
  assert.equal(keys.size, 36);
  assert.deepEqual([...keys].sort(), Object.keys(seed).filter(key => key.startsWith("naruto/")).sort());
});

test("火影点缀只在对应面板和设置页注册，预览及正式页面不叠加旧角色特效", () => {
  const tag = "fb-ninja-effects";
  assert.ok(!JSON.parse(read("app.json")).usingComponents[tag]);
  for (const route of ["index/panel", "discover/panel", "profile/panel", "theme-settings/index", "interaction-settings/index"]) {
    const base = "pages/" + route;
    assert.equal(JSON.parse(read(base + ".json")).usingComponents[tag], "/components/fb-ninja-effects/index");
    assert.match(read(base + ".wxml"), /<fb-ninja-effects\b/);
  }
  for (const path of ["templates/tab-page.wxml", "pages/theme-settings/preview.wxml"]) {
    assert.match(read(path), /<fb-role-weather\b[^>]*!roleTheme\.naruto/);
  }
  const card = read("templates/naruto.wxml");
  assert.match(card, /<fb-ninja-effects wx:if="{{active && festivalMotion !== 'off'}}"/);
  assert.match(card, /roleTheme\.profile : roleTheme\.src/);
  assert.match(read("components/fb-ninja-effects/index.wxss"), /pointer-events: none/);
});

test("navigation, overscroll and the first gradient stop use the same role background", t => {
  let bar, bg;
  global.wx = { setNavigationBarColor(v) { bar = v; }, setBackgroundColor(v) { bg = v; } };
  t.after(() => { delete global.wx; });
  for (const role of [...ROLE_THEMES, ...NARUTO_THEMES, ...SEA_THEMES, ...JUJUTSU_THEMES]) {
    applyNavigationBarTheme(role.id);
    assert.equal(bar.backgroundColor, role.base);
    assert.equal(bg.backgroundColorTop, role.base);
    assert.equal(bg.backgroundColorBottom, role.base);
  }
  assert.match(read("templates/role-themes.wxss"), /linear-gradient\(180deg, var\(--role-base\) 0,/);
});
