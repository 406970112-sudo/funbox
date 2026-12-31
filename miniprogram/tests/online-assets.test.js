const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const miniAssetSource = require("../../frontend/scripts/mini-asset-source.cjs");
const seed = require("../config/asset-seed");
const key = "illustrations/meetup-entry.png";
const base = "https://xwhub.cn/miniprogram/";
const next = "b".repeat(40);

function openClient() {
  delete require.cache[require.resolve("../utils/online-assets")];
  return require("../utils/online-assets");
}

function setup(t) {
  const files = new Set();
  const downloads = [];
  const storage = {};
  const fileSystem = {
    accessSync(file) { if (!files.has(file)) throw new Error("missing"); },
    getFileInfo({ filePath, digestAlgorithm, success }) {
      assert.equal(digestAlgorithm, "sha1");
      success({ digest: filePath.split(".").at(-2) });
    },
    copyFileSync(source, dest) { files.add(dest); },
    unlink({ filePath }) { files.delete(filePath); },
  };
  global.wx = {
    env: { USER_DATA_PATH: "wxfile://usr" },
    getStorageSync: name => storage[name],
    setStorageSync: (name, value) => { storage[name] = { ...value }; },
    getFileSystemManager: () => fileSystem,
    downloadFile({ url, success }) {
      downloads.push(url);
      success({ statusCode: 200, tempFilePath: "tmp/" + url.split("/").pop() });
    },
    request({ success }) { success({ statusCode: 200, data: { files: { [key]: next } } }); },
  };
  t.after(() => { delete global.wx; delete global.Component; });
  return { assets: openClient(), files, downloads, fileSystem };
}

test("图片均从网站构建，原生导航只登记页面，自定义导航按首启清单加载", t => {
  const { assets } = setup(t);
  for (const name of Object.keys(seed)) {
    assert.equal(miniAssetSource(name), path.resolve(__dirname, "../../frontend/assets", name));
    assert.ok(fs.existsSync(miniAssetSource(name)), name);
    assert.equal(assets.assetUrl(name), base + name.replace(".", "." + seed[name] + "."));
  }
  const { tabBar } = require("../app.json");
  const { TAB_LIST } = require("../utils/tab-navigation");
  assert.ok(tabBar.custom);
  assert.deepEqual(tabBar.list, TAB_LIST.map(({ pagePath, text }) => ({ pagePath: pagePath.slice(1), text })));
  const markup = fs.readFileSync(path.resolve(__dirname, "../custom-tab-bar/index.wxml"), "utf8");
  for (const field of ["iconPath", "selectedIconPath"]) {
    assert.ok(markup.includes('src="{{item.' + field + '}}"'));
    for (const tab of TAB_LIST) assert.ok(seed[tab[field]]);
  }
  assert.equal((markup.match(/<fb-asset\b/g) || []).length, 2);
  assert.match(markup, /bindtap="switchTab"/);
  assert.match(markup, /{{item.text}}/);
  assert.equal(assets.assetUrl("avatars/../../private.jpg"), "");
  assert.equal(assets.assetUrl("https://other.invalid/image"), "");
});

test("identical requests share one download and persisted files work after restart", async t => {
  const { assets, downloads, files } = setup(t);
  const [first, second] = await Promise.all([assets.loadAsset(key), assets.loadAsset(key)]);
  assert.match(first, /^wxfile:\/\/usr\//);
  assert.equal(first, second);
  const restarted = openClient();
  assert.equal(await restarted.loadAsset(key), first);
  assert.equal(downloads.length, 1);
  files.clear();
  assert.equal(await restarted.loadAsset(key), first);
  assert.equal(downloads.length, 2);
});

test("权益高清 PNG 可下载 100 秒，预览 JPG 和普通 PNG 仍为 10 秒", async t => {
  const { assets } = setup(t);
  const seen = [];
  const download = wx.downloadFile;
  wx.downloadFile = options => { seen.push(options.timeout); download(options); };
  for (const name of ["atelier/decks-midnight.png", "atelier/preview-aqua.jpg", key]) {
    assert.ok(await assets.loadAsset(name));
  }
  assert.deepEqual(seen, [100000, 10000, 10000]);
});

test("权益高清图排队时仍给普通素材留一个槽位，总并发不超过四个", async t => {
  const { assets } = setup(t);
  const pending = [];
  const download = wx.downloadFile;
  wx.downloadFile = options => pending.push(options);
  const large = Object.keys(seed).filter(name => /^atelier\/.+\.png$/.test(name)).slice(0, 5);
  const tasks = large.map(assets.loadAsset);
  assert.equal(assets.loadAsset(large[3]), tasks[3]);
  assert.equal(pending.length, 3);
  const preview = "atelier/preview-aqua.jpg";
  tasks.push(assets.loadAsset(key), assets.loadAsset(preview));
  assert.equal(pending.length, 4);
  assert.equal(pending[3].url, assets.assetUrl(key));
  download(pending.pop());
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(pending.length, 4);
  assert.equal(pending[3].url, assets.assetUrl(preview));
  pending.shift().fail({ errMsg: "timeout" });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(pending.length, 4);
  assert.equal(pending[3].url, assets.assetUrl(large[3]));
  wx.downloadFile = download;
  pending.forEach(download);
  const results = await Promise.all(tasks);
  assert.equal(results[0], "");
  assert.ok(results.slice(1).every(Boolean));
  assert.ok(await assets.loadAsset(large[0]));
});

test("刷新清单时预加载首页和工具封面，跳过旧版记分封面", async t => {
  const { assets, downloads } = setup(t);
  await assets.refreshAssets();
  for (const name of ["home", "tools"]) {
    assert.ok(downloads.some(url => url.includes("/share/share-" + name + ".")));
  }
  assert.ok(!downloads.some(url => url.includes("/share/share-score.")));
});

test("failed updates preserve old files, then a verified update replaces only the changed image", async t => {
  const { assets, downloads, files, fileSystem } = setup(t);
  const original = await assets.loadAsset(key);
  const cat = await assets.loadAsset("avatars/cat.jpg");
  assert.match(assets.shareCover("home"), /^https:\/\/xwhub.cn\/miniprogram\/share\//);
  await assets.refreshAssets();
  const verify = fileSystem.getFileInfo;
  fileSystem.getFileInfo = ({ success }) => success({ digest: "incorrect" });
  assert.equal(await assets.loadAsset(key), original);
  assert.ok(files.has(original));
  fileSystem.getFileInfo = verify;
  const current = await assets.loadAsset(key);
  assert.ok(current.includes(next));
  assert.ok(!files.has(original));
  assert.equal(await assets.loadAsset("avatars/cat.jpg"), cat);
  assert.equal(downloads.filter(url => url.includes("/cat.")).length, 1);
  assert.equal(openClient().assetUrl(key), assets.assetUrl(key));
  assert.match(assets.shareCover("home"), /^wxfile:/);
});

test("a missing or malformed manifest never redirects downloads, even when offline", async t => {
  const { assets } = setup(t);
  const url = assets.assetUrl(key);
  const path = await assets.loadAsset(key);
  wx.request = ({ success }) => success({ statusCode: 200, data: { files: { [key]: "../bad" } } });
  await assets.refreshAssets();
  wx.request = ({ fail }) => fail();
  wx.downloadFile = ({ fail }) => fail();
  await assets.refreshAssets();
  assert.equal(assets.assetUrl(key), url);
  assert.equal(await assets.loadAsset(key), path);
  assert.equal(await assets.loadAsset("avatars/cat.jpg"), "");
});

test("late downloads cannot overwrite a newer version or a detached component", async t => {
  const { assets } = setup(t);
  let component, finish;
  global.Component = definition => { component = definition; };
  require("../components/fb-asset/index");
  const page = {
    ...component.methods, data: { src: key, path: "" },
    setData(delta) { Object.assign(this.data, delta); },
  };
  const download = wx.downloadFile;
  wx.downloadFile = options => { finish = () => download(options); };
  component.lifetimes.attached.call(page);
  wx.downloadFile = download;
  await assets.refreshAssets();
  await new Promise(resolve => setImmediate(resolve));
  assert.ok(page.data.path.includes(next));
  component.lifetimes.detached.call(page);
  page.setData = () => assert.fail("detached component updated");
  finish();
  await new Promise(resolve => setImmediate(resolve));
  assert.ok(assets.cachedAsset(key).includes(next));
});

test("关于功能盒直接显示独立高清图标，首启断网时保留占位，联网后可离线复用", async t => {
  const { assets, downloads } = setup(t);
  const template = fs.readFileSync(path.join(__dirname, "../pages/profile/panel.wxml"), "utf8");
  const logo = template.match(/<fb-asset\b[^>]*class="about-logo"[^>]*>([\s\S]*?)<\/fb-asset>/)?.[0];
  assert.ok(logo, "弹窗应直接展示品牌图，避免放大分享图角标");
  const key = logo.match(/src="([^"]+)"/)?.[1];
  assert.equal(key, "brand/funbox-logo.png");
  assert.match(logo, /fallback=""/);
  assert.match(logo, />盒</);
  const { width, height } = require("pngjs").PNG.sync.read(fs.readFileSync(miniAssetSource(key)));
  assert.equal(width, height);
  assert.ok(width >= 240, "120rpx 的图标须覆盖高像素密度屏幕");

  let component;
  global.Component = definition => { component = definition; };
  delete require.cache[require.resolve("../components/fb-asset/index")];
  require("../components/fb-asset/index");
  const icon = {
    ...component.methods, data: { src: key, path: "", fallback: "" },
    setData(patch) { Object.assign(this.data, patch); },
  };
  const download = wx.downloadFile;
  wx.downloadFile = options => options.fail({ errMsg: "offline" });
  component.lifetimes.attached.call(icon);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(icon.data.path, assets.assetUrl(key));
  icon.onError();
  assert.equal(icon.data.path, "");
  wx.downloadFile = download;
  await assets.refreshAssets(true);
  await new Promise(resolve => setImmediate(resolve));
  assert.match(icon.data.path, /^wxfile:\/\/usr\//);
  component.lifetimes.detached.call(icon);
  assert.equal(await openClient().loadAsset(key), icon.data.path);
  assert.equal(downloads.filter(url => url === assets.assetUrl(key)).length, 1);
});

test("首页分享图冷启动、断网占位、恢复联网和快速切换主题", async t => {
  const { assets } = setup(t);
  let component, finish;
  global.Component = definition => { component = definition; };
  delete require.cache[require.resolve("../components/fb-asset/index")];
  require("../components/fb-asset/index");
  const winter = "share-rewards/winter.png";
  const dark = "share-rewards/role-tanjiro.png";
  const page = {
    ...component.methods, data: { src: winter, path: "", fallback: "" },
    setData(patch) { Object.assign(this.data, patch); },
  };
  const settle = () => new Promise(resolve => setImmediate(resolve));
  const download = wx.downloadFile;
  wx.downloadFile = options => options.fail({ errMsg: "offline" });
  component.lifetimes.attached.call(page);
  await settle();
  assert.equal(page.data.path, assets.assetUrl(winter));
  page.onError();
  assert.equal(page.data.path, "");
  wx.downloadFile = options => {
    if (options.url.includes("/winter.")) finish = () => download(options);
    else download(options);
  };
  await assets.refreshAssets(true);
  page.data.src = dark;
  component.properties.src.observer.call(page);
  await settle();
  assert.ok(page.data.path.includes(seed[dark]));
  finish();
  await settle();
  assert.equal(page.data.path, assets.cachedAsset(dark));
  page.data.src = winter;
  component.properties.src.observer.call(page);
  assert.ok(page.data.path.includes(seed[winter]));
  component.lifetimes.detached.call(page);
});

test("切换海绵宝宝系列时不沿用旧横幅，首启清单覆盖三页、图库、图标和分享图", async t => {
  const { assets, downloads } = setup(t);
  const { SEA_THEMES } = require("../utils/role-themes");
  const { shareSkin } = require("../components/share-rewards/theme");
  const keys = SEA_THEMES.flatMap(role => [
    role.src, role.icon, shareSkin("theme-" + role.id).art,
    ...["home", "discover", "profile", "preview"].map(page => "sea/" + role.key + "-" + page + ".jpg"),
  ]);
  assert.deepEqual(keys.sort(), Object.keys(seed).filter(name => name.startsWith("sea/")).sort());
  const download = wx.downloadFile;
  wx.downloadFile = options => options.fail({ errMsg: "offline" });
  const first = "sea/sponge-home.jpg";
  assert.equal(await assets.loadAsset(first), "");
  wx.downloadFile = download;
  const paths = await Promise.all(keys.map(name => assets.loadAsset(name)));
  assert.equal(new Set(paths).size, keys.length);
  assert.ok(paths.every((file, i) => file.includes(seed[keys[i]])));
  assert.equal(downloads.length, keys.length);
  wx.downloadFile = () => assert.fail("重启后应复用已校验的图片");
  const restarted = openClient();
  assert.deepEqual(await Promise.all(keys.map(name => restarted.loadAsset(name))), paths);
});

test("发现更多的台历和游戏图标可离线冷启占位，联网后加载并在换位和重启时复用缓存", async t => {
  const { assets, downloads } = setup(t);
  const pages = require("../utils/template-catalog");
  const all = require("../utils/home-layout").CARDS.filter(item =>
    item.id === "holidays" || pages.some(p => p.key.startsWith("game.") && p.feature === item.featureId));
  // 纯 WXML/WXSS 图标冷启动时直接渲染，不进入 fb-asset 下载与换位缓存流程。
  const markup = fs.readFileSync(require.resolve("../templates/home-layout.wxml"), "utf8");
  assert.equal(all.find(item => item.id === "junqi").icon, "");
  assert.match(markup, /card.id === 'junqi'.*is="junqi-mark"/);
  const entries = all.filter(item => item.id !== "junqi");
  assert.equal(entries.find(item => item.id === "joker").icon, "three-card/joker-entry.png");
  assert.ok(entries.some(item => item.id === "panda"));
  assert.equal(entries.find(item => item.id === "holidays").icon, "illustrations/holiday-calendar.png");
  const settle = () => new Promise(resolve => setImmediate(resolve));
  let component;
  global.Component = definition => { component = definition; };
  delete require.cache[require.resolve("../components/fb-asset/index")];
  require("../components/fb-asset/index");
  const download = wx.downloadFile;
  wx.downloadFile = options => options.fail({ errMsg: "offline" });
  const tiles = entries.map(({ icon }) => {
    assert.ok(seed[icon], icon);
    const tile = {
      ...component.methods, data: { ...component.data, src: icon, fallback: "" },
      setData(patch) { Object.assign(this.data, patch); },
    };
    component.lifetimes.attached.call(tile);
    return tile;
  });
  await settle();
  for (const tile of tiles) {
    assert.equal(tile.data.path, assets.assetUrl(tile.data.src));
    tile.onError();
    assert.equal(tile.data.path, "");
    assert.equal(tile.data.ready, false);
  }
  wx.downloadFile = download;
  await assets.refreshAssets(true);
  await settle();
  const restarted = openClient();
  for (const [index, tile] of tiles.entries()) {
    assert.ok(tile.data.path.includes(seed[tile.data.src]));
    const previous = tile.data.path;
    const next = entries[(index + 1) % tiles.length].icon;
    tile.data.src = next;
    component.properties.src.observer.call(tile);
    assert.ok(tile.data.path.includes(seed[next]));
    tile.onLoad({ currentTarget: { dataset: { path: previous } } });
    assert.equal(tile.data.ready, false);
    tile.onLoad({ currentTarget: { dataset: { path: tile.data.path } } });
    assert.equal(tile.data.ready, true);
    assert.equal(await restarted.loadAsset(next), tile.data.path);
    assert.equal(downloads.filter(url => url === assets.assetUrl(next)).length, 1);
    component.lifetimes.detached.call(tile);
  }
});

test("an installation with only the existing www domain can refresh and download", async t => {
  const { assets, downloads } = setup(t);
  for (const method of ["request", "downloadFile"]) {
    const original = wx[method];
    wx[method] = options => options.url.startsWith(base)
      ? options.fail({ errMsg: method + ":fail url not in domain list" })
      : original(options);
  }
  await assets.refreshAssets();
  assert.ok((await assets.loadAsset(key)).includes(next));
  assert.ok(downloads.every(url => url.startsWith("https://www.xwhub.cn/miniprogram/")));
});

test("首次进桌从种子清单加载全部图集，重复筹码共用缓存，页面隐藏后忽略迟到的更新", async t => {
  const { assets, downloads } = setup(t);
  const file = require.resolve("../packages/three-card/table/art");
  delete require.cache[file];
  const { watchTableArt } = require(file);
  const page = {
    data: {},
    setData(patch) {
      for (const [field, value] of Object.entries(patch)) {
        if (field === "art") this.data.art = value;
        else this.data.art[field.slice(4)] = value;
      }
    },
  };
  const stop = watchTableArt(page, { chips: "chips" });
  assert.equal(page.data.art.card, "");
  await new Promise(resolve => setImmediate(resolve));
  const names = {
    card: "card", chip: "chip", chips: "chips", felt: "blue-table", pot: "pot", share: "share", dealer: "dealer-crown",
    alarm: "turn-alarm", hammer: "turn-hammer", digits: "turn-digits", tools: "voice-tools",
    icons: "voice-icons", champion: "champion", look: "look-eye", chat: "chat",
    chatShock: "shocked-cat", chatFaces: "chat-faces", chatBluff: "chat-bluff",
  };
  for (const [slot, name] of Object.entries(names)) {
    const key = "three-card/" + name + ".png";
    assert.equal(page.data.art[slot], assets.cachedAsset(key));
    assert.ok(page.data.art[slot].endsWith("." + seed[key] + ".png"));
    assert.equal(downloads.filter(url => url === assets.assetUrl(key)).length, 1);
  }
  stop();
  const first = page.data.art;
  const hide = watchTableArt(page, { chips: "chips" });
  assert.deepEqual(page.data.art, first);
  assert.equal(downloads.length, Object.keys(names).length);
  const key = "three-card/chip.png";
  const download = wx.downloadFile;
  let finish;
  wx.downloadFile = opts => {
    if (opts.url === assets.assetUrl(key)) finish = () => download(opts);
    else download(opts);
  };
  wx.request = ({ success }) => success({ statusCode: 200, data: { files: { [key]: next } } });
  await assets.refreshAssets(true);
  assert.equal(page.data.art.chip, first.chip);
  hide();
  page.setData = () => assert.fail("页面隐藏后不再更新图片");
  finish();
  await new Promise(resolve => setImmediate(resolve));
  assert.ok(assets.cachedAsset(key).includes(next));
  assert.equal(page.data.art.chip, first.chip);
});

test("封顶开牌橘猫首启可加载透明 PNG，下载成功后离线复用", async t => {
  const { assets, downloads } = setup(t);
  const key = "three-card/stop-cat.png";
  const { width, height, data } = require("pngjs").PNG.sync.read(fs.readFileSync(miniAssetSource(key)));
  assert.equal(width, height);
  assert.equal(data[3], 0, "透明背景应露出原牌桌");
  assert.ok(data[(Math.floor(height / 2) * width + Math.floor(width / 2)) * 4 + 3] > 200, "橘猫在桌心可见");
  const local = await assets.loadAsset(key);
  assert.match(local, /^wxfile:\/\/usr\//);
  assert.deepEqual(downloads, [base + "three-card/stop-cat." + seed[key] + ".png"]);
  wx.downloadFile = options => options.fail({ errMsg: "offline" });
  assert.equal(await openClient().loadAsset(key), local);
});

test("老用户更新清单后直接进桌，首局配乐和播报使用新版，下载失败才复用旧缓存", async t => {
  const { assets } = setup(t);
  const music = "three-card/lucky-streak.mp3", speech = "three-card/say-call.mp3";
  const oldMusic = await assets.loadAsset(music);
  await assets.loadAsset(speech);
  wx.request = ({ success }) => success({ statusCode: 200, data: { files: { [music]: next, [speech]: next } } });
  await assets.refreshAssets(true);
  const played = [];
  wx.createInnerAudioContext = () => ({
    onError() {}, destroy() {}, play() { played.push(this.src); },
  });
  const file = require.resolve("../packages/three-card/table/audio");
  delete require.cache[file];
  const { TableAudio } = require(file);
  const audio = new TableAudio();
  t.after(() => { delete require.cache[file]; });
  audio.startMusic("room:1");
  audio.play("speech", "say-call");
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(played.length, 2);
  assert.ok(played.every(src => src.includes(next)));
  assert.notEqual(assets.cachedAsset(music), oldMusic);

  wx.request = ({ success }) => success({ statusCode: 200, data: { files: { [music]: seed[music] } } });
  await assets.refreshAssets(true);
  wx.downloadFile = ({ fail }) => fail();
  audio.startMusic("room:2");
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(played[2], assets.cachedAsset(music));
  audio.stop();
});

function buildMedia(t) {
  const { execFileSync } = require("node:child_process");
  const dir = fs.mkdtempSync(path.join(require("node:os").tmpdir(), "mini-media-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  execFileSync(process.execPath, [path.resolve(__dirname, "../../frontend/scripts/build-mini-assets.mjs"), dir]);
  return path.join(dir, "miniprogram");
}

test("节假日倒计时为每个节日提供独立的透明粘土图标，首启即可定位到带版本的地址", () => {
  const { PNG } = require("pngjs");
  const { years } = require("../../backend/internal/httpapi/holiday_calendar.json");
  const ids = new Set(years.flatMap(year => year.holidays.map(item => item.id)));
  const assets = openClient();
  const digests = new Set();
  for (const id of ids) {
    const key = `holiday-clay/${id}.png`;
    assert.ok(seed[key], key);
    assert.equal(assets.assetUrl(key), base + `holiday-clay/${id}.${seed[key]}.png`);
    digests.add(seed[key]);
    const { width, height, data } = PNG.sync.read(fs.readFileSync(miniAssetSource(key)));
    assert.ok(width === height && width >= 138, key);
    let opaque = 0;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const alpha = data[(y * width + x) * 4 + 3];
        if (!x || !y || x === width - 1 || y === height - 1) assert.equal(alpha, 0, key);
        if (alpha === 255) opaque++;
      }
    }
    assert.ok(opaque > width * height * 0.2, key);
  }
  assert.equal(digests.size, ids.size);
});

test("比三公首启清单包含配乐、12 个音效及各 63 条普通话男女声，素材仅在网站目录", () => {
  const hands = ["nine", "mixed", "small", "big", "boom"];
  const effects = ["tap", "ready", "deal", "bet", "flip", "collect", "win", ...hands];
  const sequence = (prefix, first, last) =>
    Array.from({ length: last - first + 1 }, (_, i) => prefix + (first + i));
  const speech = [
    "bank", "bet", "deal", "show", "hurry", "next", "finish", ...hands,
    ...sequence("p", 0, 8), ...sequence("a", 0, 9), ...sequence("b", 0, 9),
    "q1", ...sequence("q", 8, 25), "q32", "q33", "q34",
  ];
  const expected = [
    "lounge", ...effects.map(name => "s-" + name),
    ...["f-", "m-"].flatMap(prefix => speech.map(name => prefix + name)),
  ].map(name => "sangong/" + name + ".mp3");
  assert.deepEqual(Object.keys(seed).filter(key => key.startsWith("sangong/")).sort(), expected.sort());
  for (const key of expected) {
    assert.equal(miniAssetSource(key), path.resolve(__dirname, "../../frontend/assets", key));
  }
});

test("网页构建产物与首启清单一致，包含添加引导、游戏图、配乐和共用预设头像", t => {
  const { createHash } = require("node:crypto");
  const root = buildMedia(t);
  const { files } = JSON.parse(fs.readFileSync(path.join(root, "manifest.json"), "utf8"));
  assert.deepEqual(files, seed, "构建清单与所有首启版本必须一致");
  for (const [key, digest] of Object.entries(files)) {
    const data = fs.readFileSync(path.join(root, key.replace(".", "." + digest + ".")));
    assert.equal(createHash("sha1").update(data).digest("hex"), digest, key);
    assert.deepEqual(data, fs.readFileSync(miniAssetSource(key)), key);
  }
});

test("发布验收逐个下载游戏资源和共享依赖，拒绝过期清单、网站首页和被截断的音频", async t => {
  const { createServer } = require("node:http");
  const { once } = require("node:events");
  openClient(); // 发布脚本用首启摘要，不能沿用上个测试模拟的动态版本。
  const { verifyMedia } = require("../../scripts/verify-mini-media.cjs");
  const root = buildMedia(t);
  const types = { ".png": "image/png", ".jpg": "image/jpeg", ".mp3": "audio/mpeg" };
  const groups = ["brand", "gomoku", "xiangqi", "zombie", "points", "avatars", "share-rewards", "three-card", "sangong", "sichuan", "holiday-clay"];
  const names = new Set(fs.readdirSync(root, { recursive: true })
    .filter(name => types[path.extname(name)])
    .map(name => name.split(path.sep).join("/")));
  const requests = new Set();
  let fault = "";
  const server = createServer((req, res) => {
    if (req.url.startsWith("/miniprogram/manifest.json?t=")) {
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.end(fault === "manifest" ? '{"files":{}}' : fs.readFileSync(path.join(root, "manifest.json")));
      return;
    }
    const name = req.url.replace(/^\/miniprogram\//, "");
    if (!names.has(name) || (fault === "html" && name.startsWith("zombie/entry."))) {
      res.writeHead(200, { "Content-Type": "text/html" });
      res.end("<html></html>");
      return;
    }
    requests.add(name);
    const data = fs.readFileSync(path.join(root, name));
    res.setHeader("Content-Type", types[path.extname(name)]);
    res.end(fault === "audio" && name.startsWith("zombie/bgm.") ? data.subarray(0, 20) : data);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => { server.close(); server.closeAllConnections(); });
  const verify = (group = "zombie") => verifyMedia(group, "http://127.0.0.1:" + server.address().port + "/miniprogram");
  for (const group of groups) {
    requests.clear();
    const wanted = [...names].filter(name => name.startsWith(group + "/") ||
      (group === "sichuan" && /^(points\/coin|three-card\/(clock|chat-pop))\./.test(name)) ||
      (group === "sangong" && name.startsWith("three-card/chat-pop.")) ||
      (["gomoku", "xiangqi"].includes(group) && /^avatars\/(?!boy-|girl-)/.test(name)) ||
      (group === "xiangqi" && /^gomoku\/(maple\.|.+\.mp3$)/.test(name)));
    assert.equal((await verify(group)).count, wanted.length);
    assert.deepEqual(requests, new Set(wanted));
  }
  requests.clear();
  assert.equal((await verify("all")).count, names.size);
  assert.deepEqual(requests, names);
  fault = "manifest";
  await assert.rejects(verify, /outdated entry/);
  fault = "html";
  await assert.rejects(verify, /text\/html/);
  fault = "audio";
  await assert.rejects(verify, /content mismatch: zombie\/bgm.mp3/);
});

function boardPlayer(t, game = "xiangqi") {
  const setupData = setup(t);
  const players = [];
  const calls = [];
  wx.createInnerAudioContext = () => {
    const context = {
      onCanplay(handler) { this.ready = handler; },
      onError(handler) { this.error = handler; },
      seek(seconds) { calls.push(["seek", this.src, seconds]); },
      play() { calls.push(["play", this.src]); },
      stop() { calls.push(["stop", this.src]); },
      destroy() { this.destroyed = true; },
    };
    players.push(context);
    return context;
  };
  const modulePath = require.resolve("../utils/board-audio");
  delete require.cache[modulePath];
  const audio = require(modulePath).createBoardAudio(game);
  t.after(() => { audio.destroy(); delete require.cache[modulePath]; });
  return { ...setupData, audio, players, calls };
}

test("两棋种按需预取，选子与走子各自等到可播放，同音重复先回到开头", async t => {
  const { assets, downloads, audio, players, calls } = boardPlayer(t, "gomoku");
  assert.equal(downloads.length, 0);
  await audio.preload();
  assert.ok(downloads.includes(assets.assetUrl("gomoku/pick.mp3")));
  assert.ok(downloads.includes(assets.assetUrl("gomoku/move.mp3")));
  assert.ok(downloads.every(url => url.startsWith(base + "gomoku/")));
  const pick = assets.cachedAsset("gomoku/pick.mp3");
  const move = assets.cachedAsset("gomoku/move.mp3");
  assert.match(move, /^wxfile:\/\/usr\//);
  audio.play("pick");
  audio.play("move");
  assert.deepEqual(calls, []);
  assert.equal(players.length, 2);
  players[0].ready();
  players[1].ready();
  audio.play("pick");
  players[0].ready(); // seek may signal canplay again.
  assert.equal(players.length, 2);
  assert.deepEqual(calls, [["play", pick], ["play", move], ["seek", pick, 0], ["play", pick]]);
  audio.stop();
  assert.deepEqual(new Set(calls.filter(([op]) => op === "stop").map(([, file]) => file)), new Set([pick, move]));
  audio.destroy();
  assert.ok(players.every(ctx => ctx.destroyed));
});

test("后台、静音与离桌都不补播迟到的棋声，恢复后可重用已校验的下载", async t => {
  const { audio, players, calls, assets } = boardPlayer(t);
  const download = wx.downloadFile;
  let finish;
  wx.downloadFile = options => { finish = () => download(options); };
  const pending = audio.play("capture");
  audio.stop();
  finish();
  await pending;
  assert.equal(players.length, 0);
  audio.play("capture");
  assert.equal(players[0].src, assets.cachedAsset("xiangqi/capture.mp3"));
  audio.stop();
  players[0].ready();
  assert.ok(calls.every(([op]) => op !== "play"));
  const last = audio.play("check");
  audio.destroy();
  finish();
  await last;
  await audio.play("check");
  assert.ok(players.every(ctx => ctx.destroyed));
  assert.ok(calls.every(([op]) => op !== "play"));
});

test("棋声校验失败静默跳过，解码失败回收播放器，重试后旧回调不影响新实例", async t => {
  const { audio, players, calls, fileSystem, assets } = boardPlayer(t);
  const getFileInfo = fileSystem.getFileInfo;
  fileSystem.getFileInfo = ({ success }) => success({ digest: "incorrect" });
  await audio.play("check");
  assert.equal(players.length, 0);
  fileSystem.getFileInfo = getFileInfo;
  await audio.play("check");
  players[0].error();
  assert.ok(players[0].destroyed);
  await audio.play("check");
  players[0].ready();
  players[0].error();
  players[1].ready();
  assert.deepEqual(calls, [["play", assets.cachedAsset("xiangqi/check.mp3")]]);
  assert.ok(!players[1].destroyed);
});

test("象棋快速连续反馈限制活跃实例，网络迟到的倒计时不干扰新着法", async t => {
  const { audio, players, calls, assets } = boardPlayer(t);
  await audio.preload();
  const download = wx.downloadFile;
  let finish;
  wx.downloadFile = options => { finish = () => download(options); };
  const pending = audio.play("tick");
  audio.play("move");
  players[0].ready();
  finish();
  await pending;
  assert.deepEqual(calls, [["play", assets.cachedAsset("gomoku/move.mp3")]]);
  assert.equal(players.length, 1);
  wx.downloadFile = download;
  for (const name of ["pick", "start", "hint", "undo", "win", "loss", "draw", "on", "check", "capture"]) {
    await audio.play(name);
    players.at(-1).ready();
    assert.ok(players.filter(ctx => !ctx.destroyed).length <= 6);
  }
  assert.equal(calls.filter(([op]) => op === "play").length, 11);
  assert.equal(calls.at(-1)[1], assets.cachedAsset("xiangqi/capture.mp3"));
});

test("底栏和头像保留占位直到解码，换图忽略旧事件，重连不依赖清单请求成功", async t => {
  const { assets } = setup(t);
  const file = require.resolve("../components/fb-asset/index");
  let component;
  global.Component = spec => { component = spec; };
  delete require.cache[file];
  require(file);
  t.after(() => { delete require.cache[file]; });
  const icon = {
    ...component.methods,
    data: { ...component.data, src: "icons/tab-home.png", fallback: "" },
    setData(update) { Object.assign(this.data, update); },
  };
  const event = path => ({ currentTarget: { dataset: { path } } });
  const settle = () => new Promise(resolve => setImmediate(resolve));
  const online = wx.downloadFile;
  wx.downloadFile = options => options.fail({ errMsg: "offline" });
  component.lifetimes.attached.call(icon);
  await settle();
  assert.equal(icon.data.ready, false);
  icon.onError(event(icon.data.path));
  assert.equal(icon.data.path, "");
  wx.downloadFile = online;
  wx.request = options => options.fail({ errMsg: "timeout" });
  await assets.refreshAssets(true);
  await settle();
  const oldPath = icon.data.path;
  assert.equal(oldPath, assets.cachedAsset(icon.data.src));
  assert.ok(oldPath);
  icon.onLoad(event(oldPath));
  assert.equal(icon.data.ready, true);
  icon.data.src = "avatars/cat.jpg";
  icon.data.fallback = "avatars/panda.jpg";
  component.properties.src.observer.call(icon);
  assert.equal(icon.data.ready, false);
  await settle();
  icon.onLoad(event(oldPath));
  icon.onError(event(oldPath));
  assert.equal(icon.data.ready, false);
  assert.equal(icon.data.path, assets.cachedAsset("avatars/cat.jpg"));
  icon.onError(event(icon.data.path));
  assert.equal(icon.data.path, assets.assetUrl("avatars/panda.jpg"));
  icon.onError(event(icon.data.path));
  assert.equal(icon.data.path, "");
  component.lifetimes.detached.call(icon);
});

test("咒术回战首启仅加载所选卡片，离线重试、切页和角色切换使用独立缓存", async t => {
  const { assets, downloads } = setup(t);
  const { JUJUTSU_THEMES } = require("../utils/role-themes");
  const keys = JUJUTSU_THEMES.flatMap(role => [role.src, role.discoverSrc, role.profileSrc, role.icon]);
  assert.deepEqual([...keys].sort(), Object.keys(seed).filter(k => k.startsWith("jujutsu/")).sort());
  assert.equal(new Set(keys.map(k => seed[k])).size, 24);
  const download = wx.downloadFile;
  wx.downloadFile = options => options.fail({ errMsg: "offline" });
  assert.equal(await assets.loadAsset(keys[0]), "");
  wx.downloadFile = download;
  for (const [i, name] of keys.entries()) {
    const digest = require("node:crypto").createHash("sha1").update(fs.readFileSync(miniAssetSource(name))).digest("hex");
    assert.equal(seed[name], digest);
    assert.equal(assets.cachedAsset(name), "");
    const path = await assets.loadAsset(name);
    assert.ok(path.includes(digest));
    assert.equal(downloads.length, i + 1);
    assert.equal(downloads[i], base + name.replace(".", "." + digest + "."));
  }
  const restarted = openClient();
  for (const name of keys.reverse()) assert.equal(await restarted.loadAsset(name), assets.cachedAsset(name));
  assert.equal(downloads.length, keys.length);
});

test("主题管理图标和封面在空缓存断网后可重试，滚动离屏再挂载直接复用", async t => {
  const { assets, downloads } = setup(t);
  const file = require.resolve("../components/fb-asset/index");
  let spec;
  global.Component = value => { spec = value; };
  delete require.cache[file];
  require(file);
  t.after(() => { delete require.cache[file]; });
  const settle = () => new Promise(resolve => setImmediate(resolve));
  const attach = src => {
    const icon = {
      ...spec.methods, data: { ...spec.data, src, fallback: "" },
      setData(patch) { Object.assign(this.data, patch); },
    };
    spec.lifetimes.attached.call(icon);
    return icon;
  };
  const online = wx.downloadFile;
  wx.downloadFile = o => o.fail({ errMsg:"offline" });
  const keys = ["points/bags.png", "theme-covers/new-year.jpg", "theme-covers/role-tanjiro.jpg"];
  const icons = keys.map(attach);
  await settle();
  const event = icon => ({ currentTarget:{ dataset:{ path:icon.data.path } } });
  for (const icon of icons) {
    assert.equal(icon.data.ready, false);
    assert.equal(icon.data.path, assets.assetUrl(icon.data.src));
    icon.onError(event(icon));
    assert.equal(icon.data.path, "");
  }
  wx.downloadFile = online;
  await assets.refreshAssets(true);
  await settle();
  for (const icon of icons) {
    assert.ok(icon.data.path);
    assert.equal(icon.data.path, assets.cachedAsset(icon.data.src));
    icon.onLoad(event(icon));
    assert.equal(icon.data.ready, true);
    spec.lifetimes.detached.call(icon);
    const again = attach(icon.data.src);
    assert.equal(again.data.path, icon.data.path);
    spec.lifetimes.detached.call(again);
  }
  for (const key of keys) {
    assert.equal(downloads.filter(url => url === assets.assetUrl(key)).length, 1, key);
  }
});
