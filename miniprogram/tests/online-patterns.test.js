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

test("WXSS artwork uses the first-launch URLs and every pattern has a consumer", () => {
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
  assert.match(home, /bindtap="toggleHidden"[^>]*>\s*<fb-asset [^>]+>\{\{hidden \? '显示' : '隐藏'\}\}<\/fb-asset>/);
  for (const page of ["index", "editor", "shared"]) {
    const markup = read("packages/gift-ledger/" + page + ".wxml");
    const actions = [...markup.matchAll(/<button [^>]*bindtap="(?:closeSheet|resetSearch)"[^>]*>([\s\S]*?)<\/button>/g)];
    assert.ok(actions.length, page);
    for (const [, body] of actions) assert.match(body, /<fb-asset [^>]*src="patterns\/ledger-close\.png"[^>]*>×<\/fb-asset>/);
  }
});
