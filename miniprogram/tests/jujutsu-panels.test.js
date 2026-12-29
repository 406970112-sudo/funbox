const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { execFileSync } = require("node:child_process");
const { JUJUTSU_THEMES, getRoleTheme } = require("../utils/role-themes");
const { assetUrl } = require("../utils/online-assets");

const root = path.resolve(__dirname, "..");
const read = file => fs.readFileSync(path.join(root, file), "utf8");
const panels = [
  { tab: "home", page: "index", file: "pages/index/panel", field: "src" },
  { tab: "discover", page: "discover", file: "templates/discover-entry", field: "discoverSrc" },
  { tab: "profile", page: "profile", file: "pages/profile/panel", field: "profileSrc" },
];

test("咒术回战三个面板与外观预览共用分页面立绘和首启清单", () => {
  const preview = read("pages/theme-settings/preview.wxml");
  const urls = new Set();
  for (const { tab, file, field } of panels) {
    const markup = read(file + ".wxml");
    assert.match(preview, new RegExp("<" + tab + '-panel [^>]*role-theme="{{roleTheme}}"'));
    const art = markup.match(/<fb-asset\b[^>]*>/g).find(tag => tag.includes('src="{{roleTheme.' + field + '}}"'));
    assert.ok(art, file);
    assert.match(art, /mode="aspectFill"/);
    assert.match(art, /aria-hidden="true"/);
    assert.doesNotMatch(art, /bindtap|catchtap/);
    for (const role of JUJUTSU_THEMES) {
      assert.equal(role.jujutsu, true);
      assert.equal(role[field], "jujutsu/" + role.key + "-" + tab + ".jpg");
      const url = assetUrl(role[field]);
      assert.match(url, /^https:\/\/xwhub\.cn\/miniprogram\/jujutsu\/[a-z-]+\.[a-f0-9]{40}\.jpg$/);
      urls.add(url);
    }
  }
  assert.equal(urls.size, 18);
});

// Where the WeChat compiler is available, exercise real conditional branches.
const compiler = path.join(process.env.WCC_DIR ||
  "/Applications/wechatwebdevtools.app/Contents/Resources/app.asar.unpacked/node_modules/wcc-exec",
  process.platform === "win32" ? "wcc.exe" : "wcc");

test("咒术回战切换后只渲染当前立绘，保留登录、游客与混合搜索的原生入口", {
  skip: !fs.existsSync(compiler) && "需要微信开发者工具的 wcc",
}, () => {
  const files = new Set();
  function include(file) {
    if (files.has(file)) return;
    files.add(file);
    for (const [, src] of read(file).matchAll(/<(?:import|include)\s+src="([^"]+)"/g)) {
      include(src.startsWith("/") ? src.slice(1) : path.posix.join(path.posix.dirname(file), src));
    }
  }
  const route = name => "pages/" + name + "/panel.wxml";
  for (const { page } of panels) include(route(page));
  const code = execFileSync(compiler, [...files].map(file => "./" + file), {
    cwd: root, encoding: "utf8", maxBuffer: 8 * 1024 * 1024,
  });
  const runtime = { console };
  runtime.window = runtime;
  vm.runInNewContext(code, runtime);
  function flatten(node) {
    return typeof node === "object" ? [node, ...(node.children || []).flatMap(flatten)] : [];
  }
  for (const { page, field } of panels) {
    const render = runtime.$gwx("./" + route(page));
    for (const roleTheme of [getRoleTheme("role-sponge"), ...JUJUTSU_THEMES, getRoleTheme("role-giyu")]) {
      for (const themePreview of [false, true]) {
        for (const isLoggedIn of [false, true]) {
          const nodes = flatten(render({
            roleTheme, themePreview, isLoggedIn, active: true, entryState: "ready",
            featureEntries: { mahjong: "visible", holidays: "visible" },
            homePinnedCards: [], quickRecords: [], recentTools: [], activeCategory: "life",
            toolGroups: { life: { items: [{ id: "holidays" }] } },
            searchQuery: themePreview ? "" : "假",
            searchResults: [{ id: "holidays" }, { id: "notebook" }],
          }));
          const images = nodes.filter(n => n.tag === "wx-fb-asset" && n.attr.mode === "aspectFill");
          const srcs = images.map(n => n.attr.src);
          if (roleTheme.jujutsu) assert.deepEqual(srcs, [roleTheme[field]]);
          else assert.ok(srcs.length && srcs.every(src => !src.startsWith("jujutsu/")));
          const tap = { index: "openMahjong", discover: "openHolidays", profile: isLoggedIn ? "openSettings" : "openAuth" };
          assert.ok(nodes.some(n => n.attr?.bindtap === tap[page]), page);
        }
      }
    }
  }
});
