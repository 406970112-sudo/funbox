const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { assetUrl } = require("../utils/online-assets");
const { getRoleTheme } = require("../utils/role-themes");
const read = file => fs.readFileSync(path.join(__dirname, "..", file), "utf8");
const panels = [
  ["home", "pages/index/panel", ["openMahjong"]],
  ["discover", "templates/discover-entry", ["openHolidays"]],
  ["profile", "pages/profile/panel", ["openAuth", "openSettings"]],
];
const roles = ["sponge", "star", "squid", "gary", "sandy", "krabs"];

test("海底横幅与旧角色分支互斥，预览复用三个面板和原生入口", () => {
  const preview = read("pages/theme-settings/preview.wxml");
  for (const [name, file, taps] of panels) {
    const markup = read(file + ".wxml");
    const branch = markup.match(/<view wx:if="{{roleTheme\.sea}}" class="sea-scene[^>]*>([\s\S]*?)<\/view>/);
    assert.ok(branch, name);
    const following = markup.slice(branch.index + branch[0].length);
    assert.match(following, /^\s*(?:<template wx:elif="[^"]+"[^>]*\/>\s*)*<block wx:elif="{{roleTheme}}">/);
    assert.equal((branch[1].match(/<fb-asset /g) || []).length, 1);
    assert.ok(branch[1].includes('src="sea/{{roleTheme.key}}-' + name + '.jpg" mode="aspectFill"'));
    assert.doesNotMatch(branch[1], /roleTheme.src|admin-roles|bindtap|catchtap/);
    for (const tap of taps) assert.ok(markup.includes('bindtap="' + tap + '"'));
    assert.match(preview, new RegExp("<" + name + '-panel [^>]*role-theme="{{roleTheme}}"'));
  }
  const styles = read("templates/role-themes.wxss");
  assert.match(styles, /\.sea-scene\s*\{[^}]*pointer-events:\s*none;[^}]*background:\s*#0/);
  assert.match(styles, /prefers-reduced-motion:\s*reduce[^}]*\.sea-scene::after/);
  assert.match(preview, /include src="\/custom-tab-bar\/index.wxml"/);
});

test("六款海底主题的首页、发现、我的首启图片使用独立版本，选中态颜色随角色切换", () => {
  const urls = new Set();
  for (const key of roles) {
    const role = getRoleTheme("role-" + key);
    assert.ok(role?.sea, key);
    assert.match(role.style, /--role-filter:brightness\(0\)/);
    assert.match(role.style, /--role-pill:rgb\(/);
    for (const [name] of panels) {
      const url = assetUrl("sea/" + key + "-" + name + ".jpg");
      assert.match(url, /^https:\/\/xwhub\.cn\/miniprogram\/sea\/[a-z-]+\.[a-f0-9]{40}\.jpg$/);
      urls.add(url);
    }
  }
  assert.equal(urls.size, roles.length * panels.length);
  const bar = read("custom-tab-bar/index.wxss");
  assert.match(bar, /\.tabbar-item--active \.tabbar-icon-pill\s*\{[^}]*var\(--role-pill,/);
  assert.match(bar, /\.tabbar-icon--overlay\s*\{[^}]*var\(--role-filter,/);
});

function luminance(color) {
  const rgb = color.startsWith("#")
    ? [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16))
    : color.match(/\d+/g).map(Number);
  return rgb.reduce((sum, channel, i) => {
    const c = channel / 255;
    return sum + [.2126, .7152, .0722][i] * (c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4);
  }, 0);
}

test("海底系列在页面和入口渐变两端保留可读的标题、小字和底栏标签", () => {
  const check = (key, text, background) => {
    const a = luminance(text);
    const b = luminance(background);
    const ratio = (Math.max(a, b) + .05) / (Math.min(a, b) + .05);
    assert.ok(ratio >= 4.5, [key, text, background, ratio].join(" "));
  };
  for (const key of roles) {
    const { ink, muted, accent, contrast, base, top, card, tint, shade } = getRoleTheme("role-" + key);
    const stops = [base, top, card, tint, shade];
    if (key === "sponge") {
      const styles = read("pages/index/panel.wxss");
      for (const [, gradient] of styles.matchAll(/\.theme-role-sponge [^{]+\{ background: linear-gradient\(([^)]+)\)/g)) {
        stops.push(...gradient.match(/#[0-9a-f]{6}/g));
      }
      check(key, "#704809", "#fff1ad");
      check(key, "#744a02", "#ffef9d");
    }
    for (const background of stops) {
      check(key, ink, background);
      check(key, muted, background);
    }
    for (const background of [base, card, tint, contrast]) check(key, accent, background);
  }
});
