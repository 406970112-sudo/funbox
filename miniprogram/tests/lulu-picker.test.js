const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { execFileSync } = require("node:child_process");
const { defaults } = require("../utils/template-contract");
const { LULU_CHOICES, getThemePreview } = require("../utils/theme");
const { themeCard } = require("../utils/theme-card");
const { assetUrl } = require("../utils/online-assets");

const cards = LULU_CHOICES.map(themeCard);

test("五款封面保持双人 3:2、单人 4:3，方形图标和背景均有首启地址", () => {
  const urls = new Set();
  for (const { src, icon, luluTheme } of cards) {
    for (const key of [src, icon, luluTheme.backdrop]) {
      const url = assetUrl(key);
      assert.match(url, /^https:\/\/xwhub\.cn\/miniprogram\/lulu\/[a-z-]+\.[a-f0-9]{40}\.(png|jpg)$/);
      urls.add(url);
      if (key === luluTheme.backdrop) continue;
      const png = fs.readFileSync(path.join(__dirname, "../../frontend/assets", key));
      const ratio = png.readUInt32BE(16) / png.readUInt32BE(20);
      const expected = key === icon ? 1 : luluTheme.solo ? 4 / 3 : 3 / 2;
      assert.ok(Math.abs(expected - ratio) < .005, key);
    }
  }
  assert.equal(urls.size, 15);
});

const compiler = path.join(process.env.WCC_DIR ||
  "/Applications/wechatwebdevtools.app/Contents/Resources/app.asar.unpacked/node_modules/wcc-exec",
  process.platform === "win32" ? "wcc.exe" : "wcc");

test("选择器只加载本系列素材，全屏预览保留角色触摸并只挂载当前面板", {
  skip: !fs.existsSync(compiler) && "需要微信开发者工具的 wcc",
}, () => {
  const files = [
    "./pages/theme-settings/index.wxml", "./pages/theme-settings/preview.wxml",
    "./templates/theme-art.wxml", "./templates/template-state.wxml", "./custom-tab-bar/index.wxml",
  ];
  const runtime = { window: {}, console };
  vm.runInNewContext(execFileSync(compiler, files, { cwd: path.join(__dirname, ".."), encoding: "utf8" }), runtime);
  const render = runtime.$gwx(files[0]);
  // WCC checks Object identity when copying component properties across the bridge.
  const clone = vm.runInContext("JSON.parse", runtime);
  function flatten(node) {
    return node?.tag ? [node, ...(node.children || []).flatMap(flatten)] : [];
  }
  const layout = defaults["account.theme"].blocks;
  const tpl = { layout, sections: { preview: layout.find(entry => entry.type === "preview") } };
  function nodes(data) {
    return flatten(render(clone(JSON.stringify({ ...data, tplReady: true, tpl })), {}, {}));
  }
  for (const preview of cards) {
    const sample = getThemePreview(preview.id);
    for (const motion of ["full", "light", "off"]) {
      const gallery = nodes({ preview, cards, sample, motion, activeSeries: "lulu" });
      const images = gallery.filter(n => n.tag === "wx-fb-asset").map(n => n.attr);
      assert.ok(images.every(image => image.src.startsWith("lulu/")));
      assert.equal(images.filter(image => image.src === preview.src && image.mode === "aspectFit").length, 1);
      const hero = gallery.find(n => n.tag === "wx-fb-lulu-scene").attr;
      assert.equal(hero.panel, "picker");
      assert.equal(hero.theme.id, preview.id);
      assert.equal(hero.motion, motion);
      const thumbnail = gallery.find(n => n.tag === "wx-home-panel").attr;
      assert.equal(thumbnail.luluTheme.id, preview.id);
      assert.equal(thumbnail.festivalMotion, "off", "缩略图不挂载原生 canvas，防止滑出边界覆盖操作栏");
      assert.equal(gallery.some(n => n.tag === "wx-fb-lulu-weather" && n.attr.compact), motion !== "off");
      for (const [selected, tab] of ["home", "discover", "profile"].entries()) {
        const full = nodes({ ...sample, isLulu: true, fullPreview: true, selected, motion });
        const panels = full.filter(n => n.tag.endsWith("-panel"));
        assert.equal(panels.length, 1);
        const [panel] = panels;
        assert.equal(panel.tag, "wx-" + tab + "-panel");
        assert.ok(panel.attr.active && panel.attr.themePreview);
        assert.equal(panel.attr.luluTheme.id, preview.id);
        assert.equal(panel.attr.festivalMotion, motion);
        assert.equal(full.some(n => n.tag === "wx-fb-lulu-weather"), motion !== "off");
        const bar = full.find(n => n.attr?.class?.includes("tabbar-shell"));
        assert.ok(bar.attr.class.includes("theme-" + preview.id) && bar.attr.class.includes("lulu-skin"));
        assert.ok(full.every(n => n.attr?.["capture-catch:tap"] !== "ignoreTap"));
      }
    }
  }
  const classic = nodes({ ...getThemePreview("default"), fullPreview: true, selected: 0 });
  assert.ok(classic.some(n => n.attr?.["capture-catch:tap"] === "ignoreTap"));
});
