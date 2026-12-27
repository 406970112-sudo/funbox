const { withTemplate } = require("../../utils/template-host");
const { withPlacement } = require("../../utils/template-share");
const { createLibrary } = require("../../utils/media-library");
const { onSessionChange } = require("../../utils/auth");
const Player = require("./player");
const {
  RATES, MODES, storageKey, clock, chapter, summary, progress, recent, read, write,
} = require("./records");

const GROUP = 50;
const titles = { home: "听书", shelf: "我的书架", detail: "专辑详情", player: "正在播放" };
const sheets = { filter: "分类找书", range: "选择章节", queue: "播放列表", rate: "播放速度", timer: "定时暂停", skip: "跳过片头片尾" };
const tabs = { shelf: "已加入", favorites: "收藏章节", history: "最近听过" };
const toast = title => wx.showToast({ title, icon: "none" });
const dataset = event => event.currentTarget.dataset;

function decode(value) {
  try { return decodeURIComponent(value || ""); } catch { return value || ""; }
}

function navSize() {
  const status = wx.getWindowInfo?.()?.statusBarHeight || 20;
  const button = wx.getMenuButtonBoundingClientRect?.();
  const bar = button?.height ? button.height + 2 * (button.top - status) : 44;
  return { status, bar: Math.max(40, Math.min(bar, 60)) };
}

function initial() {
  return {
    view: "home", title: titles.home, sheet: "", sheetTitle: "",
    keyword: "", category: "", categories: [], books: [], loading: false, listError: "", hasMore: false, listTop: 0,
    shelfTab: "shelf", shelfBooks: [], latest: null, album: null, detailError: "", descriptionOpen: false,
    rows: [], group: 0, groups: [], reverse: false, saved: false, resumeText: "", directoryAnchor: "",
    now: null, state: "idle", episodeId: "", nowLabel: "", audioError: "", elapsed: "00:00", remaining: "--:--",
    position: 0, duration: 0, timerLabel: "", rate: 1, mode: MODES[0], queue: [], jump: "",
    favorite: false, playerSaved: false, head: 0, tail: 0,
  };
}

Page(withTemplate("media.listening", {
  data: {
    ...initial(), status: 20, bar: 44, tabs: Object.entries(tabs).map(([id, title]) => ({ id, title })),
    rates: RATES, minutes: [10, 20, 30, 45, 60, 90], counts: [1, 2, 3, 5],
  },

  onLoad(options = {}) {
    this.closed = false;
    this.library = createLibrary("books");
    this.options = options;
    this.listRequest = this.albumRequest = 0;
    this.setData(navSize());
    this.unsubscribe = onSessionChange(() => {
      if (this.owner !== storageKey()) this.clearOwner();
    });
  },

  onShow() {
    this.visible = true;
    if (this.owner !== storageKey()) this.clearOwner();
    if (!this.player) {
      this.owner = storageKey();
      this.records = read(this.owner);
      this.player = new Player(this.library, this.records, patch => {
        if (this.closed) return;
        this.setData(patch);
        if ("episodeId" in patch) {
          this.refreshFlags();
          if (patch.episodeId && this.data.sheet === "queue") this.updateQueue(Math.floor(this.player.index / GROUP));
        }
      }, record => this.saveProgress(record));
      const options = this.options || {};
      this.options = null;
      this.setData({ rate: this.records.rate, mode: this.records.mode, keyword: decode(options.keyword || options.q) });
      this.refreshShelf();
      if (Object.keys(tabs).includes(options.tab)) this.showShelf(options.tab);
      if (options.id) this.loadAlbum(decode(options.id), options.resume === "1", decode(options.episode));
    }
    if (this.reloadAlbum) this.loadAlbum(this.requestedId, false, this.requestedEpisode);
    if (!this.page || this.reloadList) return this.loadList();
  },

  onHide() {
    this.visible = false;
    this.reloadList = this.data.loading || !!this.searchTimer;
    this.reloadAlbum = !!this.detailPending;
    this.cancelRequests();
    this.player?.suspend();
  },

  onUnload() {
    this.closed = true;
    this.unsubscribe?.();
    this.clearOwner();
  },

  cancelRequests() {
    clearTimeout(this.searchTimer);
    this.searchTimer = null;
    this.listRequest++;
    this.albumRequest++;
    this.detailPending = false;
  },

  clearOwner() {
    this.cancelRequests();
    this.player?.close();
    this.player = this.records = this.album = null;
    this.owner = undefined;
    this.page = 0;
    this.listOffset = 0;
    this.focusedEpisode = this.requestedEpisode = this.requestedId = "";
    this.reloadAlbum = this.reloadList = this.warned = false;
    if (!this.closed) this.setData(initial());
  },

  persist() {
    if (!write(this.owner, this.records) && !this.warned && !this.closed) {
      this.warned = true;
      toast("暂时无法保存听书记录");
    }
  },

  saveProgress(record) {
    this.records.history = recent(this.records.history, record, row => row.book.id === record.book.id, 80);
    this.persist();
    if (!this.closed && this.data.view === "shelf") this.refreshShelf();
  },

  show(view) {
    this.setData({ view, title: titles[view], sheet: "", ...(view === "home" ? { listTop: this.listOffset || 0 } : {}) });
  },

  rememberList(event) {
    // Restore the position when the book list is mounted again, without
    // sending every scroll event back across the view bridge.
    if (this.data.view === "home" && this.page) this.listOffset = Math.max(0, event.detail.scrollTop);
  },

  back() {
    if (!this.player || this.data.tplReady === false) {
      return wx.navigateBack({ fail: () => wx.switchTab({ url: "/pages/discover/index" }) });
    }
    if (this.data.sheet) return this.closeSheet();
    if (this.data.view === "player") {
      this.setAlbum(this.player.album, this.player.index);
      return;
    }
    if (this.data.view === "detail") {
      this.albumRequest++;
      this.detailPending = false;
      if (this.parentView === "shelf") return this.showShelf(this.data.shelfTab);
    } else if (this.data.view === "home") {
      return wx.navigateBack({ fail: () => wx.switchTab({ url: "/pages/discover/index" }) });
    }
    this.refreshShelf();
    this.show("home");
  },

  async loadList(append = false) {
    const request = ++this.listRequest;
    this.reloadList = false;
    const page = append ? this.page + 1 : 1;
    const { keyword, category } = this.data;
    if (!append) this.page = this.listOffset = 0;
    this.setData({ loading: true, listError: "", ...(!append ? { books: [], hasMore: false, listTop: 0 } : {}) });
    try {
      const result = await this.library.list({ page, keyword: keyword.trim(), category });
      if (request !== this.listRequest) return;
      const books = append ? this.data.books.slice() : [];
      const ids = new Set(books.map(item => item.id));
      const oldLength = books.length;
      for (const book of result.items) {
        if (!book.id || ids.has(book.id)) continue;
        books.push(summary(book));
        ids.add(book.id);
      }
      this.page = page;
      const categories = result.categories?.length ? [...new Set(result.categories.filter(Boolean))] : this.data.categories;
      this.setData({ books, categories, loading: false, hasMore: !!result.hasMore && books.length > oldLength });
    } catch (error) {
      if (request === this.listRequest) this.setData({ loading: false, listError: error?.message || "书库加载失败" });
    }
  },

  more() {
    if (!this.data.loading && this.data.hasMore && !this.data.listError) return this.loadList(true);
  },

  retryList() { return this.loadList(this.data.books.length > 0); },

  changeSearch(event) {
    clearTimeout(this.searchTimer);
    ++this.listRequest;
    this.setData({ keyword: event.detail.value, category: "", loading: true, listError: "" });
    this.searchTimer = setTimeout(() => this.search(), 320);
  },

  search() {
    clearTimeout(this.searchTimer);
    this.searchTimer = null;
    return this.loadList();
  },

  resetSearch() {
    this.setData({ keyword: "", category: "" });
    return this.search();
  },

  setCategory(event) {
    this.setData({ keyword: "", category: dataset(event).category || "", sheet: "" });
    return this.search();
  },

  refreshShelf() {
    const { shelf, history, favorites } = this.records;
    const tab = this.data.shelfTab;
    const shelfBooks = tab === "shelf" ? shelf : (tab === "history" ? history : favorites).map(item => ({
      ...item.book, key: JSON.stringify([item.book.id, item.episode.id]),
      episodeId: item.episode.id, byline: chapter(item.episode),
      extent: tab === "history" ? "已听 " + clock(item.time) : "已收藏",
    }));
    this.setData({ latest: progress(history[0]), shelfBooks });
  },

  showShelf(tab) {
    this.setData({ shelfTab: tab });
    this.refreshShelf();
    this.show("shelf");
  },

  openShelf(event) { this.showShelf(dataset(event).tab || "shelf"); },

  openBook(event) {
    const { id, play, episode } = dataset(event);
    if (play && this.player.album?.id === id && (!episode || episode === this.player.episode.id)) {
      if (this.player.state === "playing") return this.player.toggle();
      this.openPlayer();
      if (!["loading", "buffering"].includes(this.player.state)) return this.togglePlay();
      return;
    }
    return this.loadAlbum(id, !!play, episode);
  },

  async loadAlbum(id, autoplay = false, episodeId = "") {
    const request = ++this.albumRequest;
    this.requestedId = id;
    this.requestedEpisode = episodeId;
    this.requestedPlay = autoplay;
    this.album = null;
    this.reloadAlbum = false;
    this.detailPending = true;
    if (["home", "shelf"].includes(this.data.view)) this.parentView = this.data.view;
    this.show("detail");
    this.setData({ album: null, detailError: "" });
    try {
      const book = await this.library.detail(id);
      if (request !== this.albumRequest) return;
      this.detailPending = false;
      const album = { ...book, count: book.episodes.length };
      const saved = this.records.history.find(item => item.book.id === id);
      const index = book.episodes.findIndex(ep => ep.id === (episodeId || saved?.episode.id));
      this.setAlbum(album, Math.max(index, 0), index >= 0 ? episodeId : "");
      if (episodeId && index < 0) return toast("该章节暂不可用，请重新选集");
      if (autoplay && album.count && this.visible) return this.start(album, Math.max(index, 0));
    } catch (error) {
      if (request !== this.albumRequest) return;
      this.detailPending = false;
      this.setData({ detailError: error?.message || "专辑加载失败" });
    }
  },

  retryDetail() { return this.loadAlbum(this.requestedId, this.requestedPlay, this.requestedEpisode); },

  setAlbum(book, index, episodeId = "") {
    this.album = book;
    this.focusedEpisode = episodeId;
    this.show("detail");
    this.setData({
      album: { ...summary(book), description: book.description || "", count: book.episodes.length },
      reverse: false, descriptionOpen: false, group: Math.floor(index / GROUP), directoryAnchor: "", detailError: "",
    });
    this.refreshFlags();
  },

  refreshFlags() {
    const { favorites, shelf, history } = this.records;
    const added = book => !!book && shelf.some(item => item.id === book.id);
    const liked = (book, episode) => !!book && favorites.some(item => item.book.id === book.id && item.episode.id === episode.id);
    const { album: current, episode } = this.player;
    const patch = { favorite: liked(current, episode), playerSaved: added(current) };
    if (this.album) {
      const saved = history.find(row => row.book.id === this.album.id);
      // Opening a saved chapter takes priority over the last playhead for the book.
      const active = current?.id === this.album.id ? episode?.id : "";
      const target = this.focusedEpisode || active || saved?.episode.id;
      const index = this.album.episodes.findIndex(ep => ep.id === target);
      this.resumeIndex = Math.max(index, 0);
      patch.resumeText = index < 0 ? "开始收听" :
        (target === saved?.episode.id || target === active ? "继续听第 " : "播放第 ") + this.album.episodes[index].index + " 集";
      patch.saved = added(this.album);
      Object.assign(patch, this.directory(this.album, this.data.group, this.data.reverse));
    }
    this.setData(patch);
  },

  toggleShelf() {
    const book = this.data.view === "player" ? this.player.album : this.album;
    const list = this.records.shelf;
    const index = list.findIndex(item => item.id === book.id);
    if (index < 0) {
      if (list.length >= 100) return toast("书架已满，请先移除一本");
      list.unshift(summary(book));
    } else list.splice(index, 1);
    this.persist();
    this.refreshFlags();
    toast(index < 0 ? "已加入书架" : "已从书架移除");
  },

  toggleFavorite(event) {
    const inPlayer = this.data.view === "player" || this.data.sheet === "queue" || dataset(event).mini;
    const book = inPlayer ? this.player.album : this.album;
    const episode = book.episodes[dataset(event).index ?? this.player.index];
    const list = this.records.favorites;
    const index = list.findIndex(item => item.book.id === book.id && item.episode.id === episode.id);
    if (index < 0) {
      if (list.length >= 150) return toast("收藏已满，请先取消一项");
      list.unshift({ book: summary(book), episode });
    } else list.splice(index, 1);
    this.persist();
    this.refreshFlags();
    if (this.data.view === "shelf" && this.data.shelfTab === "favorites") this.refreshShelf();
    if (this.data.sheet === "queue") this.updateQueue(this.data.queueGroup);
    toast(index < 0 ? "已收藏本集" : "已取消收藏");
  },

  expand() { this.setData({ descriptionOpen: !this.data.descriptionOpen }); },

  // Render at most one group of chapters. A full audiobook may have thousands.
  directory(book, group, reverse) {
    const { episodes } = book;
    const n = episodes.length;
    const groups = Array.from({ length: Math.ceil(n / GROUP) }, (_, i) => {
      const start = i * GROUP, end = Math.min(start + GROUP, n);
      return reverse ? (n - end + 1) + "–" + (n - start) : (start + 1) + "–" + end;
    });
    const liked = new Set(this.records.favorites.filter(item => item.book.id === book.id).map(item => item.episode.id));
    const start = group * GROUP;
    const rows = Array.from({ length: Math.min(n - start, GROUP) }, (_, i) => {
      const index = reverse ? n - start - i - 1 : start + i;
      const ep = episodes[index];
      return { id: ep.id, index, title: chapter(ep), length: ep.duration ? clock(ep.duration) : "", liked: liked.has(ep.id) };
    });
    return { groups, rows };
  },

  changeGroup(group, reverse) {
    const directoryAnchor = "directory-" + (reverse ? "r" : "f") + group;
    this.setData({ group, reverse, sheet: "", ...this.directory(this.album, group, reverse), directoryAnchor });
  },

  reverse() { this.changeGroup(0, !this.data.reverse); },

  chooseGroup(event) {
    const group = Number(dataset(event).group);
    this.changeGroup(group, this.data.reverse);
  },

  updateQueue(group) {
    const { rows, groups } = this.directory(this.player.album, group, false);
    this.setData({ queue: rows, queueGroups: groups, queueGroup: group });
  },

  chooseQueue(event) { this.updateQueue(Number(event.detail.value)); },

  setJump(event) { this.setData({ jump: event.detail.value }); },

  jump() {
    const book = this.data.sheet === "queue" ? this.player.album : this.album;
    const index = Number(this.data.jump) - 1;
    if (!/^\d+$/.test(this.data.jump) || !book.episodes[index]) {
      return toast("请输入 1 至 " + book.episodes.length + " 之间的集数");
    }
    return this.start(book, index);
  },

  chooseEpisode(event) {
    return this.start(this.data.sheet === "queue" ? this.player.album : this.album, Number(dataset(event).index));
  },

  resume() {
    return this.start(this.album, this.resumeIndex);
  },

  start(book, index) {
    const ep = book.episodes[index];
    if (!ep) return;
    const saved = this.records.history.find(row => row.book.id === book.id && row.episode.id === ep.id);
    this.openPlayer();
    if (this.player.album?.id === book.id && this.player.episode.id === ep.id) {
      if (!["playing", "loading", "buffering"].includes(this.player.state)) return this.player.toggle();
      return;
    }
    return this.player.select(book, index, saved?.time);
  },

  openPlayer() {
    // Tapping the mini player supersedes a pending request for another album.
    this.albumRequest++;
    this.detailPending = false;
    if (this.data.view === "home" || this.data.view === "shelf") this.parentView = this.data.view;
    this.show("player");
  },

  openMini() {
    this.openPlayer();
    if (this.player.state === "error") return this.togglePlay();
  },

  togglePlay() { return this.player.toggle(); },
  stop() { this.player.close(); this.refreshShelf(); },
  seek(event) { this.player.seek(Number(event.detail.value)); },
  rewind(event) { this.player.seek(this.player.position + Number(dataset(event).step)); },

  adjacent(event) {
    const index = this.player.index + Number(dataset(event).step);
    if (!this.player.album.episodes[index]) return toast(index < 0 ? "已经是第一集" : "已经是最后一集");
    return this.player.select(this.player.album, index);
  },

  openSheet(event) {
    const { sheet } = dataset(event);
    if (sheet === "queue") this.updateQueue(Math.floor(this.player.index / GROUP));
    if (sheet === "skip") this.setData({ head: this.player.skips.head, tail: this.player.skips.tail });
    this.setData({ sheet, sheetTitle: sheets[sheet], jump: "" });
  },

  closeSheet() { this.setData({ sheet: "" }); },
  noop() {},

  cycleMode() {
    this.records.mode = MODES[(MODES.indexOf(this.records.mode) + 1) % MODES.length];
    this.setData({ mode: this.records.mode });
    this.persist();
  },

  setRate(event) {
    const rate = Number(dataset(event).rate);
    if (RATES.includes(rate)) this.player.setRate(rate);
    this.persist();
    this.closeSheet();
  },

  setTimer(event) {
    const { minutes, count } = dataset(event);
    this.player.setTimer(Number(minutes) || 0, Number(count) || 0);
    this.closeSheet();
  },

  changeSkip(event) {
    this.setData({ [dataset(event).part]: Number(event.detail.value) });
  },

  saveSkip() {
    const { head, tail } = this.data;
    const id = this.player.album.id;
    this.records.skips = recent(this.records.skips, { id, head, tail }, item => item.id === id, 80);
    this.persist();
    this.closeSheet();
    toast("已保存本专辑设置");
  },

  onShareAppMessage() {
    const album = this.data.view === "player" ? this.player.album : this.data.view === "detail" ? this.album : null;
    const path = "/packages/listening/index" + (album ? "?id=" + encodeURIComponent(album.id) : "");
    return { title: album ? album.title : "听书", path: withPlacement(path, this._tplPlacement) };
  },
}));
