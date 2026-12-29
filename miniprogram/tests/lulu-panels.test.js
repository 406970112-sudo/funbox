const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { execFileSync } = require("node:child_process");
const { LULU_THEMES } = require("../utils/lulu-themes");
const { getThemePreview } = require("../utils/theme");
const { shareSkin } = require("../components/share-rewards/theme");
const { assetUrl } = require("../utils/online-assets");
const root = path.join(__dirname, "..");
const read = file => fs.readFileSync(path.join(root, file), "utf8");

test("角色、分享条和底栏与当前主题一致，动画图集有首启地址，所有素材走线上清单", () => {
  const colors = read("templates/lulu-colors.wxss");
  for (const theme of LULU_THEMES) {
    const { themeClass } = getThemePreview(theme.id);
    const rules = colors.split("." + themeClass + " {")[1].split("}")[0];
    for (const value of [theme.paper, theme.base, theme.accent, theme.ink]) {
      assert.ok(rules.includes(value), theme.id + " " + value);
    }
    const skin = shareSkin(themeClass);
    assert.equal(skin.art, theme.backdrop);
    assert.equal(skin.landscape, true);
    assert.ok(assetUrl(skin.art));
  }
  assert.equal(shareSkin("").landscape, undefined);
  const key = "lulu/expressions.png";
  assert.match(assetUrl(key), /^https:\/\/xwhub\.cn\/miniprogram\/lulu\/expressions\.[a-f0-9]{40}\.png$/);
  const sheet = fs.readFileSync(path.join(root, "../frontend/assets", key));
  assert.deepEqual([sheet.readUInt32BE(16), sheet.readUInt32BE(20)], [1774, 887]);
});

const wcc = path.join(process.env.WCC_DIR ||
  "/Applications/wechatwebdevtools.app/Contents/Resources/app.asar.unpacked/node_modules/wcc-exec",
  process.platform === "win32" ? "wcc.exe" : "wcc");
test("三页面保留原生业务入口，角色响应动效设置，隐藏和切回普通主题时不残留", {
  skip: !fs.existsSync(wcc) && "需要微信开发者工具的 wcc",
}, () => {
  const pages = ["index", "discover", "profile"];
  const files = pages.map(p => "./pages/" + p + "/panel.wxml");
  files.push(...fs.readdirSync(path.join(root, "templates")).filter(f => f.endsWith(".wxml")).map(f => "./templates/" + f));
  const sandbox = { window: {}, console };
  vm.runInNewContext(execFileSync(wcc, files, { cwd: root, encoding: "utf8", maxBuffer: 4 * 1024 * 1024 }), sandbox);
  const clone = vm.runInContext("JSON.parse", sandbox);
  const flatten = n => n?.tag ? [n, ...(n.children || []).flatMap(flatten)] : [];
  const model = {
    entryState: "ready", activeCategory: "life", featureEntries: { mahjong: "visible", holidays: "visible" },
    toolGroups: { life: { items: [{ id: "holidays" }] } },
  };
  for (const [tab, page] of pages.entries()) {
    const filename = files[tab];
    const render = sandbox.$gwx(filename);
    const draw = data => flatten(render(clone(JSON.stringify({ ...model, ...data })), {}, {}));
    const { usingComponents } = JSON.parse(read("pages/" + page + "/panel.json"));
    assert.equal(usingComponents["fb-lulu-scene"], "/components/fb-lulu-scene/index");
    for (const theme of LULU_THEMES) {
      for (const festivalMotion of ["full", "light", "off"]) {
        const active = festivalMotion !== "light";
        const nodes = draw({ ...getThemePreview(theme.id), festivalMotion, active });
        const scenes = nodes.filter(n => n.tag === "wx-fb-lulu-scene");
        assert.equal(scenes.length, 1, page);
        const actor = scenes[0].attr;
        assert.equal(actor.theme.id, theme.id);
        assert.equal(actor.panel, ["home", "discover", "profile"][tab]);
        assert.equal(actor.active, active);
        assert.equal(actor.motion, festivalMotion);
        assert.equal(nodes.some(n => n.tag === "wx-fb-lulu-weather" && n.attr.compact), festivalMotion !== "off");
        assert.ok(nodes.some(n => n.attr?.bindtap === ["openMahjong", "openHolidays", "openAuth"][tab]), page);
        assert.ok(nodes.some(n => n.attr?.src === theme.backdrop && n.attr.mode === "aspectFill"));
        assert.ok(!nodes.some(n => /art-mahjong|holiday-art-img/.test(n.attr?.class)));
      }
    }
    const plain = draw(getThemePreview("default"));
    assert.ok(!plain.some(n => n.tag.startsWith("wx-fb-lulu-") || n.attr?.src?.startsWith("lulu/")));
  }
});
