const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const caption = require("../packages/meme/utils/caption");
const discoverEntries = require("../utils/discover-entries");

function createMockCtx() {
  const ops = [];
  const noop = name => (...args) => ops.push([name, args]);
  return {
    ops,
    save: noop("save"),
    restore: noop("restore"),
    fillRect: noop("fillRect"),
    drawImage: noop("drawImage"),
    strokeText: noop("strokeText"),
    fillText: noop("fillText"),
    measureText: text => ({ width: Array.from(String(text || "")).length * 24 }),
  };
}

test("meme caption layout wraps text, expands white banners cleanly, and draws all four styles", () => {
  const lines = caption.wrapCaptionLines("今天晚上八点准时开桌三缺一谁都不许迟到啊", 260, 28, null, 2);
  assert.equal(lines.length, 2);
  assert.ok(lines[0].length > 0 && lines[1].length > 0);

  const banner = caption.computeCaptionLayout({
    imageWidth: 500,
    imageHeight: 500,
    style: "banner",
    position: "both",
    topText: "周五晚上",
    bottomText: "三缺一速来",
    fontSize: 38,
  });
  assert.ok(banner.topBannerHeight > 0);
  assert.ok(banner.bottomBannerHeight > 0);
  assert.equal(banner.imageRect.y, banner.topBannerHeight);
  assert.ok(banner.previewWidthRpx <= 540 && banner.previewHeightRpx <= 560);

  const stroke = caption.computeCaptionLayout({
    imageWidth: 800,
    imageHeight: 400,
    style: "stroke",
    position: "bottom",
    bottomText: "已经麻了",
    fontSize: 40,
  });
  assert.equal(stroke.topBannerHeight, 0);
  assert.equal(stroke.bottomBannerHeight, 0);
  assert.equal(stroke.canvasHeight, stroke.imageRect.height);

  for (const styleObj of caption.CAPTION_STYLES) {
    const layout = caption.computeCaptionLayout({
      imageWidth: 600,
      imageHeight: 600,
      style: styleObj.id,
      position: "both",
      topText: "顶部文案",
      bottomText: "底部文案",
      fontSize: 36,
    });
    const ctx = createMockCtx();
    caption.drawCaptionedMeme(ctx, { mock: true }, layout);
    assert.ok(ctx.ops.some(([name]) => name === "drawImage"), styleObj.id);
    assert.ok(ctx.ops.some(([name]) => name === "fillText"), styleObj.id);
    if (styleObj.id !== "banner") {
      assert.ok(ctx.ops.some(([name]) => name === "strokeText"), styleObj.id);
    }
  }
});

test("meme detail opens the registered caption subpage with encoded source parameters", () => {
  const appJson = require("../app.json");
  const memeSub = appJson.subPackages.find(p => p.root === "packages/meme");
  assert.ok(memeSub.pages.includes("caption/index"));

  let pageDef;
  const routes = [];
  const file = path.resolve(__dirname, "../packages/meme/detail/index.js");
  vm.runInNewContext(fs.readFileSync(file, "utf8"), {
    require(name) {
      if (name.endsWith("/page-entry")) return require("../utils/page-entry");
      if (name.endsWith("/template-host")) return require("./helpers/native-controller.cjs");
      if (name.includes("online-assets")) return { shareCover: () => "" };
      if (name.includes("auth")) return { getAccessToken: () => "" };
      if (name.includes("meme")) return { getMemeClient: () => ({}), runImageMedia: () => {}, normalizeImage: x => x };
      if (name.includes("ui-motion")) return { reduceMotionEnabled: () => false, motionClass: () => "", shouldCelebrate: () => false };
      if (name.includes("haptics")) return { tapLight: () => {} };
      return {};
    },
    Page: def => { pageDef = def; },
    wx: { navigateTo: ({ url }) => routes.push(url) },
    encodeURIComponent,
  });

  const page = {
    ...pageDef,
    data: {
      ...pageDef.data,
      busy: false,
      imageFailed: false,
      image: {
        id: "img-1",
        title: "橘猫",
        animated: true,
        url: "https://www.xwhub.cn/api/v1/meme-media/" + "a".repeat(64) + "/original",
      },
    },
  };
  page.openCaption();
  assert.equal(routes.length, 1);
  assert.match(routes[0], /^\/packages\/meme\/caption\/index\?url=/);
  assert.match(routes[0], /animated=1/);
});

test("discover tool search matches titles and colloquial aliases while honoring feature visibility", () => {
  const allVisible = {
    holidays: "visible",
    notebook: "visible",
    giftLedger: "visible",
    memes: "visible",
    meetups: "visible",
    party: "visible",
  };
  assert.deepEqual(discoverEntries.searchTools("随礼", allVisible).map(t => t.id), ["giftLedger"]);
  assert.deepEqual(discoverEntries.searchTools("人情往来", allVisible).map(t => t.id), ["giftLedger"]);
  assert.deepEqual(discoverEntries.searchTools("调休", allVisible).map(t => t.id), ["holidays"]);
  assert.deepEqual(discoverEntries.searchTools("配字", allVisible).map(t => t.id), ["memes"]);
  assert.deepEqual(discoverEntries.searchTools("骰子", allVisible).map(t => t.id), ["party"]);
  assert.deepEqual(discoverEntries.searchTools("随礼", { ...allVisible, giftLedger: "hidden" }), []);
});

test("home custom pinned tools persist cleanly, respect max-4 cap, and filter hidden features", t => {
  const storage = {};
  global.wx = {
    getStorageSync: key => storage[key],
    setStorageSync: (key, val) => { storage[key] = val; },
    removeStorageSync: key => { delete storage[key]; },
  };
  t.after(() => { delete global.wx; });

  assert.deepEqual(discoverEntries.getHomePinnedTools(), []);
  const saved = discoverEntries.saveHomePinnedTools(["giftLedger", "party", "notebook", "memes", "holidays", "giftLedger"]);
  assert.deepEqual(saved, ["giftLedger", "party", "notebook", "memes"]);
  assert.deepEqual(discoverEntries.getHomePinnedTools(), ["giftLedger", "party", "notebook", "memes"]);

  const resolved = discoverEntries.resolveHomePinnedCards(
    saved,
    { notebook: "visible", memes: "hidden", party: "visible" },
    { giftLedger: "visible", party: "hidden" },
  );
  assert.deepEqual(resolved.map(c => c.id), ["party", "notebook", "giftLedger"]);

  const reset = discoverEntries.resetHomePinnedTools();
  assert.deepEqual(reset, []);
  assert.deepEqual(discoverEntries.getHomePinnedTools(), []);
});

test("profile keeps meetups and gift ledger in all records and shows different guest shortcuts", () => {
  const routes = [];
  let token = "";
  const file = path.resolve(__dirname, "../pages/profile/panel.js");
  let def;
  vm.runInNewContext(fs.readFileSync(file, "utf8"), {
    require(name) {
      if (name === "./records") return require("../pages/profile/records");
      if (name.endsWith("/page-entry")) return require("../utils/page-entry");
      if (name.endsWith("/template-host")) return require("./helpers/native-controller.cjs");
      if (name.includes("tab-panel")) return {};
      if (name.includes("auth")) return {
        clearSession: () => {},
        getAccessToken: () => token,
        getCurrentUser: async () => null,
        getStoredUser: () => null,
      };
      if (name.endsWith("/profile-avatar")) return require("../utils/profile-avatar");
      if (name.includes("ui-motion")) return { getInteractionPreferences: () => ({ motion: "full" }), motionClass: () => "" };
      if (name.includes("request")) return { request: async () => ({}) };
      if (name.includes("feature-entries")) return {
        getFeatureEntriesSnapshot: () => null,
        watchFeatureEntries: (placement, cb) => {
          if (placement === "profile") cb({ gameHistory: "visible", memes: "visible", notebook: "visible" }, "live", "ready");
          else cb({ meetups: "visible", giftLedger: "visible" }, "live", "ready");
          return () => {};
        },
        canOpenFeatureEntry: status => status !== "hidden" && status !== "maintenance",
      };
      if (name.includes("discover-entries")) return discoverEntries;
      return {};
    },
    Component: ({ data, methods }) => { def = { data, ...methods }; },
    wx: { navigateTo: ({ url }) => routes.push(url), getStorageSync: () => null, setStorageSync: () => {} },
    encodeURIComponent,
  });

  const page = { ...def, data: { ...def.data }, setData(p) { Object.assign(this.data, p); } };
  page.retryEntries();
  assert.equal(page.data.hasRecordEntries, true);
  assert.deepEqual(page.data.recordEntries.map(item => item.id), ["memes", "meetups", "giftLedger", "notebook"]);
  assert.deepEqual(page.data.quickRecords.map(item => item.id), ["memes", "meetups", "notebook"]);

  page.openGiftLedger();
  page.openMeetups();
  assert.deepEqual(routes.map(decodeURIComponent), [
    "/pages/auth/index?mode=login&returnTo=/packages/gift-ledger/index",
    "/packages/meetups/list/index",
  ]);

  token = "acc-token";
  page.applyUser({ id: "u1", displayName: "测试" });
  assert.equal(page.data.recordEntries.length, 5);
  assert.deepEqual(page.data.quickRecords.map(item => item.id), ["gameHistory", "memes", "notebook"]);
  page.openGiftLedger();
  assert.equal(routes.at(-1), "/packages/gift-ledger/index");
});

test("modified WXML templates contain no raw emoji glyphs and new pages follow theme nav rules", () => {
  const emojiPattern = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
  for (const rel of [
    "packages/gift-ledger/index.wxml",
    "packages/gift-ledger/person.wxml",
    "packages/gift-ledger/editor.wxml",
    "packages/meme/detail/index.wxml",
    "packages/meme/caption/index.wxml",
    "pages/discover/panel.wxml",
    "pages/index/panel.wxml",
    "pages/profile/panel.wxml",
  ]) {
    const src = fs.readFileSync(path.resolve(__dirname, "..", rel), "utf8");
    // Strip known decorative symbols already used in FunBox (★☆✦✧♥) before checking emoji range
    const stripped = src.replace(/[★☆✦✧♥✓×›←→↑↓＋−·]/g, "");
    assert.doesNotMatch(stripped, emojiPattern, `${rel} should not contain raw emojis`);
  }
});
