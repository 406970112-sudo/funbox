const { withTemplate } = require("../../../utils/template-host");
const { getAccessToken } = require("../../../utils/auth");
const { api } = require("../../../utils/friends");
const { chinaTime } = require("../../../utils/meetup-entry");
const { onFeatureSnapshot } = require("../../../utils/feature-entries");
const { drawScoreQRCode } = require("../../../utils/score-qr");
const { person, time } = require("../chat-common");
const { describe } = require("../chat-model");
const { contacts, reason, toast, query, go, scan, entry, link, confirm } = require("../contacts");

function empty() {
  return { tab: "messages", me: {}, loaded: false, busy: false, error: "", panel: "", search: "", found: [], matches: [], searching: false, searchError: "", groupCount: 0,
    friends: [], moods: [], regular: [], others: [], incoming: [], outgoing: [], blocked: [], invitations: [], appointments: [], inviteError:false, settings: {}, groups: [], rows: [],
    code: "", category: "", categories: [], unread: 0, status: "", connected: "", meetups: false, codeSize: 192,
    privacy: [{ key: "searchable", title: "允许通过好友码找到我" }, { key: "requests", title: "接收新的好友申请" },
      { key: "allowCard", title: "允许好友分享我的名片" }, { key: "allowCoplayer", title: "允许同场伙伴找到我" },
      { key: "showStatus", title: "好友可见我的状态" }, { key: "showMutual", title: "显示共同好友" },
      { key: "muted", title: "消息免打扰" }],
    audience:0, audiences:["全部好友","常约好友","仅自己"], statuses: ["今晚有空","三缺一，等你来","周末约饭","最近有点忙","暂时不约局"] };
}
const badge = n => n > 99 ? "99+" : n || "";
function groupInfo(group) {
  return { id: group.id, title: group.name, members: (group.members || []).slice(0,4).map(person),
    count: group.memberCount, tag: group.archived ? "已归档" : group.meetupId ? "组局群" : "", owner: group.role === "owner" };
}
function threadView(t, me, people, match = false) {
  const group = t.group && groupInfo(t.group);
  const peer = t.peerId && (people.get(t.peerId) || person(t.peer || { name:"好友" }));
  const to = t.peerId ? { peerId:t.peerId } : { groupId:t.groupId };
  const msg = t.last;
  let draft = "";
  if (!match) {
    try { draft = wx.getStorageSync("friend-chat-" + me.id + "-draft-" + query(to)) || ""; } catch { /* Optional storage */ }
  }
  const sender = group && msg?.senderId !== me.id && !msg?.revoked ? msg?.sender?.name : "";
  const summary = draft || (msg ? (sender ? sender + "：" : "") + describe(msg) : "开始聊天吧");
  return { ...to, key: query(to), peer, group, title: group ? group.title : peer.title,
    draft: !!draft, summary: String(summary).replace(/\s+/g, " ").slice(0,96), stamp: time(t.updatedAt || msg?.createdAt),
    pinned: t.pinned, muted: t.muted, unread: badge(t.unread), messageId: match ? msg?.id : 0,
    mention: !draft && t.unread && !msg?.revoked && (msg?.mentions?.includes(me.id) || msg?.mentions?.includes("all")) };
}

Page(withTemplate("friends.index", {
  ...contacts,
  data: empty(),
  onLoad(opts) {
    this.first = opts.tab;
    this.ticket = 0;
  },
  resetView() {
    this.book = null;
    this.people = null;
    this.allGroups = this.threads = [];
    this.serial = this.searchSerial = 0;
    this.setData(empty());
  },
  onShow() {
    if (this.owner !== getAccessToken()) this.resetView();
    this.owner = getAccessToken();
    this.ticket++;
    this.stopLinks?.();
    this.stopLinks = onFeatureSnapshot(() => {
      if (!this._tplRunning) return;
      const meetups = entry("meetups");
      if (meetups !== this.data.meetups) {
        this.setData({ meetups, appointments:[], inviteError:false });
        if (meetups) this.loadInvites();
      }
    });
    if (["friends","groups","messages"].includes(this.first)) this.setData({ tab: this.first });
    if (["requests","add","settings","card"].includes(this.first)) this.setData({ panel:this.first });
    this.first = "";
    this.reload();
  },
  onHide() {
    this.stopLinks?.();
    this.stopLinks = null;
    contacts.onHide.call(this);
  },
  async onPullDownRefresh() {
    try { await this.reload(); } finally { wx.stopPullDownRefresh(); }
  },
  async reload(quiet = false) {
    const stamp = this.ticket, serial = ++this.serial;
    clearTimeout(this.timer);
    const valid = () => this.live(stamp) && serial === this.serial;
    try {
      const contactsDue = !quiet || !this.book || Date.now() >= this.nextBook;
      const [book, data, groups] = await Promise.all([
        contactsDue ? api("/contacts") : this.book,
        api("/threads"), this.data.tab === "groups" ? api("/groups") : null,
      ]);
      if (!valid()) return;
      if (contactsDue) this.nextBook = Date.now() + 10000;
      this.book = book;
      this.people = new Map(book.friends.map(p => [p.id, person(p)]));
      this.threads = data.threads.map(t => threadView(t,book.me,this.people));
      this.allGroups = (groups?.groups || data.threads.map(t => t.group).filter(Boolean)).map(groupInfo);
      const categories = Array.from(new Set(book.friends.map(p => p.category).filter(Boolean)));
      const category = categories.includes(this.data.category) ? this.data.category : "";
      const patch = { me: person(book.me), groupCount:groups?.groups?.length ?? data.groupCount ?? this.allGroups.length, loaded:true, error:"", unread:badge(data.unread), settings:book.settings,
        friends:Array.from(this.people.values()), moods:Array.from(this.people.values()).filter(p => p.status), categories, category,
        incoming: book.incoming.map(person), outgoing: book.outgoing.map(person), blocked: book.blocked.map(person),
        invitations: (data.invitations || []).map(groupInfo), meetups:entry("meetups") };
      if (!this.data.loaded && this.data.panel === "card") this.showQR(book.me.code);
      this.refreshRows(patch);
      if (patch.meetups && contactsDue) this.loadInvites();
      if (this.data.search && !quiet) this.findMessages();
    } catch (err) {
      if (!valid()) return;
      if ([401,403,503].includes(err.statusCode)) this.resetView();
      this.setData({ error:reason(err) });
    } finally {
      if (valid()) {
        this.timer = setTimeout(() => {
          if (this.live(stamp)) this.reload(!this.data.error);
        }, this.data.error ? 9000 : this.data.tab === "messages" ? 4500 : 10000);
      }
    }
  },
  async loadInvites() {
    if (!entry("meetups")) return;
    const id = this.invitesRead = (this.invitesRead || 0) + 1, ticket = this.ticket;
    const active = () => this.live(ticket) && id === this.invitesRead && entry("meetups");
    try {
      const data = await api("/invitations");
      if (!active()) return;
      this.setData({ appointments:data.invitations.map(m => ({ ...m, when:chinaTime(m.startsAt * 1000).label })), inviteError:false });
    } catch (err) {
      if (active()) this.setData({ appointments:[], inviteError:true });
    }
  },
  viewInvite(e) {
    if (entry("meetups")) link("/packages/meetups/detail/index?from=discover&id=" + encodeURIComponent(e.currentTarget.dataset.id));
  },
  async decline(e) {
    const stamp = this.ticket, id = e.currentTarget.dataset.id;
    if (!await confirm("忽略这次邀请？","仅从待处理列表移除，仍可从聊天记录查看。","忽略") || !this.live(stamp)) return;
    try {
      await api("/invitations",{ id });
      if (this.live(stamp)) this.loadInvites();
    } catch (error) { if (this.live(stamp)) toast(reason(error)); }
  },
  refreshRows(patch = {}) {
    const d = { ...this.data, ...patch }, q = d.search.trim().toLowerCase();
    const has = value => (value || "").toLowerCase().includes(q);
    const people = d.friends.filter(p => (!q || has(p.name) || has(p.alias) || has(p.category)) &&
      (d.tab !== "friends" || !d.category || d.category === p.category));
    const rows = (this.threads || []).filter(t => !q || has(t.title) || has(t.peer?.name) || has(t.summary));
    const groups = (this.allGroups || []).filter(g => has(g.title));
    const regular = people.filter(p => p.favorite);
    this.setData({ ...patch, rows, groups, regular, others:people.filter(p => !p.favorite), matches:q ? people : [] });
  },
  tab(e) { this.switchTab(e.currentTarget.dataset.tab); },
  switchTab(tab) {
    if (this.data.tab === tab) return;
    clearTimeout(this.searchTimer);
    this.searchSerial++;
    this.refreshRows({ tab, search:"", category:"", found:[], searching:false, searchError:"" });
    wx.pageScrollTo?.({ scrollTop:0, duration:0 });
    this.reload();
  },
  search(e) {
    const search = e.detail.value;
    this.refreshRows({ search, found:[], searchError:"", searching:false });
    this.findMessages();
  },
  resetSearch() { this.search({ detail:{ value:"" } }); },
  findMessages() {
    const q = this.data.search.trim(), stamp = this.ticket, id = ++this.searchSerial;
    clearTimeout(this.searchTimer);
    if (!q || this.data.tab !== "messages" || !this.book) return;
    this.setData({ searching:true, searchError:"" });
    this.searchTimer = setTimeout(async () => {
      try {
        const data = await api("/search?q=" + encodeURIComponent(q));
        if (id === this.searchSerial && this.live(stamp)) this.setData({ searching:false,
          found:data.threads.map(row => threadView(row,this.book.me,this.people,true)) });
      } catch(err) {
        if (id === this.searchSerial && this.live(stamp)) this.setData({ searching:false, searchError:reason(err) });
      }
    },350);
  },
  open(e) {
    const { peer, group, mid } = e.currentTarget.dataset;
    const to = group ? { groupId:group } : { peerId:peer };
    if (mid) Object.assign(to, { messageId:mid, search:this.data.search.trim() });
    go("chat",to);
  },
  async threadMenu(e) {
    const t = this.data.rows[e.currentTarget.dataset.i], stamp = this.ticket;
    if (!t || this.data.busy) return;
    const to = t.peerId ? { peerId:t.peerId } : { groupId:t.groupId };
    const choices = [[t.pinned ? "取消置顶" : "置顶聊天","pin",!t.pinned],
      [t.muted ? "接收消息提醒" : "消息免打扰","mute",!t.muted],
      [t.unread ? "标为已读" : "标为未读",t.unread ? "read" : "unread"],["移出消息列表","hide"]];
    wx.showActionSheet({ itemList:choices.map(c => c[0]), success: async ({ tapIndex }) => {
      if (!this.live(stamp)) return;
      const [,action,enabled] = choices[tapIndex];
      try {
        await api("/messages/action", { ...to, action, enabled });
        if (this.live(stamp)) this.reload();
      } catch(err) { if (this.live(stamp)) toast(reason(err)); }
    } });
  },
  panel(e) {
    const { name, id } = e.currentTarget.dataset;
    if (name === "newGroup") { this.close(); return go("group"); }
    if (name === "group") return go("group",{ groupId:id });
    if (name === "scan") { this.close(); return scan(); }
    if (name === "meetups") { this.close(); return link("/packages/meetups/list/index?from=discover"); }
    if (name === "invitations") this.loadInvites();
    if (name === "card" && !this.data.settings.searchable) return toast("请先在好友设置中开启好友码");
    const { settings } = this.data;
    this.setData({ panel:name, status:settings.status || "", audience:!settings.showStatus ? 2 : settings.statusFavorites ? 1 : 0, code:"", connected:"" }, () => {
      if (name === "card") this.showQR(this.data.me.code);
    });
  },
  showQR(code) {
    wx.nextTick(() => {
      if (this._tplRunning && this.data.panel === "card") drawScoreQRCode(this,"friend-qr","funbox:friend:" + code,this.data.codeSize);
    });
  },
  copy() { wx.setClipboardData({ data:this.data.me.code }); },
  lookup() {
    const code = this.data.code.trim();
    if (!/^\d{6}$/.test(code)) return toast("请输入 6 位好友码");
    if (code === this.data.me.code) return toast("这是你自己的好友码");
    this.close();
    go("person",{ code });
  },
  onShareAppMessage() {
    return this.data.settings.searchable && this.data.me.code ?
      { title:"我是" + this.data.me.name + "，加我为好友", path:"/packages/friends/person/index?code=" + this.data.me.code + "&from=profile" } :
      { title:"好友与消息", path:"/packages/friends/index/index?from=profile" };
  },
  filter(e) {
    this.switchTab("friends");
    this.refreshRows({ category:e.currentTarget.dataset.name || "", panel:"" });
  },
  arrange(e) {
    const category = e.currentTarget.dataset.name, stamp = this.ticket;
    if (!category || this.data.busy) return;
    wx.showActionSheet({ itemList:["重命名分组","删除分组"], success:async ({ tapIndex }) => {
      if (!this.live(stamp)) return;
      if (tapIndex === 1) {
        if (await confirm("删除「" + category + "」？", "好友将移回未分组，好友关系和备注保留。","删除",true) && this.live(stamp)) {
          this.change({ action:"category", category, newCategory:"" }, "已删除分组");
        }
        return;
      }
      wx.showModal({ title:"重命名分组", editable:true, content:category, placeholderText:"请填写 1～12 个字",
        success:res => {
          if (!res.confirm || !this.live(stamp)) return;
          const newCategory = (res.content || "").trim();
          if (newCategory === category) return;
          if (!newCategory || Array.from(newCategory).length > 12) return toast("请填写 1～12 个字");
          if (this.data.categories.includes(newCategory)) return toast("该分组已存在");
          this.change({ action:"category", category, newCategory }, "已重命名", () => {
            if (this.data.category === category) this.setData({ category:newCategory });
          });
        } });
    } });
  },
  async unblock(e) {
    const stamp = this.ticket;
    if (await confirm("移出黑名单？","移出后需要重新申请好友。","移出") && this.live(stamp)) {
      this.change({ action:"unblock", peerId:e.currentTarget.dataset.id },"已移出黑名单");
    }
  },
  chooseStatus(e) { this.setData({ status:e.currentTarget.dataset.value }); },
  setAudience(e) { this.setData({ audience:Number(e.currentTarget.dataset.i) }); },
  saveStatus() {
    const { audience, settings, status } = this.data;
    this.change({ action:"settings", settings:{ ...settings, status:status.trim(), publishStatus:true,
      showStatus:audience !== 2, statusFavorites:audience === 1 } }, status.trim() ? "状态已更新" : "状态已结束",
      () => this.setData({ panel:"" }));
  },
  async toggle(e) {
    const key = e.currentTarget.dataset.key;
    const stamp = this.ticket;
    if (key === "autoAccept" && e.detail.value) {
      const ok = await confirm("自动通过新申请？","此后来自小程序的新申请将直接成为好友，可以向你发消息。已有申请仍需你处理。","开启");
      if (!this.live(stamp)) return;
      if (!ok || !this.data.settings.requests) return this.setData({ settings:{ ...this.data.settings } });
    }
    const previous = this.data.settings;
    return this.change({ action:"settings",settings:{ ...previous,[key]:e.detail.value } }, "设置已保存")
      .then(() => { if (this.data.settings === previous) this.setData({ settings:{ ...previous } }); });
  },
  retry() { this.reload(); },
}));
