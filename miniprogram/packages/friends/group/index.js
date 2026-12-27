const { withTemplate } = require("../../../utils/template-host");
const { withPlacement } = require("../../../utils/template-share");
const { getAccessToken } = require("../../../utils/auth");
const { api } = require("../../../utils/friends");
const { openCard } = require("../../../utils/friend-cards");
const { drawScoreQRCode } = require("../../../utils/score-qr");
const { report, entry } = require("../contacts");
const { walls, readWall, saveWall } = require("../chat-wall");
const { common, uid, query, target, reason, root, toast, person, go, confirm } = require("../chat-common");

const base = () => ({
  group: null, me: {}, people: [], selected: [], busy: false, loaded: false, error: "", panel: "", thread: {},
  peer: null, activeMember: false, admin: false, owner: false, member: null, picked: 0, search: "", value: "", notice: "", name: "",
  pending: [], invited: [], removed: [], nickname: "", isMeetup: false, canInvite: false, canShare: false,
  candidates: [], canReport: false, expired: false, until: "", wall: walls[0], preview: walls[0],
});
const member = group => ["member","admin","owner"].includes(group?.role);
const exit = () => wx.redirectTo({ url: root + "index/index" });
const labels = { name: "群聊名称", notice: "群公告", nickname: "我在群里的昵称", invite: "邀请好友", requests: "邀请与申请", qr: "群二维码", roles: "群管理", member: "成员资料", wall: "聊天背景" };
const confirmations = {
  dissolve: ["解散群聊？","所有成员都将无法再进入此群，此操作无法撤销。","解散"],
  permanent: ["转为长期群？","转为长期群后，进退群不再跟随组局报名变化。","确认转换"],
  leave: ["退出群聊？","退出后不再收到消息，重新入群只能看到之后的消息。","退出"],
  reset: ["重置群二维码？","原群二维码与邀请链接会立即失效。","重置"],
  remove: ["将此成员移出群聊？","解除限制后才可重新加入。","移除"],
  transfer: ["转让群主？","转让后你将成为普通成员。","转让"],
};
Page(withTemplate("friends.group", {
  ...common,
  data: { ...base(), labels, walls, days: [1,3,7] },
  onLoad(options) {
    this.token = options.token || "";
    this.to = target(options);
    this.pick = options.pick || "";
    this.lookup = this.token ? { token: this.token } : options.meetupId ? { meetupId: options.meetupId } : this.to;
    this.setData({ creating: !Object.keys(this.lookup).length, direct: !!this.to.peerId });
  },
  onShow() {
    if (this.owner !== getAccessToken() || !this.session) this.reset();
    this.owner = getAccessToken();
    this.active = true;
    if (!this.owner) return this.redirectToAuth();
    this.load();
  },
  reset() {
    if (this.session) this.pick = "";
    this.session = {};
    this.sequence = 0;
    this.contacts = [];
    this.selected = [];
    this.createKey = this.creationId = "";
    this.setData(base());
  },
  onAccessRevoked() { this.active = false; this.owner = null; this.reset(); },
  onHide() { this.active = false; this.sequence++; this.setData({ busy: false }); },
  async onPullDownRefresh() { try { await this.load(); } finally { wx.stopPullDownRefresh(); } },
  async load() {
    const s = this.session, ticket = ++this.sequence;
    const valid = () => this.live(s) && this.sequence === ticket;
    try {
      const [book, group] = await Promise.all([api("/contacts"), this.data.creating || this.data.direct ? null : api("/groups?" + query(this.lookup))]);
      if (!valid()) return;
      const me = person(book.me);
      this.contacts = (book.friends || []).map(person);
      let peer = this.contacts.find(p => p.id === this.to.peerId);
      let thread = {};
      if (group) this.to = { groupId: group.id };
      if (member(group) || this.data.direct) {
        thread = (await api("/messages?" + query({ ...this.to, limit: 1 }))).thread;
        if (!valid()) return;
        if (!peer && thread.peer) peer = person(thread.peer);
      }
      const people = (group?.members || []).map(person);
      const admin = ["admin","owner"].includes(group?.role), isMeetup = !!group?.meetupId && !group.permanent;
      const canInvite = member(group) && !group.archived && !group.ended && (admin || !group.onlyAdminInvite);
      const patch = {
        me, thread, group, peer: peer || null, people, loaded: true, error: "", activeMember: member(group), admin,
        owner: group?.role === "owner", isMeetup, canInvite: canInvite && !isMeetup, canShare: canInvite && !!group.token,
        canReport: entry("feedback", "profile") && !!(group || peer),
        wall: member(group) || peer ? readWall(me.id, this.to) : walls[0],
        nickname: people.find(p => p.id === me.id)?.nickname || "",
        pending: (group?.pending || []).map(person), invited: (group?.invited || []).map(person), removed: (group?.removed || []).map(person),
      };
      if (this.data.creating) {
        patch.people = this.filter(this.data.search, this.data.loaded ? this.selected || [] : [this.pick]);
        patch.picked = patch.people.filter(p => p.checked).length;
        this.selected = patch.people.filter(p => p.checked).map(p => p.id);
      } else patch.panel = "";
      this.setData(patch);
      wx.setNavigationBarTitle({ title: peer ? "聊天设置" : this.data.creating ? "发起群聊" : member(group) ? "群聊设置" : "群聊邀请" });
    } catch (err) {
      if (!valid()) return;
      if ([401,403,404].includes(err.statusCode)) this.reset();
      this.setData({ error: reason(err) });
    }
  },
  filter(search, selected = []) {
    const exclude = this.data.creating ? [] : [...this.data.people, ...this.data.invited, ...this.data.pending, ...this.data.removed].map(p => p.id);
    return this.contacts.filter(f => !exclude.includes(f.id)).map(p => ({ ...p,
      checked: selected.includes(p.id), matches: (p.title + p.name).toLowerCase().includes(search.trim().toLowerCase()) }));
  },
  filterFriends(e) {
    const search = e.detail.value;
    this.setData({ search, candidates: this.filter(search, this.selected), ...(this.data.creating ? { people: this.filter(search, this.selected) } : {}) });
  },
  toggle(e) {
    const id = e.currentTarget.dataset.id, ids = this.selected || [];
    this.selected = ids.includes(id) ? ids.filter(i => i !== id) : [...ids, id];
    this.setData({ picked: this.selected.length, [this.data.creating ? "people" : "candidates"]: this.filter(this.data.search, this.selected) });
  },
  invite() {
    this.selected = [];
    this.setData({ panel: "invite", search: "", picked: 0, candidates: this.filter("") });
  },
  create() {
    const memberIds = this.selected.slice(), name = this.data.name.trim();
    if (!memberIds.length) return toast("请先选择好友");
    if (!this.data.creating) return this.change("invite", { memberIds });
    const key = JSON.stringify({ memberIds, name });
    if (this.createKey !== key) { this.createKey = key; this.creationId = uid(); }
    this.change("create", { name, memberIds, clientId: this.creationId });
  },
  change(action, fields = {}) {
    return this.run(async s => {
      const data = await api("/groups", { ...this.to, action, ...fields });
      if (!this.live(s)) return;
      if (["decline","leave","dissolve"].includes(action)) return exit();
      if (action === "create" || action === "join" && member(data)) {
        return wx.redirectTo({ url: root + "chat/index?groupId=" + encodeURIComponent(data.id) });
      }
      this.setData({ panel: "" });
      toast(action === "invite" ? "已邀请，等待好友确认" : action === "join" ? "申请已提交" : "已更新");
      await this.load();
    });
  },
  async command(e) {
    const s = this.session;
    const { key, id, enabled, days } = e.currentTarget.dataset;
    const dialog = confirmations[key];
    if (dialog && !await confirm(dialog[0], dialog[1] + (key === "leave" && this.data.isMeetup ? "组局报名继续保留。" : ""), dialog[2], ["leave","dissolve","remove"].includes(key))) return;
    if (key === "archive" && !await confirm(enabled ? "归档群聊？" : "恢复群聊？", enabled ? "所有成员将暂时只能查看记录。" : "成员可继续发送消息。", "确认")) return;
    if (this.live(s)) this.change(key, { peerId: id, enabled, days, ...(key === "join" ? { token: this.token } : {}) });
  },
  show(e) {
    const { key, id } = e.currentTarget.dataset;
    if (key === "wall") return this.setData({ panel: key, preview: this.data.wall });
    if (key === "invite") return this.invite();
    if (key === "member") {
      const person = this.data.people.find(i => i.id === id);
      if (id === this.data.me.id) return this.edit("nickname");
      return this.setData({ panel: key, member: person });
    }
    if (["notice","nickname","name"].includes(key)) return this.edit(key);
    this.setData({ panel: key });
  },
  previewWall(e) {
    const preview = walls.find(w => w.id === e.currentTarget.dataset.id);
    if (preview) this.setData({ preview });
  },
  applyWall() {
    const { me, preview, panel } = this.data;
    if (!this.live() || !me.id || panel !== "wall") return;
    try { saveWall(me.id, this.to, preview); }
    catch { return toast("本机存储不可用，请稍后重试"); }
    this.setData({ panel: "", wall: preview });
    toast(preview.id === "default" ? "已恢复默认背景" : "聊天背景已设置");
  },
  reportChat() {
    if (!this.live() || !this.data.canReport) return;
    if (this.data.group) report({ groupId: this.data.group.id });
    else if (this.data.peer) report({ peerId: this.data.peer.id });
  },
  edit(key) {
    const value = key === "nickname" ? this.data.nickname : this.data.group[key];
    if (this.data.group.archived || (key !== "nickname" && !this.data.admin)) return wx.showModal({ title: labels[key], content: value || "暂未设置", showCancel: false });
    this.setData({ panel: key, value });
  },
  save() {
    const { panel, value } = this.data;
    if (panel === "name" && !value.trim()) return toast("请输入群聊名称");
    if (panel === "nickname") return this.change("nickname", { text: value.trim() });
    this.change("update", { [panel]: value.trim() });
  },
  permission(e) { this.change("update", { [e.currentTarget.dataset.key]: e.detail.value }); },
  threadSetting(e) {
    this.run(async s => {
      const key = e.currentTarget.dataset.key;
      await this.action(key, { enabled: e.detail.value });
      if (this.live(s)) this.setData({ ["thread." + (key === "pin" ? "pinned" : "muted")]: e.detail.value });
    });
  },
  async clear() {
    const stamp = this.session;
    const extra = this.data.group ? "群精华、文件和活动仍可从群聊设置访问。" : "";
    if (!await confirm("清空聊天记录？","只清空你自己的聊天记录，无法恢复。" + extra,"清空",true)) return;
    if (!this.live(stamp)) return;
    this.run(async s => {
      await this.action("clear");
      if (this.live(s)) {
        for (const page of getCurrentPages()) {
          if (page._tplKey === "friends.chat" && query(page.to) === query(this.to)) page.reset();
        }
        toast("已清空聊天记录");
      }
    });
  },
  newGroup() { go("group", { pick: this.to.peerId }); },
  search(e) { go("chat", { ...this.to, panel: "search", kind: e.currentTarget.dataset.kind || "" }); },
  enter() {
    const stack = getCurrentPages(), prior = stack[stack.length-2];
    if (prior?._tplKey === "friends.chat" && query(prior.to) === query(this.to)) return wx.navigateBack();
    go("chat", this.to);
  },
  meetup() { openCard({ kind: "meetup", meetupId: this.data.group.meetupId }); },
  link() { return withPlacement(root + "group/index?token=" + encodeURIComponent(this.data.group.token), this._tplPlacement); },
  qr() {
    const group = this.data.group;
    if (!group.token) return;
    const expired = Date.now() >= group.expiresAt;
    this.setData({ panel: "qr", expired, until: new Date(group.expiresAt).toLocaleDateString() }, () => {
      if (!expired) drawScoreQRCode(this, "groupQR", this.link(), 226);
    });
  },
  copy() { wx.setClipboardData({ data: this.link() }); },
  onShareAppMessage() {
    const group = this.data.group;
    if (this.data.canShare && group?.token && Date.now() < group.expiresAt) return { title: "邀请你加入「" + group.name + "」", path: this.link() };
    return { title: "好友与消息", path: root + "index/index" };
  },
}));
