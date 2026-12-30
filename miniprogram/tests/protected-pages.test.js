const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { pages, catalog } = require("../utils/template-contract");
const titles = require("../utils/template-titles");
const { withPlacement } = require("../utils/template-share");
require("./helpers/native-controller.cjs");

test("protected routes expose neither native titles nor page bodies during an unconfirmed visit", () => {
  const routes = pages.filter(page => !page.embedded && (page.feature || page.permission));
  assert.deepEqual(Object.keys(titles).sort(), routes.map(page => page.key).sort());
  const persistent = ["score.room", "score.pokerRoom", "meme.caption", "game.zombie"];
  for (const { key, route } of routes) {
    const file = path.join(__dirname, "..", route);
    const json = JSON.parse(fs.readFileSync(file + ".json", "utf8"));
    assert.equal(json.navigationBarTitleText, "你的功能盒", key);
    // The joker stage carries its own heading and keeps the app name in the native bar.
    if (key === "game.joker") assert.equal(titles[key], "你的功能盒");
    else assert.ok(titles[key] && titles[key] !== json.navigationBarTitleText, key);
    const source = fs.readFileSync(file + ".wxml", "utf8");
    if (persistent.includes(key)) {
      assert.match(source, /wx:if="{{tpl}}" hidden="{{!tplReady}}" style="{{tplReady \? '' : 'display:none!important'}}"/, key);
    } else if (["feedback.history", "meetups.list"].includes(key)) {
      assert.match(source, /<view wx:if="{{templateReady}}"/, key);
    } else {
      assert.match(source, /wx:if="{{tplReady( && tpl)?}}"/, key);
      assert.doesNotMatch(source, /hidden="{{!tplReady}}"/, key);
    }
  }
});

function mount(t, key, placement = "recent") {
  let definition;
  global.Page = value => { definition = value; };
  global.wx = { getStorageSync() {}, getWindowInfo() { return {}; } };
  t.after(() => { delete global.Page; delete global.wx; });
  const file = require.resolve("../" + catalog[key].route);
  delete require.cache[file];
  require(file);
  return { ...definition, _tplPlacement: placement, data: { ...definition.data },
    setData(patch, callback) { Object.assign(this.data, patch); callback?.(); } };
}

test("shares and login returns retain the authorized placement without mixing query text into the origin", t => {
  for (const key of ["meetups.detail", "meme.library", "meme.detail", "notes.home", "notes.detail", "tools.holidays"]) {
    const page = mount(t, key);
    page.noteId = page.id = "id&from=home";
    page.data.q = "a&from=home";
    const shared = () => new URL(page.onShareAppMessage().path, "https://example.test");
    assert.deepEqual(shared().searchParams.getAll("from"), ["recent"], key);
    if (key === "meetups.detail") {
      page.data.m = { open: true, id: "meet", date: { label: "周末" } };
      assert.equal(shared().searchParams.get("from"), "recent");
    } else if (key === "meme.library") {
      page.data.mode = "online";
      assert.equal(shared().searchParams.get("from"), "recent");
      assert.equal(shared().searchParams.get("q"), page.data.q);
    } else if (key === "notes.home") {
      assert.equal(page.onShareTimeline().query, "from=recent");
      let url;
      wx.navigateTo = options => { url = options.url; };
      page.openLogin();
      assert.equal(new URL(url, "https://example.test").searchParams.get("returnTo"), "/packages/notebook/index/index?from=recent");
    } else if (key === "notes.detail") {
      page.data.encrypted = true;
      assert.equal(shared().pathname, "/packages/notebook/index/index");
      assert.equal(shared().searchParams.get("from"), "recent");
      assert.equal(shared().searchParams.has("id"), false);
    }
  }
  assert.equal(withPlacement("/path", "home&override=1"), "/path");
});

test("caption editor reconnects the native canvas after a denied visit without losing the caption", t => {
  const page = mount(t, "meme.caption");
  page._generation = 3;
  page._localPath = "wxfile://loaded";
  page._canvas = { old: true };
  page.data.topText = "周末";
  let init = 0;
  page.initCanvasAndRender = function (generation) {
    assert.equal(generation, this._generation);
    this._canvas = { new: true };
    init++;
  };
  page.onAccessRevoked("rechecking");
  page.onHide();
  page.onShow();
  assert.equal(page._canvas.old, true);
  page.onAccessRevoked("failed");
  page.onHide();
  assert.equal(page._canvas, null);
  page.onShow();
  assert.equal(init, 1);
  assert.equal(page._canvas.new, true);
  assert.equal(page.data.topText, "周末");
});

for (const [id, label] of [["fishing", "去湖边钓鱼"], ["paws", "一起挑战一百层"], ["panda", "一起滑竹子"]]) test(id + " 分享沿用当前模板标题和授权位置，不携带本机进度", t => {
  const key = "game." + id;
  const page = mount(t, key);
  page.data.tpl = { sections: { intro: { title: label } } };
  for (const placement of catalog[key].positions) {
    page._tplPlacement = placement;
    const { title, path } = page.onShareAppMessage();
    assert.equal(title, label);
    assert.equal(path, "/packages/" + id + "/index?from=" + placement);
  }
});
