const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");
const { PNG } = require("pngjs");
const source = require("../../frontend/scripts/mini-asset-source.cjs");
const { assetUrl } = require("../utils/online-assets");

const root = path.join(__dirname, "..");
const read = name => fs.readFileSync(path.join(root, name), "utf8");

test("WXSS 图案匹配首启地址，保留旧版已发布图案且新页面不再引用旧线框图标", () => {
  const referenced = new Set();
  for (const file of fs.readdirSync(root, { recursive: true })) {
    if (file.endsWith(".wxss")) {
      for (const [, url] of read(file).matchAll(/url\(\s*["']?([^"')\s]+)["']?\s*\)/g)) {
        if (!url.includes("/patterns/")) continue;
        const [, name] = url.match(/\/(patterns\/[a-z0-9-]+)\.[0-9a-f]{40}\.png$/) || [];
        assert.ok(name, file + ": " + url);
        const key = name + ".png";
        assert.equal(url, assetUrl(key), file + ": " + key);
        referenced.add(key);
      }
    } else if (file.endsWith(".wxml")) {
      for (const [key] of read(file).matchAll(/patterns\/[a-z0-9-]+\.png/g)) {
        assert.ok(assetUrl(key), file + ": " + key);
        referenced.add(key);
      }
    }
  }
  const published = fs.readdirSync(source("patterns")).filter(name => name.endsWith(".png"));
  // 旧版小程序仍会按摘要请求这些文件。只允许已由 fb-icon 接手的图案不再有调用方。
  const legacy = {
    ledger: ["calendar", "export-new-year", "export", "eye", "filter", "hide", "history", "note", "people", "search", "user"],
    lobby: ["bell", "cancel", "clock-muted", "copy-amber", "copy-blue", "copy-muted", "expand-amber",
      "expand-blue", "home", "ledger", "lock", "play-gold", "play-white", "plus-amber", "plus-blue",
      "send-amber", "send-blue", "send-gold", "send-white", "sliders", "swap", "users"],
  };
  for (const [group, names] of Object.entries(legacy)) {
    for (const name of names) {
      const key = "patterns/" + group + "-" + name + ".png";
      assert.ok(!referenced.has(key), key);
      referenced.add(key);
    }
  }
  assert.deepEqual(referenced, new Set(published.map(name => "patterns/" + name)));
});

test("migrated patterns decode with both visible pixels and transparency", () => {
  for (const name of fs.readdirSync(source("patterns")).filter(name => name.endsWith(".png"))) {
    const key = "patterns/" + name;
    const bytes = fs.readFileSync(source(key));
    const digest = createHash("sha1").update(bytes).digest("hex");
    assert.equal(assetUrl(key), "https://xwhub.cn/miniprogram/" + key.replace(".png", "." + digest + ".png"));
    const { data, width, height } = PNG.sync.read(bytes);
    let clear = 0;
    let visible = 0;
    for (let i = 3; i < data.length; i += 4) {
      if (data[i] === 0) clear++;
      if (data[i] > 16) visible++;
    }
    assert.ok(clear && visible > width * height * 0.005, key);
  }
});

test("gift ledger icon-only actions retain readable labels while offline", () => {
  const home = read("packages/gift-ledger/index.wxml");
  const toggle = home.match(/<button [^>]*bindtap="toggleHidden"[^>]*>[\s\S]*?<\/button>/)?.[0] || "";
  assert.ok(toggle.includes('aria-label="{{hidden ? \'显示金额\' : \'隐藏金额\'}}"'));
  assert.ok(toggle.includes('<fb-icon name="{{hidden ? \'hide\' : \'eye\'}}"'));
  const symbols = read("components/fb-icon/symbols.wxss");
  assert.match(symbols, /\.icon-eye::before/);
  assert.match(symbols, /\.icon-hide::after/);
  for (const page of ["index", "editor", "shared"]) {
    const markup = read("packages/gift-ledger/" + page + ".wxml");
    const actions = [...markup.matchAll(/<button [^>]*bindtap="(?:closeSheet|resetSearch)"[^>]*>([\s\S]*?)<\/button>/g)];
    assert.ok(actions.length, page);
    for (const [, body] of actions) assert.match(body, /<fb-asset [^>]*src="patterns\/ledger-close\.png"[^>]*>×<\/fb-asset>/);
  }
});
