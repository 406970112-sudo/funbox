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

test("only published names resolve, artwork stays out of the package and navigation stays local", t => {
  const { assets } = setup(t);
  const { packOptions } = require("../project.config.json");
  for (const name of Object.keys(seed)) {
    const folder = "assets/" + name.split("/")[0];
    if (/^(brand|share-rewards|avatars|three-card|sangong|holdem|sichuan|zombie|add-guide|gomoku|xiangqi|points|table-props)\//.test(name)) {
      assert.ok(!fs.existsSync(path.join(__dirname, "../assets", name)), name);
    } else {
      assert.ok(packOptions.ignore.some(rule => rule.type === "folder" && rule.value === folder));
    }
    assert.ok(!packOptions.include.some(rule => rule.value.startsWith(folder)));
    assert.ok(fs.existsSync(miniAssetSource(name)), name);
    assert.equal(assets.assetUrl(name), base + name.replace(".", "." + seed[name] + "."));
  }
  for (const item of require("../app.json").tabBar.list) {
    for (const icon of [item.iconPath, item.selectedIconPath]) {
      assert.ok(icon.startsWith("assets/icons/"));
      assert.ok(fs.existsSync(path.join(__dirname, "..", icon)));
    }
  }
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

test("发现更多的五种对战图可离线冷启占位，联网后加载并在换位和重启时复用缓存", async t => {
  const { assets, downloads } = setup(t);
  const battles = require("../utils/home-layout").CARDS.filter(item => item.battle);
  const settle = () => new Promise(resolve => setImmediate(resolve));
  let component;
  global.Component = definition => { component = definition; };
  delete require.cache[require.resolve("../components/fb-asset/index")];
  require("../components/fb-asset/index");
  const download = wx.downloadFile;
  wx.downloadFile = options => options.fail({ errMsg: "offline" });
  const tiles = battles.map(({ icon }) => {
    assert.ok(seed[icon], icon);
    const tile = {
      ...component.methods, data: { src: icon, path: "", fallback: "" },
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
  }
  wx.downloadFile = download;
  await assets.refreshAssets(true);
  await settle();
  const restarted = openClient();
  for (const [index, tile] of tiles.entries()) {
    assert.ok(tile.data.path.includes(seed[tile.data.src]));
    const next = battles[(index + 1) % tiles.length].icon;
    tile.data.src = next;
    component.properties.src.observer.call(tile);
    assert.ok(tile.data.path.includes(seed[next]));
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
  const music = "three-card/teahouse.mp3", speech = "three-card/say-call.mp3";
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
  for (const [key, digest] of Object.entries(files)) {
    if (!/^(share-rewards|three-card|sangong|sichuan|avatars|zombie|add-guide|gomoku|xiangqi|points|table-props)\//.test(key)) continue;
    assert.ok(seed[key], key);
    if (key.endsWith(".mp3") || /^(share-rewards|three-card|sichuan|avatars|add-guide|gomoku|xiangqi|points|table-props)\//.test(key)) assert.equal(seed[key], digest, key);
    const data = fs.readFileSync(path.join(root, key.replace(".", "." + digest + ".")));
    assert.equal(createHash("sha1").update(data).digest("hex"), digest);
    assert.deepEqual(data, fs.readFileSync(miniAssetSource(key)));
  }
  for (const key of Object.keys(seed)) {
    if (/^(share-rewards|three-card|sangong|sichuan|avatars|zombie|add-guide|gomoku|xiangqi|points|table-props)\//.test(key)) assert.ok(files[key], key);
  }
});

test("发布验收逐个下载游戏资源和共享依赖，拒绝过期清单、网站首页和被截断的音频", async t => {
  const { createServer } = require("node:http");
  const { once } = require("node:events");
  openClient(); // 发布脚本用首启摘要，不能沿用上个测试模拟的动态版本。
  const { verifyMedia } = require("../../scripts/verify-mini-media.cjs");
  const root = buildMedia(t);
  const types = { ".png": "image/png", ".jpg": "image/jpeg", ".mp3": "audio/mpeg" };
  const groups = ["brand", "gomoku", "xiangqi", "zombie", "points", "avatars", "share-rewards", "three-card", "sangong", "sichuan"];
  const names = new Set(groups.flatMap(group =>
    fs.readdirSync(path.join(root, group)).map(name => group + "/" + name)));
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
      (["gomoku", "xiangqi"].includes(group) && /^avatars\/(cat|girl-braids)\./.test(name)) ||
      (group === "xiangqi" && /^gomoku\/(maple\.|.+\.mp3$)/.test(name)));
    assert.equal((await verify(group)).count, wanted.length);
    assert.deepEqual(requests, new Set(wanted));
  }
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
