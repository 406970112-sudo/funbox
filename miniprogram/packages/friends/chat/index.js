const { withTemplate } = require("../../../utils/template-host");
const { getAccessToken } = require("../../../utils/auth");
const { api } = require("../../../utils/friends");
const { onFeatureSnapshot } = require("../../../utils/feature-entries");
const { openCard, choose, placement, gameList } = require("../../../utils/friend-cards");
const { target, uid, toast, person, query, common, reason, go, confirm } = require("../chat-common");
const { stickers, tools, privateTools, view, merge, savedStickers, captionStyles } = require("../chat-model");
const { walls, readWall } = require("../chat-wall");
const media = require("../chat-media");
const actions = require("../chat-actions");

const empty = () => ({
  rows: [], results: [], group: null, me: {}, title: "", friends: [], people: [], panel: "", drawer: "",
  draft: "", reply: null, recording: false, cancelling: false, playing: 0, busy: false, error: "", loaded: false,
  selected: [], selecting: false, photos: [], document: null, activity: null, focus: null, find: null, media: null,
  searchText: "", searchKind: "", choices: [], recipients: [], note: "", restored: "", query: "", shortlist: [],
  archive: false, voice: false, compact: false, more: false, anchor: "", playingId: "", picking: [], pending: 0,
  writing: "", options: [], chainEntry: "", caption: "", art: null, newCount: 0, recent: [], saved: [],
  wall: walls[0], admin: false, moreResults: false, highlight: 0, cursor: 0, multiple: false, photoCount: 0,
  transferCount: 0, destNames: "", failed: "", forwardable: false, revocable: false, starred: false,
  captionTop: "", captionBottom: "", captionSize: 30, captionStyle: "",
});

Page(withTemplate("friends.chat", {
  ...common, ...media, ...actions,
  data: { ...empty(), stickers, captionStyles, panelTitle: { menu: "消息操作", search: "查找聊天记录", mention: "提醒群成员", contact: "发送好友名片",
    sticker: "表情预览", photos: "发送图片", file: "发送文件", targets: "选择好友或群聊", forward: "确认转发", poll: "发起群投票", chain: "发起接龙", activity: "群活动" } },
  onLoad(options) {
    this.to = target(options);
    this.initialPanel = options.search ? "search" : options.panel;
    this.initialSearch = options.search || "";
    this.initialMessage = Number(options.messageId);
    this.initialKind = ["featured","files","activity"].includes(options.kind) ? options.kind : "";
    this.setData({ isGroup: !!this.to.groupId });
  },
  onShow() {
    const token = getAccessToken();
    if (this.owner !== token || !this.session) this.reset();
    this.owner = token;
    this.active = true;
    this.refreshContacts = true;
    this.stopTools?.();
    this.stopTools = onFeatureSnapshot(() => this.refreshTools());
    this.refreshTools();
    if (!token) return this.redirectToAuth();
    if (!Object.keys(this.to).length) return this.setData({ error: "没有指定聊天对象" });
    if (this.data.loaded) this.setData({ wall: readWall(this.data.me.id, this.to) });
    this.drainImages();
    this.load();
  },
  refreshTools() {
    const canMeet = !!placement("meetups");
    const canMeme = !!placement("memes");
    const canBattle = gameList.some(g => placement(g.game === "threeCard" ? "three-card" : g.game, ["discover"]));
    const all = this.to.groupId ? tools : privateTools;
    const visible = all.filter(t => (t.key !== "meetup" || canMeet) &&
      (t.key !== "game" || canBattle) && (t.key !== "meme" || canMeme));
    this.setData({ tools:visible, canMeme, canMeet });
  },
  onHide() {
    this.stopTools?.();
    this.stopTools = null;
    this.active = false;
    clearTimeout(this.timer);
    this.sequence++;
    this.cancelVoice();
    this.stopAudio();
    this.setData({ recording: false, cancelling: false, busy: false });
  },
  onUnload() { this.session = null; },
  onAccessRevoked() {
    this.stopTools?.();
    this.stopTools = null;
    this.active = false;
    this.owner = null;
    this.reset();
  },
  reset() {
    this.cancelVoice();
    this.stopAudio();
    clearTimeout(this.timer);
    if (this.session) {
      this.initialSearch = this.initialKind = this.initialPanel = "";
      this.initialMessage = 0;
    }
    this.prefix = "";
    this.session = {};
    this.sequence = 0;
    this.messages = [];
    this.searchResults = [];
    this.outbox = [];
    this.queue = Promise.resolve();
    this.files = Object.create(null);
    this.requested = new Set();
    this.imageQueue = [];
    this.workers = 0;
    this.downloads = Object.create(null);
    this.originals = {};
    this.tags = [];
    this.forward = null;
    this.historyRevision = 0;
    this.away = false;
    this.setData(empty());
  },
  async load() {
    clearTimeout(this.timer);
    const s = this.session, ticket = ++this.sequence, revision = this.historyRevision;
    const current = () => this.live(s) && ticket === this.sequence;
    try {
      const [book, result] = await Promise.all([
        !this.data.loaded || this.refreshContacts ? api("/contacts") : null,
        api("/messages?" + query({ ...this.to, limit: 50 })),
      ]);
      if (!current() || revision !== this.historyRevision) return;
      const first = !this.data.loaded;
      const friends = book ? (book.friends || []).map(person) : this.data.friends;
      const me = book ? person(book.me) : this.data.me;
      const thread = result.thread, group = thread.group || null;
      const peer = friends.find(p => p.id === this.to.peerId) || thread.peer;
      if (this.to.groupId && !group || !group && !peer) throw Error("聊天对象不存在");
      const people = group ? (group.members || []).map(person) : [me, person(peer)];
      const title = group ? group.name + " (" + group.memberCount + ")" : peer.alias || peer.name;
      const latest = result.messages || [], last = this.messages[this.messages.length - 1]?.id || 0;
      this.messages = result.hasMore ? merge(this.messages, latest) : latest;
      this.outbox = this.outbox.filter(item => !latest.some(m => m.senderId === me.id && m.clientId === item.clientId));
      const arrived = first ? [] : latest.filter(m => m.id > last && m.senderId !== me.id);
      const patch = { group, people, me, title, friends, loaded: true, error: "", more: result.hasMore && (first || this.data.more),
        archive: !!group?.archived || thread.writable === false, admin: ["owner", "admin"].includes(group?.role) };
      if (first) {
        this.prefix = "friend-chat-" + me.id;
        patch.wall = readWall(me.id, this.to);
        patch.draft = this.read("draft-" + query(this.to)) || "";
        patch.saved = savedStickers(this.read("saved"));
        patch.recent = savedStickers(this.read("recent"));
        patch.compact = !!group?.archived;
      }
      if (this.data.reply && !this.messages.some(m => m.id === this.data.reply.id && !m.revoked)) patch.reply = null;
      if (this.data.activity && !this.data.searchKind) {
        const m = this.messages.find(m => m.id === this.data.activity.id);
        if (!m || m.revoked) { patch.activity = null; patch.panel = ""; }
        else patch.activity = this.activityView(m, people, me);
      }
      this.refreshContacts = false;
      if (patch.archive && !this.data.archive) Object.assign(patch, { drawer: "", panel: "", voice: false });
      if (patch.archive && this.data.recording) this.cancelVoice();
      if (this.data.focus && this.data.panel === "menu" && !this.messages.some(m => m.id === this.data.focus.id && !m.revoked)) {
        patch.panel = "";
        patch.focus = null;
      }
      this.setData(patch);
      this.renderRows(first || (arrived.length && !this.away));
      if (arrived.length && this.away) this.setData({ newCount: this.data.newCount + arrived.length });
      if (thread.unread || arrived.length) this.action("read").catch(() => {});
      if (this.initialMessage) {
        const id = this.initialMessage;
        this.initialMessage = 0;
        this.locate({ currentTarget: { dataset: { id } } });
      } else if (this.initialPanel === "search") {
        this.initialPanel = "";
        this.openSearch(this.initialKind || "", this.initialSearch);
      }
    } catch (err) {
      if (!current()) return;
      if ([401,403,404].includes(err.statusCode)) {
        this.reset();
        if (err.statusCode === 401) return this.redirectToAuth();
      }
      this.setData({ error: reason(err) });
    } finally {
      if (current()) this.timer = setTimeout(() => this.load(), this.data.error ? 9000 : 4000);
    }
  },
  read(key) { try { return wx.getStorageSync(this.prefix + "-" + key); } catch { return null; } },
  store(key, value) {
    if (!this.prefix || this.owner !== getAccessToken()) return;
    try { wx.setStorageSync(this.prefix + "-" + key, value); } catch { /* Storage is optional. */ }
  },
  context() { return { ...this.data, files: this.files, originals: this.originals, messages: this.messages }; },
  renderRows(jump) {
    const ctx = this.context();
    const rows = [...this.messages, ...this.outbox].map((m, i, list) => view(m, ctx, list[i-1]));
    this.setData({ rows }, () => { if (jump) this.bottom(); });
    this.loadImages(rows);
  },
  bottom() {
    this.away = false;
    this.setData({ anchor: "", newCount: 0 }, () => this.setData({ anchor: "feedEnd" }));
  },
  scroll(e) { this.away = e.detail.scrollTop + (this.feedHeight || 450) < e.detail.scrollHeight - 56; },
  onReady() {
    this.createSelectorQuery().select("#feed").boundingClientRect(box => { if (box) this.feedHeight = box.height; }).exec();
  },
  previous() {
    if (!this.data.more) return;
    return this.run(async stamp => {
      const before = this.messages[0]?.id;
      const result = await api("/messages?" + query({ ...this.to, before, limit: 50 }));
      if (!this.live(stamp)) return;
      this.messages = merge(this.messages, result.messages || [], true);
      this.setData({ more: result.hasMore, anchor: "" });
      this.renderRows();
      this.setData({ anchor: "m" + before });
    });
  },
  settings() { go("group", this.to); },
  nearBottom() { this.away = false; if (this.data.newCount) this.setData({ newCount: 0 }); },
  toggleInfo() { this.setData({ compact: !this.data.compact }); },
  meetup() { openCard({ kind: "meetup", meetupId: this.data.group.meetupId }); },
  announcement() { wx.showModal({ title: "群公告", content: this.data.group.notice, showCancel: false }); },
  toggleDrawer(e) {
    const next = e.currentTarget.dataset.key;
    this.setData({ voice: false, drawer: this.data.drawer === next ? "" : next });
  },
  hideDrawer() { if (this.data.drawer) this.setData({ drawer: "" }); },
  toggleVoice() { this.setData({ voice: !this.data.voice, drawer: "" }); },
  tool(e) {
    this.hideDrawer();
    const { key } = e.currentTarget.dataset;
    if (key === "voice") return this.toggleVoice();
    if (key === "settings") return this.settings();
    if (key === "quick") {
      const itemList = ["你好呀，认识一下～","收到，没问题！","等我一下，马上到。","今晚有空吗？","再来一局？","我来组局，等我发邀请。"];
      const session = this.session;
      return wx.showActionSheet({ itemList, success: ({ tapIndex }) => {
        if (this.live(session) && itemList[tapIndex]) this.enqueue({ kind:"text", text:itemList[tapIndex] });
      } });
    }
    if (key === "image") return this.choosePhotos();
    if (key === "file") return this.chooseFile();
    if (key === "contact") return this.setData({ panel: "contact" });
    if (key === "poll" || key === "chain") return this.setData({ panel: key, writing: "", options: ["",""], multiple: false });
    choose(key, this.to);
  },
  saveDraft(draft) {
    this.setData({ draft });
    this.store("draft-" + query(this.to), draft);
  },
  type(e) {
    if (!this.live() || !this.data.loaded) return;
    const text = e.detail.value, cursor = e.detail.cursor;
    this.tags = this.tags.filter(t => text.includes(t.tag));
    const mention = this.to.groupId && text.length > this.data.draft.length && text[cursor - 1] === "@";
    this.saveDraft(text);
    if (mention) this.setData({ panel: "mention", cursor });
  },
  mention(e) {
    if (!this.to.groupId || this.data.archive) return;
    const { id } = e.currentTarget.dataset;
    const member = this.data.people.find(v => v.id === id);
    if (id === "all" ? !this.data.admin : !member || id === this.data.me.id) return;
    const tag = "@" + (id === "all" ? "所有人" : member.nickname || member.name);
    const text = this.data.draft;
    const pos = this.data.panel === "mention" ? this.data.cursor : text.length;
    const next = text.slice(0,pos).replace(/@$/, "") + tag + " " + text.slice(pos);
    if (next.length > 500) return toast("消息最多 500 字");
    this.tags = [...this.tags.filter(t => t.id !== id), { id, tag }];
    this.saveDraft(next);
    this.setData({ panel: "", drawer: "", voice: false });
  },
  unquote() { this.setData({ reply: null }); },
  send() {
    const text = this.data.draft.trim();
    if (!text) return;
    const mentions = this.tags.filter(t => text.includes(t.tag)).map(t => t.id);
    if (mentions.some(id => id === "all" ? !this.data.admin : !this.data.people.some(p => p.id === id))) return toast("群成员或权限有变化，请重新选择");
    if (this.enqueue({ kind: "text", text, mentions })) {
      this.tags = [];
      this.saveDraft("");
    }
  },
  enqueue(payload, path) {
    if (!this.live() || this.data.archive || !this.data.loaded) return false;
    const item = { ...payload, path: path || "", clientId: uid(), senderId: this.data.me.id,
      createdAt: Date.now(), pending: true, replyId: this.data.reply?.id || 0 };
    this.outbox.push(item);
    this.setData({ reply: null, panel: "" });
    this.submit(item);
    return true;
  },
  resend(e) {
    const item = this.outbox.find(m => m.clientId === e.currentTarget.dataset.key);
    if (item?.failed && !this.data.archive) this.submit(item);
  },
  submit(item) {
    const s = this.session;
    item.pending = true;
    item.failed = "";
    this.renderRows(true);
    const current = () => this.session === s && this.owner === getAccessToken() && this.outbox.includes(item);
    this.queue = this.queue.then(async () => {
      if (!current()) return;
      try {
        if (item.path && !item.mediaId) item.mediaId = await this.upload(item);
        if (!current()) return;
        const { path, senderId, createdAt, pending, failed, ...data } = item;
        const sent = await api("/messages", { ...this.to, ...data });
        if (!current()) return;
        this.outbox.splice(this.outbox.indexOf(item), 1);
        if (path) this.files[item.mediaId] = path;
        this.historyRevision++;
        this.messages = merge(this.messages, [sent], true);
      } catch (error) {
        if (!current()) return;
        item.failed = reason(error);
        item.pending = false;
      }
      if (this.live(s)) this.renderRows(true);
    });
  },
}));
