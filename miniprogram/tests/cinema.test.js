const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const read = file => fs.readFileSync(path.join(__dirname, "../packages/cinema", file), "utf8");
const event = (dataset, detail = {}) => ({ currentTarget: { dataset }, detail });
const item = (id, count = 1) => ({ id, title: "测试片" + id, count, category: "分类一", cover: "poster-" + id });
const film = (id, count) => ({
  ...item(id, count), description: "介绍",
  episodes: Array.from({ length: count }, (_, i) => ({
    id: "episode-" + (i + 1), index: i + 1, title: "片段" + (i + 1), duration: 250,
  })),
});
function deferred() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
}

function mount(options = {}, overrides = {}) {
  const store = new Map();
  const captures = { user: "a", streams: [], contexts: [], links: [], searches: [], calls: [] };
  const platform = {
    getStorageSync: key => store.get(key),
    setStorageSync: (key, value) => store.set(key, structuredClone(value)),
    setNavigationBarTitle({ title }) { captures.title = title; },
    navigateTo({ url }) { captures.links.push(url); },
    showToast({ title }) { captures.toast = title; },
    createVideoContext(id) {
      return {
        pause() { captures.contexts.push(id + ":pause"); },
        stop() { captures.contexts.push(id + ":stop"); },
        playbackRate(rate) { captures.contexts.push(id + ":" + rate); },
      };
    },
  };
  const library = {
    async list(query) {
      captures.searches.push(query);
      return { items: [item("a")], categories: ["分类一", "分类二"], hasMore: false };
    },
    async detail(id) { return film(id, 64); },
    async play(id, ep) {
      captures.streams.push([id, ep]);
      return { url: "playback-" + ep };
    },
    ...overrides,
  };
  const stubs = {
    "../../utils/auth": {
      getAccessToken: () => captures.user ? "session-" + captures.user : "",
      getStoredUser: () => ({ id: captures.user }),
    },
    "../../utils/media-library": {
      createLibrary(kind) { assert.equal(kind, "movies"); return library; },
    },
    "../../utils/template-share": require("../utils/template-share"),
    "../../utils/page-entry": { navigateTo: (wx, options) => wx.navigateTo(options) },
    "../../utils/template-host": { withTemplate(key, page) {
      assert.equal(key, "media.cinema");
      return page;
    } },
  };
  let controller;
  const context = {
    module: { exports: {} }, wx: platform,
    require: name => { assert.ok(stubs[name], name); return stubs[name]; },
    Page: value => { controller = value; },
  };
  vm.runInNewContext(read("shelf.js"), context);
  stubs["./shelf"] = context.module.exports;
  vm.runInNewContext(read("index.js"), { ...context });
  const page = {
    ...controller, _tplPlacement: "discover",
    setData(patch) { captures.calls.push(patch); Object.assign(this.data, patch); },
  };
  page.onLoad(options);
  return { page, captures, store, library };
}

test("影视使用模板保护、动态远程图片键和原生视频控件", () => {
  const view = read("index.wxml");
  assert.equal(JSON.parse(read("index.json")).navigationBarTitleText, "你的功能盒");
  assert.match(view, /wx:if="{{tplReady && tpl}}"/);
  assert.match(view, /region\.type === 'notice'/);
  assert.match(view, /tpl\.sections\.player\.title/);
  assert.match(view, /<video [^>]+initial-time=[^>]+controls/);
  assert.match(view, /<fb-asset [^>]+src="{{film\.cover}}"/);
  assert.match(view, /class="cover-title">{{film.title}}/);
  assert.match(read("index.wxss"), /\.cover-title\s*\{[^}]*overflow:\s*hidden[^}]*-webkit-line-clamp:\s*3\b/);
  assert.doesNotMatch(view, /<web-view|<image|https?:\/\//);
  const handlers = [...view.matchAll(/bind\w+="(\w+)"/g)].map(match => match[1]);
  const { page } = mount();
  for (const name of handlers) assert.equal(typeof page[name], "function", name);
});

test("首次访问仅使用真实列表，分类切换丢弃过期响应，翻页去重并能原页重试", async () => {
  const late = deferred();
  const { page, library } = mount();
  await page.onShow();
  assert.equal(page.data.recent, null);
  assert.equal(page.data.featured.id, "a");
  library.list = () => late.promise;
  const obsolete = page.selectCategory(event({ category: "分类一" }));
  library.list = async ({ category, page }) => {
    assert.equal(category, "分类二");
    assert.equal(page, 1);
    return { items: [item("b")], hasMore: true };
  };
  await page.selectCategory(event({ category: "分类二" }));
  late.resolve({ items: [item("old")] });
  await obsolete;
  assert.equal(page.data.items[0].id, "b");
  assert.equal(page.data.categoryIndex, 2);
  library.list = async () => { throw Error("网络中断"); };
  await page.onReachBottom();
  assert.equal(page.data.error, "网络中断");
  assert.equal(page.data.page, 1);
  library.list = async ({ page }) => {
    assert.equal(page, 2);
    return { items: [item("b"), item("c")], hasMore: false };
  };
  await page.retry();
  assert.equal(page.data.items.map(entry => entry.id).join(), "b,c");
  assert.equal(page.data.error, "");
});

test("接口未开通、暂无影片、缺少剧集时不补演示内容", async () => {
  const { page, library } = mount({}, { async list() { throw Error("来源暂未开通"); } });
  await page.onShow();
  assert.equal(page.data.error, "来源暂未开通");
  assert.equal(page.data.featured, null);
  library.list = async () => ({ items: [], hasMore: false });
  await page.retry();
  assert.equal(page.data.items.length, 0);
  const empty = mount({ id: "empty", view: "player" }, { async detail(id) { return film(id, 0); } });
  await empty.page.onShow();
  assert.equal(empty.page.data.episode, null);
  assert.equal(empty.captures.streams.length, 0);
});

test("空列表刷新回到首屏，保留搜索条件", async () => {
  const requests = [];
  const { page } = mount({ view: "search" }, {
    async list({ keyword, page }) {
      if (!keyword) return { items: [] };
      requests.push([keyword, page]);
      return { items: requests.length > 1 && page === 1 ? [item("new")] : [] };
    },
  });
  await page.onShow();
  await page.search(event({}, { value: "新片" }));
  await page.retry();
  assert.deepEqual(requests, [["新片", 1], ["新片", 1]]);
  assert.equal(page.data.items[0].id, "new");
});

test("搜索历史与收藏随账号隔离，站内导航和分享保留入口且正确编码 ID", async () => {
  const { page, captures } = mount({ view: "search" });
  await page.onShow();
  await page.search(event({}, { value: "  片名  " }));
  assert.equal(captures.searches.at(-1).keyword, "片名");
  assert.equal(page.data.queries[0], "片名");
  page.openFilm(event({ id: "title&from=home" }));
  const link = new URL(captures.links[0], "https://test.invalid");
  assert.equal(link.searchParams.get("id"), "title&from=home");
  assert.deepEqual(link.searchParams.getAll("from"), ["discover"]);
  page.onHide();
  captures.user = "b";
  await page.onShow();
  assert.equal(page.data.queries.length, 0);
  assert.equal(page.data.draft, "");
  const detail = mount({ id: "title%26from%3Dhome" });
  await detail.page.onShow();
  detail.page.toggleFavorite();
  const share = new URL(detail.page.onShareAppMessage().path, "https://test.invalid");
  assert.deepEqual(share.searchParams.getAll("from"), ["discover"]);
  assert.equal(detail.page.data.favorite, true);
  detail.page.onHide();
  detail.captures.user = "";
  await detail.page.onShow();
  assert.equal(detail.page.data.favorite, false);
  detail.page.onHide();
  detail.captures.user = "a";
  await detail.page.onShow();
  assert.equal(detail.page.data.favorite, true);
  detail.page.toggleFavorite();
  assert.equal(detail.page.shelf.favorites.length, 0);
});

test("按 30 集分组，支持倒序定位和跨分组切换，旧播放地址与旧视频事件都不能回写", async () => {
  const { page, library } = mount({ id: "test", view: "player" });
  await page.onShow();
  assert.equal(page.shelf.history.length, 0);
  const previous = page.data.streams[0].serial;
  page.showEpisodes();
  assert.equal(page.data.choices.length, 30);
  page.sortEpisodes();
  assert.equal(page.data.choices[0].index, 64);
  page.showEpisodes();
  assert.equal(page.data.group, 0);
  const late = deferred();
  library.play = (_, ep) => ep === "episode-64" ? late.promise : Promise.resolve({ url: "current" });
  const old = page.tapEpisode(event({ id: "episode-64" }));
  await page.tapEpisode(event({ id: "episode-63" }));
  late.resolve({ url: "stale" });
  await old;
  assert.equal(page.data.streams[0].url, "current");
  page.onVideoPlay(event({ serial: previous }));
  page.onVideoError(event({ serial: previous }));
  assert.equal(page.shelf.history.length, 0);
  page.onVideoPlay(event({ serial: page.data.streams[0].serial }));
  assert.equal(page.shelf.history[0].episodeId, "episode-63");
  await page.nextEpisode();
  assert.equal(page.data.episode.index, 64);
  assert.equal(page.data.next, false);
});

test("倍速与进度在播放后落盘，隐藏时停止，重新获取地址并续播，已看完从头开始", async () => {
  const { page, captures, store } = mount({ id: "test", view: "player" });
  await page.onShow();
  const serial = page.data.streams[0].serial;
  page.onVideoPlay(event({ serial }));
  page.onVideoTime(event({ serial }, { currentTime: 75.8, duration: 250 }));
  page.changeRate(event({}, { value: 4 }));
  page.onHide();
  assert.deepEqual(captures.contexts, [`cinema-${serial}:1.5`, `cinema-${serial}:pause`, `cinema-${serial}:stop`]);
  assert.doesNotMatch(JSON.stringify([...store]), /playback-|session-|episodes/);
  await page.onShow();
  assert.equal(page.data.streams.length, 0);
  assert.equal(page.data.recent.progress, 30);
  await page.playCurrent();
  assert.equal(page.data.streams[0].time, 75);
  const next = page.data.streams[0].serial;
  page.onVideoPlay(event({ serial: next }));
  page.onVideoEnd(event({ serial: next }));
  assert.equal(page.shelf.history[0].progress, 100);
  page.onHide();
  await page.onShow();
  await page.playCurrent();
  assert.equal(page.data.streams[0].time, 0);
  page.onHide();
  captures.user = "b";
  await page.onShow();
  assert.equal(page.data.rate, 1);
  assert.equal(page.data.recent, null);
});

test("播放地址不可用和原生播放器错误可重试，后台及销毁后不回写或偷偷播放", async () => {
  const { page, library, captures } = mount({ id: "test", view: "player" }, {
    async play() { throw Error("地址失效"); },
  });
  await page.onShow();
  assert.equal(page.data.playError, "地址失效");
  library.play = async () => ({ url: "refreshed" });
  await page.playCurrent();
  page.onVideoError(event({ serial: page.data.streams[0].serial }));
  assert.match(page.data.playError, /加载失败/);
  const late = deferred();
  library.play = () => late.promise;
  const pending = page.playCurrent();
  page.onHide();
  page.onUnload();
  const count = captures.calls.length;
  late.resolve({ url: "invalid" });
  await pending;
  assert.equal(captures.calls.length, count);
  assert.equal(page.data.streams.length, 0);
});

test("分类下划线避开微信原生 button 的边框伪元素", () => {
  const css = read("index.wxss");
  assert.doesNotMatch(css, /\.category\.active::after\s*\{/);
  assert.match(css, /\.category\.active::before\s*\{[^}]*bottom:\s*\d+rpx/);
});
