const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { ASSET_BASE_URL } = require("../config");
const { withPlacement } = require("../utils/template-share");
const { createLibrary } = require("../utils/media-library");

test("插播后用播放器的跳转集数显示目录和续听，保留章节名与原书回目", () => {
  const { chapter, progress } = require("../packages/listening/records");
  const episode = { index: 1651, title: "第1640集 送你的礼物" };
  assert.equal(chapter(episode), "第 1651 集 · 送你的礼物");
  assert.equal(progress({ episode, time: 30 }).label, chapter(episode));
  assert.equal(chapter({ index: 12, title: "第012集 旧友" }), "第012集 旧友");
  assert.equal(chapter({ index: 18, title: "第六卷" }), "第 18 集 · 第六卷");
  assert.equal(chapter({ index: 19, title: "第7章 重逢" }), "第 19 集 · 第7章 重逢");
  assert.equal(chapter({ index: 26, title: "第25集" }), "第 26 集");
});

test("听书发布检查核对入口权限、书单、图片摘要和无效音频票据，能识别网站回退页", async t => {
  const { verifyListening } = require("../../scripts/verify-mini-media.cjs");
  const source = require("../../frontend/scripts/mini-asset-source.cjs");
  const seed = require("../config/asset-seed");
  const key = "illustrations/listening-entry.png";
  const { API_BASE_URL } = require("../config");
  const api = API_BASE_URL + "/miniprogram";
  let ready = true;
  t.mock.method(global, "fetch", async url => {
    if (url === api + "/page-entry/media.listening?contract=3&placement=discover") {
      return Response.json({ pageKey: "media.listening", access: ready ? "visible" : "hidden", spec: {} });
    }
    if (url === api + "/media/books?page=1") return Response.json({ items: ready ? [{ id: "1" }] : [] });
    if (url.startsWith(ASSET_BASE_URL + "/manifest.json?t=")) return Response.json({ files: { [key]: seed[key] } });
    if (url === ASSET_BASE_URL + "/illustrations/listening-entry." + seed[key] + ".png" && ready) {
      return new Response(fs.readFileSync(source(key)), { headers: { "content-type": "image/png" } });
    }
    if (url === ASSET_BASE_URL + "/library/streams/00000000-0000-0000-0000-000000000000.m4a" && ready) {
      return new Response(null, { status: 410 });
    }
    return new Response("<html></html>", { headers: { "content-type": "text/html" } });
  });
  await verifyListening();
  ready = false;
  await assert.rejects(verifyListening, /entry: .*Discover\nbooks: .*\nicon: .*text\/html.*\nstream: .*200, expected 410/);
});

const event = (dataset = {}, value) => ({ currentTarget: { dataset }, detail: { value } });
const deferred = () => {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
};

function album(id = "book-A", count = 3) {
  return {
    id, title: "测试专辑 " + id, author: "作者", narrator: "播主", category: "测试分类",
    count, cover: "library/covers/" + id, description: "简介",
    episodes: Array.from({ length: count }, (_, i) => ({
      id: String(i + 1), index: i + 1, title: "章节 " + (i + 1), duration: 180,
    })),
  };
}

function mount(t, overrides = {}, options = {}) {
  const calls = [], audio = [], toasts = [], storage = new Map();
  let user = "", onSession, definition;
  const library = {
    async list(params) {
      calls.push(params);
      return { items: [album()], categories: ["测试分类"], hasMore: false };
    },
    async detail(id) { return album(id); },
    async play(id, episode) {
      calls.push([id, episode]);
      return { url: ASSET_BASE_URL + "/library/streams/" + id + "/" + episode };
    },
    ...overrides,
  };
  t.mock.method(require("../utils/template-host"), "withTemplate", (key, page) => {
    assert.equal(key, "media.listening");
    return page;
  });
  t.mock.method(require("../utils/media-library"), "createLibrary", key => {
    assert.equal(key, "books");
    return library;
  });
  const auth = require("../utils/auth");
  t.mock.method(auth, "getAccessToken", () => user);
  t.mock.method(auth, "getStoredUser", () => user ? { id: user } : null);
  t.mock.method(auth, "onSessionChange", cb => {
    onSession = cb;
    return () => { onSession = null; };
  });
  global.wx = {
    getStorageSync(key) { return structuredClone(storage.get(key)); },
    setStorageSync(key, value) { storage.set(key, structuredClone(value)); },
    showToast({ title }) { toasts.push(title); },
    createInnerAudioContext() {
      const context = {
        currentTime: 0, duration: 180, playbackRate: 1,
        play() { this.playCount = (this.playCount || 0) + 1; this.Play(); },
        pause() { this.Pause(); },
        destroy() { this.destroyed = true; },
        seek(second) { this.currentTime = second; },
      };
      for (const name of ["Error", "Play", "Pause", "Stop", "Waiting", "TimeUpdate", "Ended"]) {
        context["on" + name] = cb => { context[name] = cb; };
      }
      audio.push(context);
      return context;
    },
  };
  global.Page = page => { definition = page; };
  for (const name of ["index", "records", "player"]) delete require.cache[require.resolve("../packages/listening/" + name)];
  require("../packages/listening/index");
  const page = {
    ...definition, data: structuredClone(definition.data), _tplPlacement: "recent",
    setData(patch) { Object.assign(this.data, patch); },
  };
  page.onLoad(options);
  t.after(() => {
    if (!page.closed) page.onUnload();
    assert.equal(onSession, null);
    delete global.Page;
    delete global.wx;
  });
  return { page, audio, library, calls, toasts, storage, switchUser(name) { user = name; onSession(); } };
}

test("听书展示使用真实列表数据，搜索切换丢弃旧结果，分类分页去重，失败可重试", async t => {
  const { page, library } = mount(t);
  const first = deferred();
  library.list = () => first.promise;
  const opening = page.onShow();
  page.changeSearch(event({}, "  搜索  "));
  library.list = async params => {
    assert.deepEqual(params, { keyword: "", category: "分类", page: 1 });
    return { items: [album("category")], categories: ["分类"], hasMore: true };
  };
  await page.setCategory(event({ category: "分类" }));
  assert.equal(page.data.keyword, "");
  assert.equal(page.data.books[0].id, "category");
  page.changeSearch(event({}, "  搜索  "));
  library.list = async params => {
    assert.deepEqual(params, { keyword: "搜索", category: "", page: 1 });
    return { items: [album("new")], categories: ["分类"], hasMore: true };
  };
  await page.search();
  assert.equal(page.data.category, "");
  first.resolve({ items: [album("old")] });
  await opening;
  assert.equal(page.data.books[0].id, "new");
  assert.equal(page.data.books[0].episodes, undefined);
  library.list = async () => { throw Error("网络不可用"); };
  await page.more();
  assert.equal(page.data.listError, "网络不可用");
  assert.equal(page.data.books.length, 1);
  library.list = async ({ page }) => {
    assert.equal(page, 2);
    return { items: [album("new"), album("next")] };
  };
  await page.retryList();
  assert.deepEqual(page.data.books.map(b => b.id), ["new", "next"]);
  library.list = async () => ({ items: [] });
  await page.resetSearch();
  assert.deepEqual(page.data.books, []);
  assert.equal(page.data.loading, false);
  library.list = async ({ page }) => ({ items: page === 1 ? [album("returned")] : [] });
  await page.retryList();
  assert.equal(page.data.books[0]?.id, "returned");
});

test("目录分组只下发当前 50 集，直接跳转使用源章节 ID，分享参数保留来源", async t => {
  const { page, calls, audio } = mount(t, { detail: async id => album(id, 5002) });
  await page.onShow();
  await page.openBook(event({ id: "id&from=home" }));
  assert.equal(page.data.rows.length, 50);
  assert.equal(page.data.album.episodes, undefined);
  assert.equal(page.data.groups.at(-1), "5001–5002");
  assert.equal(page.onShareAppMessage().path, withPlacement("/packages/listening/index?id=id%26from%3Dhome", "recent"));
  page.reverse();
  assert.equal(page.data.rows[0].id, "5002");
  page.openSheet(event({ sheet: "range" }));
  page.setJump(event({}, "5003"));
  page.jump();
  assert.equal(audio.length, 0);
  page.setJump(event({}, "4037"));
  await page.jump();
  assert.deepEqual(calls.at(-1), ["id&from=home", "4037"]);
  assert.equal(page.data.view, "player");
  page.openSheet(event({ sheet: "queue" }));
  assert.equal(page.data.queueGroup, 80);
  page.back();
  page.back();
  assert.equal(page.data.view, "detail");
  assert.equal(page.data.group, 80);
});

test("切集后忽略过期播放请求和旧音频回调，设备错误与加载失败都可重新取源", async t => {
  const { page, library, audio } = mount(t);
  await page.onShow();
  await page.loadAlbum("A");
  const first = deferred();
  const play = library.play;
  library.play = () => first.promise;
  const pending = page.resume();
  library.play = play;
  await page.adjacent(event({ step: 1 }));
  first.resolve({ url: ASSET_BASE_URL + "/stale" });
  await pending;
  assert.equal(audio.length, 1);
  assert.match(audio[0].src, /A\/2$/);
  await page.adjacent(event({ step: 1 }));
  assert.ok(audio[0].destroyed);
  audio[0].Error();
  audio[0].Ended();
  assert.equal(page.data.state, "playing");
  assert.equal(page.data.episodeId, "3");
  await audio[1].Error();
  assert.equal(page.data.state, "playing");
  audio[2].Error();
  assert.equal(page.data.state, "error");
  assert.ok(audio[1].destroyed);
  assert.ok(audio[2].destroyed);
  library.play = async () => { throw Error("加载失败"); };
  await page.togglePlay();
  assert.equal(page.data.audioError, "加载失败");
  library.play = play;
  await page.togglePlay();
  assert.equal(page.data.state, "playing");
  assert.equal(audio.length, 4);
});

test("临时音源失效仅自动续取一次，保留播放点和倍速，失败后可手动重试", async t => {
  let issued = 0;
  const { page, audio } = mount(t, {
    async play() { return { url: ASSET_BASE_URL + "/library/streams/" + (++issued) }; },
  });
  await page.onShow();
  await page.loadAlbum("A", true);
  page.setRate(event({ rate: 1.25 }));
  audio[0].currentTime = 42.7;
  audio[0].TimeUpdate();
  await audio[0].Error({ errMsg: "HTTP 410" });
  assert.equal(issued, 2);
  assert.ok(audio[0].destroyed);
  assert.notEqual(audio[1].src, audio[0].src);
  assert.equal(audio[1].playbackRate, 1.25);
  assert.equal(Math.floor(audio[1].startTime), 42);
  audio[1].TimeUpdate(); // Some devices report zero before applying startTime.
  assert.equal(page.data.position, 42);
  await audio[1].Error({ errMsg: "HTTP 410" });
  assert.equal(issued, 2);
  assert.equal(page.data.state, "error");
  await page.togglePlay();
  assert.equal(issued, 3);
  assert.equal(Math.floor(audio[2].startTime), 42);
});

test("重复等待和原地读秒不会掩盖卡顿，两次超时后允许重试", async t => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout", "setInterval"], now: 100000 });
  const { page, audio } = mount(t);
  await page.onShow();
  await page.loadAlbum("A", true);
  audio[0].currentTime = 9;
  audio[0].TimeUpdate();
  audio[0].Waiting();
  t.mock.timers.tick(18000);
  audio[0].Waiting();
  audio[0].TimeUpdate();
  assert.equal(page.data.state, "buffering");
  t.mock.timers.tick(7100);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(audio.length, 2);
  assert.equal(audio[1].startTime, 9);
  audio[1].Waiting();
  t.mock.timers.tick(25100);
  assert.equal(page.data.state, "error");
  assert.match(page.data.audioError, /超时/);
  await page.togglePlay();
  audio[2].Waiting();
  audio[2].currentTime = 10;
  audio[2].TimeUpdate();
  assert.equal(page.data.state, "playing");
});

test("连续切集和切后台会废弃正在重取的音源，回前台不自动出声", async t => {
  const { page, audio, library } = mount(t);
  await page.onShow();
  await page.loadAlbum("A", true);
  const first = deferred(), second = deferred();
  const play = library.play;
  library.play = () => first.promise;
  const retry = audio[0].Error();
  library.play = () => second.promise;
  const change = page.adjacent(event({ step: 1 }));
  library.play = play;
  await page.adjacent(event({ step: 1 }));
  first.resolve({ url: ASSET_BASE_URL + "/library/streams/1" });
  second.resolve({ url: ASSET_BASE_URL + "/library/streams/2" });
  await Promise.all([retry, change]);
  assert.equal(audio.length, 2);
  assert.equal(page.data.episodeId, "3");
  audio[1].currentTime = 23; // hide between two native time updates
  page.onHide();
  audio[1].Error();
  audio[1].Ended();
  await page.onShow();
  assert.equal(page.data.state, "paused");
  assert.equal(audio.length, 2);
  await page.togglePlay();
  assert.equal(audio[2].startTime, 23);
  assert.equal(page.data.state, "playing");
});

test("倒计时到期后丢弃未返回的音源，定时暂停和手动暂停都不会触发自动切集", async t => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout", "setInterval"], now: 100000 });
  const { page, audio, library } = mount(t);
  await page.onShow();
  await page.loadAlbum("A", true);
  page.togglePlay();
  audio[0].Ended();
  assert.equal(page.data.state, "paused");
  assert.equal(page.data.episodeId, "1");
  page.setTimer(event({ minutes: 1 }));
  t.mock.timers.tick(55000);
  assert.equal(page.data.timerLabel, "00:05");
  const pending = deferred();
  library.play = () => pending.promise;
  const change = page.adjacent(event({ step: 1 }));
  t.mock.timers.tick(5000);
  pending.resolve({ url: ASSET_BASE_URL + "/library/streams/2" });
  await change;
  assert.equal(page.data.timerLabel, "");
  assert.equal(page.data.state, "paused");
  assert.equal(audio.length, 1);
});

test("重取期间退后台不会自动播放，回到前台手动续播时保留后退后的正确位置", async t => {
  const { page, audio, library } = mount(t);
  await page.onShow();
  await page.loadAlbum("A", true);
  audio[0].currentTime = 86;
  audio[0].TimeUpdate();
  page.rewind(event({ step: -15 }));
  audio[0].currentTime = 86;
  audio[0].TimeUpdate();
  assert.equal(page.data.position, 71);
  const play = library.play;
  const pending = deferred();
  library.play = () => pending.promise;
  const retry = audio[0].Error();
  page.onHide();
  pending.resolve({ url: ASSET_BASE_URL + "/library/streams/late" });
  await retry;
  await page.onShow();
  assert.equal(page.data.state, "paused");
  assert.equal(audio.length, 1);
  library.play = play;
  await page.togglePlay();
  assert.equal(audio[1].startTime, 71);
  assert.equal(page.data.state, "playing");
});

test("回到前台和定时播完后仍可调整进度，手动播放从新位置开始", async t => {
  const { page, audio } = mount(t);
  await page.onShow();
  await page.loadAlbum("A", true);
  page.seek(event({}, 50));
  page.onHide();
  await page.onShow();
  page.rewind(event({ step: -15 }));
  assert.equal(page.data.position, 35);
  page.seek(event({}, 70));
  assert.equal(page.data.elapsed, "01:10");
  assert.equal(audio.length, 1);
  await page.togglePlay();
  assert.equal(audio[1].startTime, 70);
  page.setTimer(event({ count: 1 }));
  audio[1].Ended();
  assert.equal(page.data.state, "ended");
  page.rewind(event({ step: -15 }));
  assert.equal(page.data.state, "paused");
  assert.equal(page.data.position, 165);
  assert.equal(audio.length, 2);
  await page.togglePlay();
  assert.equal(audio[2].startTime, 165);
});

test("回前台或播完后拖动进度，关闭迷你条再打开仍从选定位置播放", async t => {
  const { page, audio } = mount(t);
  await page.onShow();
  await page.loadAlbum("A", true);
  page.seek(event({}, 50));
  page.onHide();
  await page.onShow();
  for (const seconds of [70, 40]) {
    if (seconds === 40) {
      page.setTimer(event({ count: 1 }));
      audio.at(-1).Ended();
      assert.equal(page.data.state, "ended");
    }
    page.seek(event({}, seconds));
    page.back();
    page.stop();
    assert.equal(page.data.latest.elapsed, seconds === 70 ? "01:10" : "00:40");
    await page.resume();
    assert.equal(audio.at(-1).startTime, seconds);
  }
});

test("新章节还在加载就切后台，拖动进度不会覆盖已听章节", async t => {
  const { page, library, audio } = mount(t);
  await page.onShow();
  await page.loadAlbum("A", true);
  page.seek(event({}, 50));
  const pending = deferred();
  library.play = () => pending.promise;
  const next = page.adjacent(event({ step: 1 }));
  page.onHide();
  pending.resolve({ url: ASSET_BASE_URL + "/library/streams/2" });
  await next;
  await page.onShow();
  page.seek(event({}, 70));
  page.back();
  page.stop();
  assert.equal(audio.length, 1);
  assert.equal(page.data.latest.episodeId, "1");
  assert.equal(page.data.latest.elapsed, "00:50");
});

test("重取音源、过期回调和重复结束事件不消耗按集定时次数", async t => {
  const { page, audio } = mount(t);
  await page.onShow();
  await page.loadAlbum("A", true);
  page.setTimer(event({ count: 2 }));
  await audio[0].Error();
  audio[0].Ended();
  assert.equal(page.data.timerLabel, "2 集后");
  await audio[1].Ended();
  audio[1].Ended();
  assert.equal(page.data.episodeId, "2");
  assert.equal(page.data.timerLabel, "1 集后");
  audio[2].Ended();
  assert.equal(page.data.state, "ended");
  assert.equal(page.data.timerLabel, "");
  assert.equal(audio.length, 3);
});

test("原生读秒回调稀疏时核对实际进度，长时间播放按时暂停而不误换源", async t => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout", "setInterval"], now: 100000 });
  const { page, audio } = mount(t);
  await page.onShow();
  await page.loadAlbum("A", true);
  page.setTimer(event({ minutes: 1 }));
  for (let second = 1; second <= 60; second++) {
    audio[0].currentTime = second;
    t.mock.timers.tick(1000);
  }
  assert.equal(audio.length, 1);
  assert.equal(page.data.position, 60);
  assert.equal(page.data.state, "paused");
  assert.equal(page.data.timerLabel, "");
  assert.ok(audio[0].destroyed);
  await page.togglePlay();
  assert.equal(audio[1].startTime, 60);
});

test("加入书架、收藏章节、倍速与进度按账号隔离，不保存临时播放地址", async t => {
  const { page, storage, audio, switchUser } = mount(t);
  await page.onShow();
  await page.loadAlbum("A", true);
  page.toggleShelf();
  page.toggleFavorite(event());
  page.setRate(event({ rate: 1.5 }));
  assert.equal(audio[0].playbackRate, 1.5);
  page.seek(event({}, 28));
  page.rewind(event({ step: 15 }));
  page.onHide();
  assert.ok(audio[0].destroyed);
  await page.onShow();
  assert.equal(audio.length, 1);
  await page.togglePlay();
  assert.equal(audio[1].startTime, 43);
  switchUser("account-B");
  assert.ok(audio[1].destroyed);
  await page.onShow();
  assert.equal(page.data.latest, null);
  assert.equal(page.data.rate, 1);
  assert.deepEqual(page.data.shelfBooks, []);
  switchUser("");
  await page.onShow();
  assert.equal(page.data.latest.elapsed, "00:43");
  assert.equal(page.data.rate, 1.5);
  assert.equal(page.data.shelfBooks[0].id, "A");
  page.openShelf(event({ tab: "favorites" }));
  assert.equal(page.data.shelfBooks[0].episodeId, "1");
  assert.doesNotMatch(JSON.stringify([...storage.values()]), /library\/streams/);
});

test("在收藏章节里用迷你条或播放列表改收藏，当前书架同步更新", async t => {
  const { page } = mount(t);
  await page.onShow();
  await page.loadAlbum("A", true);
  page.toggleFavorite(event());
  page.back();
  page.back();
  page.openShelf(event({ tab: "favorites" }));
  assert.equal(page.data.shelfBooks.length, 1);
  page.toggleFavorite(event({ mini: true }));
  assert.equal(page.data.favorite, false);
  assert.deepEqual(page.data.shelfBooks, []);
  page.openSheet(event({ sheet: "queue" }));
  page.toggleFavorite(event({ index: 1 }));
  page.closeSheet();
  assert.equal(page.data.shelfBooks[0].episodeId, "2");
});

test("定时、自动换集、单集循环、跳片头片尾与手动停止", async t => {
  const { page, audio } = mount(t);
  await page.onShow();
  await page.loadAlbum("A", true);
  page.openSheet(event({ sheet: "skip" }));
  page.changeSkip(event({ part: "head" }, 7));
  page.changeSkip(event({ part: "tail" }, 10));
  page.saveSkip();
  await audio[0].Ended();
  assert.equal(audio[1].startTime, 7);
  assert.equal(page.data.episodeId, "2");
  page.cycleMode();
  audio[1].currentTime = 171;
  await audio[1].TimeUpdate();
  assert.equal(page.data.episodeId, "2");
  assert.equal(audio.length, 3);
  page.setTimer(event({ count: 1 }));
  await audio[2].Ended();
  assert.equal(page.data.state, "ended");
  assert.equal(page.data.timerLabel, "");
  assert.equal(audio.length, 3);
  await page.togglePlay();
  page.setTimer(event({ minutes: 10 }));
  assert.equal(page.data.timerLabel, "10:00");
  page.stop();
  assert.equal(page.data.timerLabel, "");
  assert.ok(audio[3].destroyed);
  assert.equal(page.data.now, null);
});

test("无目录和网络异常保留可操作状态，退出后请求不得唤醒播放", async t => {
  const { page, library, audio } = mount(t);
  await page.onShow();
  library.detail = async () => { throw Error("读取失败"); };
  await page.loadAlbum("A");
  assert.equal(page.data.detailError, "读取失败");
  library.detail = async id => album(id, 0);
  await page.retryDetail();
  assert.equal(page.data.rows.length, 0);
  const old = deferred();
  library.detail = () => old.promise;
  const pending = page.loadAlbum("A", true);
  page.back();
  old.resolve(album("A"));
  await pending;
  assert.equal(audio.length, 0);
  const late = deferred();
  library.detail = async id => album(id);
  library.play = () => late.promise;
  const loading = page.loadAlbum("B", true);
  await new Promise(resolve => setImmediate(resolve));
  page.onUnload();
  late.resolve({ url: ASSET_BASE_URL + "/late" });
  await loading;
  assert.equal(audio.length, 0);
});

test("听书分包不内嵌网页、音频素材或静态书单，封面有可读兜底", () => {
  const view = fs.readFileSync(require.resolve("../packages/listening/index.wxml"), "utf8");
  assert.doesNotMatch(view, /<web-view|<image\b|<audio\b/);
  assert.match(view, /<fb-asset[^>]+src="{{item.cover}}"/);
  const css = fs.readFileSync(require.resolve("../packages/listening/index.wxss"), "utf8");
  for (const key of ["item", "latest", "album", "now"]) {
    assert.ok(view.includes('class="cover-title">{{' + key + '.title}}'));
  }
  assert.match(css, /\.cover-title\s*\{[^}]*overflow:\s*hidden[^}]*-webkit-line-clamp:\s*3\b/);
  assert.match(view, /wx:if="{{tplReady && tpl}}"/);
});

test("真实媒体客户端通过 WX 请求获取书库、目录和临时音源后才创建播放器", async t => {
  const { page, audio } = mount(t, createLibrary("books"));
  const key = "library/streams/01234567-89ab-cdef-0123-456789abcdef.m4a";
  const book = album("album-A");
  const requests = [];
  wx.request = options => {
    const path = new URL(options.url).pathname;
    requests.push([options.method, path]);
    const data = [null, { items: [book], categories: ["分类"] }, book, { key }][requests.length];
    options.success({ statusCode: 200, data });
  };
  await page.onShow();
  await page.openBook(event({ id: page.data.books[0].id }));
  assert.equal(audio.length, 0);
  await page.chooseEpisode(event({ index: 1 }));
  const path = "/api/v1/miniprogram/media/books";
  assert.deepEqual(requests, [["GET", path], ["GET", path + "/album-A"], ["POST", path + "/album-A/play/2"]]);
  assert.equal(audio[0].src, ASSET_BASE_URL + "/" + key);
});

test("从收藏进入详情，主按钮优先播放选中的那一集，返回书库保留滚动位置", async t => {
  const { page, calls } = mount(t, { detail: async id => album(id, 120) });
  await page.onShow();
  page.rememberList({ detail: { scrollTop: 862 } });
  await page.loadAlbum("book-A");
  page.toggleFavorite(event({ index: 59 }));
  await page.resume();
  page.back();
  page.back();
  assert.equal(page.data.listTop, 862);
  page.openShelf(event({ tab: "favorites" }));
  const row = page.data.shelfBooks[0];
  assert.equal(row.episodeId, "60");
  await page.openBook(event({ id: row.id, episode: row.episodeId }));
  assert.equal(page.data.group, 1);
  assert.equal(page.data.resumeText, "播放第 60 集");
  await page.resume();
  assert.deepEqual(calls.at(-1), ["book-A", "60"]);
  page.back();
  page.back();
  page.back();
  await page.setCategory(event({ category: "测试分类" }));
  assert.equal(page.data.listTop, 0);
});

test("快速播放失败后重试仍播放指定章，迷你条可直接重试，播放列表自动跨组", async t => {
  const { page, audio, library } = mount(t);
  await page.onShow();
  library.detail = async () => { throw Error("连接失败"); };
  await page.openBook(event({ id: "book-A", episode: "50", play: true }));
  assert.equal(page.data.detailError, "连接失败");
  library.detail = async id => album(id, 110);
  const play = library.play;
  library.play = async () => { throw Error("暂时不可用"); };
  await page.retryDetail();
  assert.equal(page.data.episodeId, "50");
  assert.equal(page.data.state, "error");
  page.back();
  library.play = play;
  await page.openMini();
  assert.equal(page.data.state, "playing");
  assert.equal(page.data.view, "player");
  page.openSheet(event({ sheet: "queue" }));
  assert.equal(page.data.queueGroup, 0);
  await audio[0].Ended();
  assert.equal(page.data.episodeId, "51");
  assert.equal(page.data.queueGroup, 1);
  assert.equal(page.data.queue[0].id, "51");
});
