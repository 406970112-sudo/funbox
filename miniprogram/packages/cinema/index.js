const { withTemplate } = require("../../utils/template-host");
const { withPlacement } = require("../../utils/template-share");
const { navigateTo } = require("../../utils/page-entry");
const { createLibrary } = require("../../utils/media-library");
const { shelfKey, readShelf, poster, record } = require("./shelf");

const route = "/packages/cinema/index";
const views = {
  home: "影视", search: "搜索影视", history: "观看历史", favorites: "我的收藏",
  detail: "影片详情", player: "影视播放",
};
const rates = [0.5, 0.8, 1, 1.25, 1.5, 2];
const groupSize = 30;
const toast = title => wx.showToast({ title, icon: "none" });

function decode(value) {
  try { return decodeURIComponent(value || ""); } catch { return ""; }
}

function initialData() {
  return {
    items: [], featured: null, categories: [], categoryIndex: 0, category: "", page: 0, hasMore: false, loading: false, error: "",
    keyword: "", draft: "", queries: [], recent: null, history: [], favorites: [],
    film: null, favorite: false, resumeLabel: "", episode: null, nearby: [], next: false,
    sheet: "", groups: [], group: 0, reverse: false, choices: [],
    streams: [], preparing: false, playError: "", rate: 1, rateIndex: 2, rateLabels: rates.map(rate => rate + "×"),
  };
}

Page(withTemplate("media.cinema", {
  data: { ...initialData(), view: "home" },

  onLoad(options = {}) {
    this.id = decode(options.id);
    this.requestedEpisode = decode(options.episode);
    const view = this.id ? (options.view === "player" ? "player" : "detail")
      : ["favorites", "history", "search"].includes(options.view) ? options.view : "home";
    this.setData({ view });
    this.client = createLibrary("movies");
    this.requestId = 0;
    this.streamId = 0;
    this.autoStart = view === "player";
  },

  onShow() {
    const { view } = this.data;
    this.active = true;
    this.navigating = false;
    wx.setNavigationBarTitle({ title: views[view] });
    const owner = shelfKey();
    if (this.owner !== undefined && this.owner !== owner) {
      this.releaseVideo();
      this.requestId++;
      this.autoStart = false;
      this.episodes = null;
      this.setData(initialData());
    }
    this.owner = owner;
    this.shelf = readShelf(owner);
    const { favorites, history, queries } = this.shelf;
    const rate = rates.includes(this.shelf.rate) ? this.shelf.rate : 1;
    this.setData({
      favorites: view === "favorites" ? favorites : [], history: view === "history" ? history : [],
      queries: view === "search" ? queries : [], recent: history[0] || null,
      rate, rateIndex: rates.indexOf(rate),
      favorite: favorites.some(item => item.id === this.id),
    });
    if (this.id) {
      if (!this.data.film) return this.loadDetail();
      if (view === "detail") this.restoreEpisode();
    } else if (view === "home" || view === "search") {
      if (this.data.loading || !this.data.page) return this.fetchList(this.data.page + 1);
    }
  },

  onHide() {
    this.active = false;
    this.requestId++;
    this.autoStart = false;
    this.releaseVideo();
    if (!this._tplDisposed) this.setData({ streams: [], preparing: false, sheet: "" });
  },

  onUnload() {
    this.active = false;
    this.requestId++;
    this.releaseVideo();
  },

  go(view, id, episode) {
    if (!this.active || this.navigating) return;
    let url = route + "?view=" + view;
    if (id) url += "&id=" + encodeURIComponent(id);
    if (episode) url += "&episode=" + encodeURIComponent(episode);
    this.navigating = true;
    navigateTo(wx, {
      url: withPlacement(url, this._tplPlacement),
      fail: () => {
        this.navigating = false;
        toast("打开失败，请返回后重试");
      },
    });
  },
  openSearch() { this.go("search"); },
  openFavorites() { this.go("favorites"); },
  openHistory() { this.go("history"); },
  openFilm(event) { this.go("detail", event.currentTarget.dataset.id); },
  resumeFilm(event) { this.go("player", event.currentTarget.dataset.id); },
  onShareAppMessage() {
    const film = this.data.film;
    const path = film ? route + "?id=" + encodeURIComponent(film.id) : route;
    return { title: film?.title || "影视", path: withPlacement(path, this._tplPlacement) };
  },

  save(patch) {
    if (!this.owner) {
      if (!this.storageWarning) toast("账号信息未就绪，本次记录未保存");
      this.storageWarning = true;
      return false;
    }
    if (this.owner !== shelfKey()) return false;
    const next = { ...this.shelf, ...patch };
    try {
      wx.setStorageSync(this.owner, next);
      this.shelf = next;
      return true;
    } catch {
      if (!this.storageWarning) toast("本机存储空间不足，记录未保存");
      this.storageWarning = true;
      return false;
    }
  },
  toggleFavorite() {
    const { film, favorite } = this.data;
    if (!film) return;
    const favorites = this.shelf.favorites.filter(item => item.id !== film.id);
    if (!favorite) favorites.unshift(poster(film));
    if (!this.save({ favorites })) return;
    this.setData({ favorite: !favorite });
    toast(favorite ? "已取消收藏" : "已收藏");
  },

  onInput(event) { this.setData({ draft: event.detail.value }); },
  search(event) {
    const keyword = (event.currentTarget.dataset.keyword ?? event.detail?.value ?? this.data.draft).trim();
    if (keyword) {
      const queries = [keyword, ...this.shelf.queries.filter(q => q !== keyword)].slice(0, 8);
      if (this.save({ queries })) this.setData({ queries });
    }
    this.setData({ keyword, draft: keyword, category: "", categoryIndex: 0 });
    return this.fetchList(1);
  },
  clearQueries() {
    if (this.save({ queries: [] })) this.setData({ queries: [] });
  },
  selectCategory(event) {
    const category = event.currentTarget.dataset.category || "";
    this.setData({ category, categoryIndex: this.data.categories.indexOf(category) + 1, sheet: "" });
    return this.fetchList(1);
  },
  async fetchList(page) {
    const request = ++this.requestId;
    const { keyword, category } = this.data;
    this.setData({ loading: true, error: "", ...(page === 1 ? { items: [], page: 0, hasMore: false } : {}) });
    try {
      const result = await this.client.list({ page, keyword, category });
      if (!this.active || this.requestId !== request) return;
      const seen = new Set(this.data.items.map(item => item.id));
      const extra = [];
      for (const item of result.items) {
        if (!item.id || seen.has(item.id)) continue;
        seen.add(item.id);
        extra.push(poster(item));
      }
      const patch = { page, loading: false, hasMore: !!result.hasMore && !!extra.length,
        items: this.data.items.concat(extra) };
      if (this.data.view === "home" && !category && page === 1) patch.featured = extra[0] || null;
      if (result.categories?.length) {
        patch.categories = [...new Set([...this.data.categories, ...result.categories.filter(Boolean)])];
      }
      this.setData(patch);
    } catch (err) {
      if (this.active && request === this.requestId) {
        this.setData({ loading: false, error: err.message || "影片列表加载失败" });
      }
    }
  },
  onReachBottom() {
    const { hasMore, error, loading, page } = this.data;
    if (hasMore && !loading && !error) return this.fetchList(page + 1);
  },
  retry() {
    if (this.id) return this.loadDetail();
    return this.fetchList(this.data.items.length ? this.data.page + 1 : 1);
  },

  async loadDetail() {
    const request = ++this.requestId;
    this.setData({ loading: true, error: "" });
    try {
      const detail = await this.client.detail(this.id);
      if (!this.active || request !== this.requestId) return;
      const { episodes, ...film } = detail;
      if (!film.id || !film.title) throw new Error("影片暂不可用");
      this.episodes = episodes.filter(ep => ep.id).sort((a, b) => a.index - b.index);
      film.count = this.episodes.length;
      film.meta = [film.year, film.category, film.status || (film.count > 1 ? `共 ${film.count} 集` : "")]
        .filter(Boolean).join(" · ");
      this.setData({ film, loading: false });
      if (!film.count) return;
      this.restoreEpisode();
      if (this.autoStart) {
        this.autoStart = false;
        return this.startPlayback();
      }
    } catch (err) {
      if (this.active && request === this.requestId) {
        this.setData({ loading: false, error: err.message || "影片详情加载失败" });
      }
    }
  },
  restoreEpisode() {
    if (!this.episodes?.length) return;
    const saved = this.shelf.history.find(item => item.id === this.id);
    const selected = this.episodes.findIndex(item => item.id === (this.requestedEpisode || saved?.episodeId));
    this.selectEpisode(Math.max(selected, 0));
  },
  selectEpisode(position) {
    const episode = this.episodes[position];
    const saved = this.shelf.history.find(item => item.id === this.id && item.episodeId === episode.id);
    const start = Math.max(0, Math.min(position - 3, this.episodes.length - 9));
    this.position = position;
    this.setData({
      episode, nearby: this.episodes.slice(start, start + 9), next: position < this.episodes.length - 1,
      resumeLabel: saved && !saved.ended ? saved.label : "", sheet: "",
    });
  },
  playCurrent() {
    if (!this.data.episode) return;
    if (this.data.view === "player") return this.startPlayback();
    this.go("player", this.id, this.data.episode.id);
  },
  tapEpisode(event) {
    const id = event.currentTarget.dataset.id;
    const position = this.episodes.findIndex(item => item.id === id);
    if (position < 0) return;
    if (this.data.view === "detail") {
      this.setData({ sheet: "" });
      return this.go("player", this.id, id);
    }
    if (position === this.position && this.session && !this.session.ended) return this.closeSheet();
    return this.startPlayback(position);
  },
  nextEpisode() {
    if (this.data.next) return this.startPlayback(this.position + 1);
  },

  showCategories() { this.setData({ sheet: "categories" }); },
  closeSheet() { this.setData({ sheet: "" }); },
  showEpisodes() { this.showGroup(Math.floor(this.position / groupSize)); },
  pickGroup(event) { this.showGroup(event.currentTarget.dataset.group); },
  sortEpisodes() {
    const reverse = !this.data.reverse;
    this.setData({ reverse });
    this.showGroup(reverse ? Math.floor((this.episodes.length - 1) / groupSize) : 0);
  },
  showGroup(group) {
    const count = this.episodes.length;
    const groups = [];
    for (let start = 0; start < count; start += groupSize) {
      groups.push({ id: start / groupSize, title: `${start + 1}–${Math.min(start + groupSize, count)}` });
    }
    const choices = this.episodes.slice(group * groupSize, (group + 1) * groupSize);
    if (this.data.reverse) {
      groups.reverse();
      choices.reverse();
    }
    this.setData({ sheet: "episodes", group, groups, choices });
  },

  // A new native node per source keeps delayed video events from updating a different episode.
  async startPlayback(position = this.position) {
    if (!this.active || !this.episodes?.[position]) return;
    this.releaseVideo();
    this.selectEpisode(position);
    const serial = this.streamId;
    const episode = this.data.episode;
    this.setData({ streams: [], preparing: true, playError: "" });
    try {
      const { url } = await this.client.play(this.id, episode.id);
      if (!this.active || serial !== this.streamId) return;
      if (!url) throw new Error("暂未获取到播放地址");
      const saved = this.shelf.history.find(row => row.id === this.id && row.episodeId === episode.id);
      const time = saved && !saved.ended ? saved.time : 0;
      this.session = { serial, episode, time, duration: episode.duration || saved?.duration || 0 };
      this.setData({ streams: [{ serial, url, time }], preparing: false });
    } catch (err) {
      if (this.active && serial === this.streamId) {
        this.setData({ preparing: false, playError: err.message || "获取播放地址失败" });
      }
    }
  },
  currentSession(event) {
    const session = this.session;
    return this.active && session && event.currentTarget.dataset.serial === session.serial ? session : null;
  },
  videoContext() {
    return wx.createVideoContext("cinema-" + this.session.serial, this);
  },
  onVideoPlay(event) {
    const session = this.currentSession(event);
    if (!session) return;
    if (session.ended) session.time = 0;
    session.ended = false;
    session.started = true;
    if (this.data.rate !== 1) this.videoContext().playbackRate(this.data.rate);
    this.storeProgress();
  },
  onVideoTime(event) {
    const session = this.currentSession(event);
    if (!session?.started || session.ended) return;
    const { currentTime, duration } = event.detail;
    if (Number.isFinite(duration) && duration > 0) session.duration = duration;
    if (Number.isFinite(currentTime) && currentTime >= 0) session.time = currentTime;
    if (Date.now() - session.lastWrite >= 5000) this.storeProgress();
  },
  onVideoPause(event) {
    if (this.currentSession(event)) this.storeProgress();
  },
  onVideoEnd(event) {
    const session = this.currentSession(event);
    if (!session) return;
    session.ended = true;
    if (session.duration) session.time = session.duration;
    this.storeProgress();
  },
  onVideoError(event) {
    if (!this.currentSession(event)) return;
    this.releaseVideo();
    this.setData({ streams: [], playError: "影片加载失败，请检查网络后重试" });
  },
  changeRate(event) {
    const rate = rates[event.detail.value];
    if (!rate || !this.session) return;
    this.videoContext().playbackRate(rate);
    this.setData({ rate, rateIndex: rates.indexOf(rate) });
    this.save({ rate });
  },
  storeProgress() {
    const session = this.session;
    if (!session?.started) return;
    session.lastWrite = Date.now();
    const latest = record(this.data.film, session);
    const history = [latest, ...this.shelf.history.filter(row => row.id !== latest.id)].slice(0, 60);
    this.save({ history });
  },
  releaseVideo() {
    this.streamId++;
    if (!this.session) return;
    this.storeProgress();
    const context = this.videoContext();
    this.session = null;
    context.pause();
    context.stop();
  },
}));
