require("./helpers/native-controller.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const media = require("../utils/media-library");

const dramas = ["a", "b", "c"].map((id, i) => ({
  id, title: "测试剧" + id, category: i === 0 ? "都市" : "悬疑", count: 3, cover: "cover/" + id,
}));
const tap = dataset => ({ currentTarget: { dataset } });
const value = value => ({ detail: { value } });
function pending() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
}
function mount(t, overrides = {}, options = {}) {
  const storage = {}, calls = [], notices = [];
  const library = {
    async list() { return { items: dramas, categories: ["都市", "悬疑"], hasMore: false }; },
    async detail(id) {
      return { ...dramas.find(item => item.id === id), description: "剧情",
        episodes: [1, 2, 3].map(index => ({ id: "ep" + index, index, duration: 120 })) };
    },
    async play(id, episode) { return { url: "https://xwhub.cn/miniprogram/test/" + id + "/" + episode }; },
    ...overrides,
  };
  t.mock.method(media, "createLibrary", kind => { assert.equal(kind, "shorts"); return library; });
  let definition;
  global.Page = controller => { definition = controller; };
  global.wx = {
    getStorageSync: key => structuredClone(storage[key]),
    setStorageSync: (key, record) => { storage[key] = structuredClone(record); },
    showToast: ({ title }) => notices.push(title),
    createVideoContext(id) {
      return Object.fromEntries(["play", "pause", "seek", "stop"].map(event =>
        [event, time => calls.push({ event, id, time })]));
    },
  };
  const filename = require.resolve("../packages/shorts/index");
  delete require.cache[filename];
  require(filename);
  const page = {
    ...definition, data: structuredClone(definition.data),
    setData(patch, done) { Object.assign(this.data, patch); done?.(); },
  };
  page.onLoad(options);
  t.after(() => {
    page.onUnload();
    delete global.Page;
    delete global.wx;
  });
  const video = (detail = {}) => ({ ...tap({ version: page.version }), detail });
  const swipe = async (distance = 95) => {
    page.startTouch({ touches: [{ clientX: 50, clientY: 220 }] });
    await page.endTouch({ changedTouches: [{ clientX: 55, clientY: 220 - distance }] });
  };
  return { page, notices, storage, video, swipe, calls, library };
}

test("刷剧切作品、连播切分集，滑动边界和最后一集不会意外跳到别的剧", async t => {
  const { page, video, swipe, notices, calls } = mount(t);
  await page.onShow();
  assert.equal(page.data.item.id, "a");
  assert.equal(page.shelf.history.length, 0);
  page.onVideoPlay(video());
  await swipe();
  assert.equal(page.data.item.id, "b");
  assert.equal(calls.filter(c => c.event === "stop").length, 1);
  await page.nextEpisode();
  assert.equal(page.data.series, true);
  assert.equal(page.data.episode.id, "ep2");
  await swipe(-75);
  assert.equal(page.data.episode.id, "ep1");
  await swipe(-75);
  assert.match(notices.at(-1), /第一集/);
  await page.chooseEpisode(tap({ id: "ep2" }));
  page.onVideoPlay(video());
  await page.onVideoEnd(video());
  assert.equal(page.data.episode.id, "ep3");
  page.onVideoPlay(video());
  await page.onVideoEnd(video());
  assert.equal(page.data.item.id, "b");
  assert.equal(page.data.ended, true);
  await page.nextEpisode();
  assert.equal(page.data.episode.id, "ep1");
  page.changeMode(tap({ mode: "feed" }));
  await page.onVideoEnd(video());
  assert.equal(page.data.item.id, "c");
});

test("只有一集时连播不引导上下滑换集，仍可以从头看", async t => {
  const { page, swipe, notices } = mount(t, {
    async detail() {
      return { ...dramas[0], episodes: [{ id: "only", index: 1, duration: 90 }] };
    },
  });
  await page.onShow();
  page.changeMode(tap({ mode: "series" }));
  assert.match(notices.at(-1), /仅 1 集/);
  await swipe(-90);
  assert.match(notices.at(-1), /仅 1 集/);
  const view = require("node:fs").readFileSync(require.resolve("../packages/shorts/index.wxml"), "utf8");
  assert.match(view, /wx:if="{{!series \|\| episodes.length > 1}}" class="hint"/);
  await page.nextEpisode();
  assert.equal(page.data.episode.id, "only");
  assert.equal(page.data.time, 0);
});

test("原生播放事件保存进度，重新进入可续播，收藏与历史按游客和账号分开", async t => {
  const { page, storage, video, calls } = mount(t);
  await page.onShow();
  await page.nextEpisode();
  page.onVideoPlay(video());
  page.seekPreview(value(38));
  page.onVideoTime(video({ currentTime: 2, duration: 120 }));
  assert.equal(page.data.elapsed, "00:38");
  page.seek(value(38));
  assert.ok(calls.some(c => c.event === "seek" && c.time === 38));
  page.onVideoTime(video({ currentTime: 42.6, duration: 126 }));
  page.favorite();
  page.onHide();
  assert.equal(page.data.streams.length, 0);
  assert.doesNotMatch(JSON.stringify(storage), /https:|剧情/);
  for (const id of ["one", "two"]) {
    storage.accessToken = id;
    storage.funboxUser = { id };
    await page.onShow();
    assert.equal(page.data.episode.id, "ep1");
    assert.equal(page.data.starred, false);
    assert.equal(page.shelf.history.length, 0);
    page.favorite();
    page.onHide();
  }
  delete storage.accessToken;
  delete storage.funboxUser;
  await page.onShow();
  assert.equal(page.data.starred, true);
  assert.equal(page.data.episode.id, "ep2");
  assert.equal(page.data.streams[0].time, 42);
  page.onVideoPlay(video());
  await page.openSheet(tap({ sheet: "library" }));
  assert.equal(calls.at(-1).event, "pause");
  page.changeTab(tap({ tab: "recent" }));
  assert.equal(page.data.rows[0].progress, "第 2 集 · 00:42 / 02:00");
  page.closeSheet();
  assert.equal(calls.at(-1).event, "play");
});

test("剧场按页去重，搜索用名称或类别，清空后旧查询不能覆盖，收藏选择直接连播", async t => {
  const stale = pending();
  const { page, swipe, video } = mount(t, {
    async list({ page, category, keyword }) {
      if (keyword === "旧") return stale.promise;
      if (keyword || category) return { items: dramas.filter(d => d.title.includes(keyword) && d.category.includes(category)) };
      return { items: page === 1 ? dramas.slice(0, 1) : dramas, categories: ["都市", "悬疑"], hasMore: page === 1 };
    },
  });
  await page.onShow();
  page.onVideoPlay(video());
  page.favorite();
  await swipe();
  page.onVideoPlay(video());
  assert.equal(page.data.item.id, "b");
  await page.openSheet(tap({ sheet: "library" }));
  assert.equal(page.data.rows.length, 3);
  const old = page.confirmSearch(value("旧"));
  await page.confirmSearch(value("悬疑"));
  assert.deepEqual(page.data.rows.map(row => row.id), ["b", "c"]);
  await page.confirmSearch(value("无结果"));
  assert.deepEqual(page.data.rows, []);
  await page.clearQuery();
  stale.resolve({ items: [] });
  await old;
  assert.equal(page.data.rows.length, 3);
  page.changeTab(tap({ tab: "recent" }));
  assert.deepEqual(page.data.rows.map(row => row.id), ["b", "a"]);
  page.changeTab(tap({ tab: "favorites" }));
  assert.equal(page.data.rows.length, 1);
  await page.chooseDrama(tap({ id: "a" }));
  assert.equal(page.data.item.id, "a");
  assert.equal(page.data.series, true);
  assert.equal(page.data.sheet, "");
});

test("切换时丢弃旧地址和延迟原生事件，后台或销毁后不启动播放", async t => {
  const stale = pending(), hidden = pending(), unloaded = pending();
  const { page, video, calls, library } = mount(t);
  await page.onShow();
  const oldVideo = video();
  const play = library.play;
  library.play = (id, ep) => ep === "ep2" ? stale.promise : play(id, ep);
  const old = page.nextEpisode();
  await page.nextEpisode();
  stale.resolve({ url: "obsolete" });
  await old;
  page.onVideoError(oldVideo);
  page.onVideoEnd(oldVideo);
  assert.equal(page.data.episode.id, "ep3");
  assert.match(page.data.streams[0].url, /ep3$/);
  library.play = () => hidden.promise;
  const later = page.nextEpisode();
  page.onHide();
  const count = calls.length;
  hidden.resolve({ url: "hidden" });
  await later;
  await page.onShow();
  assert.equal(calls.length, count);
  library.play = () => unloaded.promise;
  const last = page.toggle();
  page.onUnload();
  unloaded.resolve({ url: "gone" });
  await last;
  assert.equal(calls.length, count);
  assert.equal(page.data.streams.length, 0);
});

test("空列表、无分集、播放地址和原生解码错误均能重试，不写入虚假历史", async t => {
  const { page, library, video } = mount(t);
  const { list, detail, play } = library;
  library.list = async () => ({ items: [] });
  await page.onShow();
  assert.match(page.data.error, /暂时没有/);
  library.list = list;
  library.detail = async () => ({ episodes: [] });
  await page.retry();
  assert.match(page.data.error, /分集/);
  library.detail = detail;
  library.play = async () => { throw Error("播放源暂时不可用"); };
  await page.retry();
  assert.match(page.data.error, /播放源/);
  library.play = play;
  await page.retry();
  page.onVideoError(video());
  assert.equal(page.data.streams.length, 0);
  assert.equal(page.shelf.history.length, 0);
  await page.retry();
  assert.equal(page.data.error, "");
  assert.equal(page.data.streams.length, 1);
});

test("分享直达只携带剧和集标识，权限撤销后销毁播放器并清空页面", async t => {
  const { page, calls, video } = mount(t, {}, { id: "c", episode: "ep2" });
  await page.onShow();
  assert.equal(page.data.item.id, "c");
  assert.equal(page.data.episode.id, "ep2");
  assert.equal(page.data.series, true);
  page._tplPlacement = "discover";
  assert.equal(page.onShareAppMessage().path, "/packages/shorts/index?id=c&episode=ep2&from=discover");
  page.onVideoPlay(video());
  page.onAccessRevoked("account-changed");
  assert.equal(calls.at(-1).event, "stop");
  assert.equal(page.data.item, null);
  assert.equal(page.shelf, null);
});
