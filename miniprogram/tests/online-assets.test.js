const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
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
    assert.ok(packOptions.ignore.some(rule => rule.type === "folder" && rule.value === folder));
    assert.ok(!packOptions.include.some(rule => rule.value.startsWith(folder)));
    assert.ok(fs.existsSync(path.join(__dirname, "../assets", name)));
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
