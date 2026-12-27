const { withTemplate } = require("../../utils/template-host");
const { withPlacement } = require("../../utils/template-share");
const { assetUrl, shareCover } = require("../../utils/online-assets");
const { createLibrary } = require("../../utils/media-library");
const { accountKey, clock, openShelf, summary } = require("./shelf");
const { catalog, matches } = require("./catalog");

const route = "/packages/shorts/index";
const toast = title => wx.showToast({ title, icon: "none" });
function decode(value) {
  try { return decodeURIComponent(value || ""); } catch { return ""; }
}
function initial() {
  return {
    item: null, episode: null, episodes: [], position: 0, streams: [], starred: false,
    series: false, loading: true, error: "", playing: false, ended: false,
    elapsed: "00:00", total: "--:--", time: 0, duration: 0,
    sheet: "", tab: "all", query: "", rows: [], searching: false, more: false, listError: "",
  };
}

Page(withTemplate("media.shorts", {
  data: initial(),

  onLoad(options = {}) {
    this.version = this.queryVersion = 0;
    this.shared = options.id && { id: decode(options.id), episodeId: decode(options.episode) };
  },

  onShow() {
    this.active = true;
    wx.setNavigationBarColor?.({ frontColor: "#ffffff", backgroundColor: "#0a0a0d" });
    const owner = accountKey();
    if (!this.shelf || this.shelf.key !== owner) {
      this.stop();
      this.shelf = openShelf(owner);
      this.library = createLibrary("shorts");
      this.feed = catalog(this.library);
      this.setData(initial());
      const shared = this.shared;
      this.shared = null;
      this.setMode(!!shared?.id);
      if (shared?.id) return this.openDrama({ id: shared.id }, shared.episodeId);
      return this.moveFeed(1);
    }
    this.setMode(this.data.series);
    if (!this.data.item && !this.data.error) return this.moveFeed(1);
  },

  onHide() {
    this.suspend();
  },

  suspend() {
    if (!this.active) return;
    this.active = false;
    this.stop();
    this.clearSearch();
    // The host can remove tplReady (and hence the native video) on hide.
    // Re-open the stream only on a deliberate play tap after returning.
    if (!this._tplDisposed) this.setData({ streams: [], playing: false, loading: false, sheet: "" });
  },

  onAccessRevoked(status) {
    this.suspend();
    if (status !== "rechecking") {
      this.shelf = this.feed = this.library = null;
      this.setData(initial());
    }
  },

  onUnload() {
    this.active = false;
    this.stop();
    this.clearSearch();
    this.shelf = this.feed = this.library = null;
  },

  stop() {
    this.saveProgress();
    this.version++;
    clearTimeout(this.waitTimer);
    this.waitTimer = null;
    this.feedBusy = null;
    this.started = this.wantPlay = this.seeking = this.resumeSheet = false;
    this.touch = null;
    this.player?.stop();
    this.player = null;
  },

  saveProgress() {
    if (!this.started || !this.shelf || !this.data.episode) return;
    const recent = this.shelf.history[0];
    if (recent?.id === this.data.item.id && recent.episodeId === this.data.episode.id &&
        recent.time === this.data.time && recent.duration === this.data.duration) {
      this.lastSaved = recent.time;
      return;
    }
    this.shelf.record(this.data.item, this.data.episode, this.data.time, this.data.duration);
    this.lastSaved = this.data.time;
  },

  setMode(series) {
    this.setData({ series });
    wx.setNavigationBarTitle?.({ title: series ? "短剧连播" : "刷短剧" });
  },

  changeMode(event) {
    const series = event.currentTarget.dataset.mode === "series";
    if (series === this.data.series) return;
    this.setMode(series);
    if (series && this.data.episodes.length === 1) return toast("本剧仅 1 集");
    toast(series ? "上下滑换集，自动连播本剧" : "上下滑动，切换短剧");
  },

  async moveFeed(delta) {
    if (!this.active || this.feedBusy) return;
    const version = this.version;
    const feed = this.feed;
    const index = feed.items.findIndex(item => item.id === this.data.item?.id);
    this.feedBusy = version;
    try {
      if (feed.hasMore && (!feed.page || (delta > 0 && index === feed.items.length - 1))) await feed.next();
      if (!this.active || version !== this.version || this.data.sheet || this.data.series) return;
      const size = feed.items.length;
      if (!size) throw Error("暂时没有可看的短剧");
      const next = index < 0 ? (delta > 0 ? 0 : size - 1) : (index + delta + size) % size;
      if (next === index) { toast("暂无其他短剧"); return; }
      return this.openDrama(feed.items[next]);
    } catch (error) {
      if (!this.active || version !== this.version) return;
      if (this.data.item) toast("加载失败，请重新滑动");
      else this.setData({ loading: false, error: error.message || "短剧加载失败" });
    } finally {
      if (this.feedBusy === version) this.feedBusy = null;
    }
  },

  async openDrama(item, episodeId, restart = false) {
    if (!this.active || !item) return;
    this.stop();
    const version = this.version;
    const cached = this.data.item?.id === item.id && this.data.episodes.length;
    if (cached) item = this.data.item;
    this.requested = episodeId;
    this.clearSearch();
    this.wantPlay = true;
    this.setData({
      item, episode: null, episodes: cached ? this.data.episodes : [], streams: [],
      playing: false, ended: false, sheet: "", rows: [], error: "", loading: true,
      time: 0, elapsed: "00:00", duration: 0, total: "--:--", starred: this.shelf.starred(item.id),
    });
    try {
      if (!cached) {
        const detail = await this.library.detail(item.id);
        if (!this.active || this.version !== version) return;
        const episodes = detail.episodes?.filter(ep => ep.id).map(({ id, index, duration }) => ({ id, index, duration }));
        if (!episodes?.length) throw Error("这部剧暂时没有可播放的分集");
        item = { ...summary(detail), description: detail.description || "", count: episodes.length };
        this.setData({ item, episodes });
      }
      const saved = this.shelf.progress(item.id);
      const requested = episodeId || saved?.episodeId;
      const position = Math.max(0, this.data.episodes.findIndex(ep => ep.id === requested));
      const episode = this.data.episodes[position];
      const resume = !restart && saved?.episodeId === episode.id;
      const duration = Math.floor(episode.duration || (resume && saved.duration) || 0);
      const time = resume && (!duration || saved.time < duration - 1) ? saved.time : 0;
      this.setData({ position, episode, time, duration, elapsed: clock(time), total: duration ? clock(duration) : "--:--" });
      const source = await this.library.play(item.id, episode.id);
      if (!this.active || this.version !== version) return;
      if (!source?.url) throw Error("未获取到播放地址");
      // Recreate the native node for each URL. Late events keep the old key.
      this.setData({ streams: [{ version, url: source.url, time }] }, () => {
        if (!this.active || this.version !== version) return;
        this.player = wx.createVideoContext("short-" + version, this);
        if (!this.data.sheet && this.wantPlay) this.play();
      });
    } catch (error) {
      if (this.active && this.version === version) this.fail(error.message || "短剧加载失败");
    }
  },

  fail(message) {
    this.stop();
    this.setData({ streams: [], playing: false, loading: false, error: message });
  },

  retry() {
    if (this.data.item) {
      const target = this.data.episode?.id || this.requested;
      this.setData({ episodes: [] });
      return this.openDrama(this.data.item, target);
    }
    this.feed = catalog(this.library);
    this.setMode(false);
    this.setData({ loading: true, error: "" });
    return this.moveFeed(1);
  },

  play() {
    if (!this.player || !this.active || this.data.sheet) return;
    this.wantPlay = true;
    this.watchLoading();
    this.player.play();
  },

  watchLoading() {
    if (!this.wantPlay || this.waitTimer) return;
    this.setData({ loading: true });
    this.waitTimer = setTimeout(() => {
      if (this.active && this.wantPlay) this.fail("视频加载超时，请检查网络");
    }, 20000);
  },

  ready() {
    clearTimeout(this.waitTimer);
    this.waitTimer = null;
    if (this.data.loading) this.setData({ loading: false });
  },

  pause() {
    this.wantPlay = false;
    this.ready();
    this.player?.pause();
    this.saveProgress();
    this.setData({ playing: false });
  },

  toggle() {
    if (this.data.error || this.data.sheet || !this.data.item) return;
    if (!this.player || this.data.ended) {
      if (!this.data.loading) return this.openDrama(this.data.item, this.data.episode?.id || this.requested, this.data.ended);
      return;
    }
    if (this.wantPlay) this.pause();
    else this.play();
  },

  current(event) {
    return this.active && Number(event.currentTarget.dataset.version) === this.version;
  },

  onVideoPlay(event) {
    if (!this.current(event)) return;
    if (this.data.sheet || !this.wantPlay) { this.player?.pause(); return; }
    this.ready();
    this.started = true;
    this.setData({ playing: true });
    this.saveProgress();
  },

  onVideoPause(event) {
    if (!this.current(event)) return;
    if (this.data.playing) {
      this.wantPlay = false;
      this.ready();
    }
    this.saveProgress();
    this.setData({ playing: false });
  },

  onVideoTime(event) {
    if (!this.current(event) || this.seeking || this.data.ended) return;
    const duration = Math.floor(event.detail.duration || this.data.duration);
    const time = Math.floor(event.detail.currentTime || 0);
    if (Number.isFinite(duration) && duration > 0 && duration !== this.data.duration) this.setData({ duration, total: clock(duration) });
    if (!Number.isFinite(time) || time < 0) return;
    if (!this.started || time === this.data.time) return;
    this.ready();
    this.setData({ time, elapsed: clock(time), playing: this.wantPlay });
    if (Math.abs(time - this.lastSaved) >= 10) this.saveProgress();
  },

  onVideoWaiting(event) {
    if (this.current(event)) this.watchLoading();
  },

  onVideoError(event) {
    if (this.current(event)) this.fail("视频暂时无法播放，请重试或换一集");
  },

  onVideoEnd(event) {
    if (!this.current(event) || this.data.sheet || this.data.ended) return;
    this.ready();
    this.wantPlay = false;
    const time = this.data.duration || this.data.time;
    this.setData({ time, elapsed: clock(time), playing: false, ended: true });
    this.saveProgress();
    if (!this.data.series) return this.moveFeed(1);
    if (this.data.position + 1 < this.data.episodes.length) return this.step(1);
    toast("已看完本剧");
  },

  seekPreview(event) {
    this.seeking = true;
    this.setData({ elapsed: clock(event.detail.value) });
  },

  seek(event) {
    this.seeking = false;
    if (!this.player) return;
    const time = event.detail.value;
    this.setData({ time, elapsed: clock(time), ended: false });
    this.player.seek(time);
    this.saveProgress();
    if (this.wantPlay) this.play();
  },

  startTouch(event) {
    this.touch = event.touches[0];
  },

  endTouch(event) {
    const start = this.touch;
    this.touch = null;
    if (!start || this.data.sheet) return;
    const end = event.changedTouches[0];
    const dy = start.clientY - end.clientY;
    if (Math.abs(dy) < 40 || Math.abs(dy) <= Math.abs(start.clientX - end.clientX)) return;
    return this.data.series ? this.step(Math.sign(dy)) : this.moveFeed(Math.sign(dy));
  },

  step(delta) {
    if (this.data.episodes.length === 1) return toast("本剧仅 1 集");
    const episode = this.data.episodes[this.data.position + delta];
    if (!episode) { toast(delta > 0 ? "已经是最后一集" : "已经是第一集"); return; }
    return this.openDrama(this.data.item, episode.id);
  },

  nextEpisode() {
    if (!this.data.series) {
      this.setMode(true);
      if (this.data.episodes.length > 1) toast("已开启本剧连播，上滑换集");
    }
    if (this.data.position === this.data.episodes.length - 1) return this.openDrama(this.data.item, this.data.episodes[0].id, true);
    return this.step(1);
  },

  chooseEpisode(event) {
    this.setMode(true);
    return this.openDrama(this.data.item, event.currentTarget.dataset.id);
  },

  favorite() {
    const item = this.data.item;
    if (!item?.title) return;
    this.saveProgress();
    toast(this.shelf.toggle(item));
    this.setData({ starred: this.shelf.starred(item.id) });
  },

  openSheet(event) {
    const sheet = event.currentTarget.dataset.sheet;
    if (!this.data.sheet) {
      this.resumeSheet = this.wantPlay;
      this.pause();
    }
    this.setData({ sheet });
    if (sheet === "library") return this.search("all", "");
  },

  closeSheet() {
    if (!this.data.sheet || !this.active) return;
    this.clearSearch();
    this.setData({ sheet: "", rows: [] });
    if (this.resumeSheet) {
      this.wantPlay = true;
      this.play();
    }
    this.resumeSheet = false;
    if (!this.data.item && !this.data.error) return this.moveFeed(1);
  },

  clearSearch() {
    clearTimeout(this.debounce);
    this.queryVersion++;
    this.results = null;
  },

  changeTab(event) {
    return this.search(event.currentTarget.dataset.tab, this.data.query);
  },

  inputSearch(event) {
    return this.search(this.data.tab, event.detail.value, true);
  },

  confirmSearch(event) {
    return this.search(this.data.tab, event.detail.value);
  },

  clearQuery() {
    return this.search(this.data.tab, "");
  },

  search(tab, query, delay = false) {
    this.clearSearch();
    const term = query.trim();
    this.setData({ query, tab, rows: [], more: false, listError: "", searching: false });
    if (tab !== "all") {
      const items = tab === "recent" ? this.shelf.history : this.shelf.favorites;
      this.setData({ rows: items.filter(row => matches(row, term)).map(this.shelf.present) });
      return;
    }
    const category = this.feed.categories.find(name => name === term);
    this.results = term ? catalog(this.library, category ? "" : term, category) : this.feed;
    if (this.results.page) return this.showResults();
    if (!delay || !term) return this.loadMore();
    this.setData({ searching: true });
    this.debounce = setTimeout(() => {
      this.setData({ searching: false });
      this.loadMore();
    }, 250);
  },

  async loadMore() {
    const version = this.queryVersion;
    if (!this.results || this.data.searching || !this.results.hasMore) return;
    this.setData({ searching: true, listError: "" });
    try {
      await this.results.next();
      if (this.active && this.queryVersion === version) this.showResults();
    } catch (error) {
      if (!this.active || this.queryVersion !== version) return;
      this.setData({ searching: false, listError: error.message || "剧场加载失败" });
    }
  },

  showResults() {
    const { items, hasMore } = this.results;
    const ids = new Set(items.map(item => item.id));
    const term = this.data.query.trim();
    const local = term ? this.feed.items.filter(item => !ids.has(item.id) && matches(item, term)) : [];
    this.setData({ rows: [...items, ...local].map(this.shelf.present), more: hasMore, searching: false });
  },

  chooseDrama(event) {
    const item = this.data.rows.find(row => row.id === event.currentTarget.dataset.id);
    if (!item) return;
    this.setMode(true);
    return this.openDrama(summary(item));
  },

  onShareAppMessage() {
    const { item, episode } = this.data;
    const query = item && episode ? "?id=" + encodeURIComponent(item.id) + "&episode=" + encodeURIComponent(episode.id) : "";
    const title = query ? item.title + " · 第 " + episode.index + " 集" : "短剧剧场";
    return { title, path: withPlacement(route + query, this._tplPlacement), imageUrl: assetUrl(item?.cover) || shareCover("tools") };
  },
}));
