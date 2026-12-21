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
    if (/^(three-card|holdem|zombie|add-guide)\//.test(name)) {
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

test("网页构建产物与首启清单一致，包含添加引导、游戏图、配乐和共用预设头像", t => {
  const { createHash } = require("node:crypto");
  const root = buildMedia(t);
  const { files } = JSON.parse(fs.readFileSync(path.join(root, "manifest.json"), "utf8"));
  for (const [key, digest] of Object.entries(files)) {
    if (!/^(three-card|avatars|zombie|add-guide)\//.test(key)) continue;
    assert.ok(seed[key], key);
    if (key.endsWith(".mp3") || key.startsWith("add-guide/")) assert.equal(seed[key], digest, key);
    const data = fs.readFileSync(path.join(root, key.replace(".", "." + digest + ".")));
    assert.equal(createHash("sha1").update(data).digest("hex"), digest);
    assert.deepEqual(data, fs.readFileSync(miniAssetSource(key)));
  }
  for (const key of Object.keys(seed)) {
    if (/^(three-card|avatars|zombie|add-guide)\//.test(key)) assert.ok(files[key], key);
  }
});

test("发布验收逐个下载僵尸游戏资源，拒绝过期清单、网站首页和被截断的音频", async t => {
  const { createServer } = require("node:http");
  const { once } = require("node:events");
  const { verifyMedia } = require("../../scripts/verify-mini-media.cjs");
  const root = buildMedia(t);
  const types = { ".png": "image/png", ".jpg": "image/jpeg", ".mp3": "audio/mpeg" };
  const names = fs.readdirSync(path.join(root, "zombie"));
  const requests = new Set();
  let fault = "";
  const server = createServer((req, res) => {
    if (req.url.startsWith("/miniprogram/manifest.json?t=")) {
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.end(fault === "manifest" ? '{"files":{}}' : fs.readFileSync(path.join(root, "manifest.json")));
      return;
    }
    const name = path.basename(req.url);
    if (req.url !== "/miniprogram/zombie/" + name || !names.includes(name) ||
        (fault === "html" && name.startsWith("entry."))) {
      res.writeHead(200, { "Content-Type": "text/html" });
      res.end("<html></html>");
      return;
    }
    requests.add(name);
    const data = fs.readFileSync(path.join(root, "zombie", name));
    res.setHeader("Content-Type", types[path.extname(name)]);
    res.end(fault === "audio" && name.startsWith("bgm.") ? data.subarray(0, 20) : data);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => { server.close(); server.closeAllConnections(); });
  const verify = () => verifyMedia("zombie", "http://127.0.0.1:" + server.address().port + "/miniprogram");
  assert.equal((await verify()).count, names.length);
  assert.deepEqual(requests, new Set(names));
  fault = "manifest";
  await assert.rejects(verify, /outdated entry/);
  fault = "html";
  await assert.rejects(verify, /text\/html/);
  fault = "audio";
  await assert.rejects(verify, /content mismatch: zombie\/bgm.mp3/);
});
