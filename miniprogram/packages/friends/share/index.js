const { withTemplate } = require("../../../utils/template-host");
const { getAccessToken } = require("../../../utils/auth");
const { navigateTo } = require("../../../utils/page-entry");
const { request } = require("../../../utils/request");
const { API, chinaTime } = require("../../../utils/meetup-entry");
const { discoverPath } = require("../../../utils/discover-entries");
const { api, available } = require("../../../utils/friends");
const { gameList, recipient, takeDraft, placement, cardView, clientId } = require("../../../utils/friend-cards");
const { reason, person, toast } = require("../chat-common");

function recipients(contacts, groups) {
  const list = (contacts.friends || []).map(person).map(p => ({
    key: "p" + p.id, to: { peerId: p.id }, name: p.alias || p.name, desc: p.alias ? p.name : "好友",
    avatar: p.image, initial: p.initial,
  }));
  for (const group of groups.groups || []) {
    if (!group || group.closed || group.archived || !["owner", "admin", "member"].includes(group.role)) continue;
    list.push({ key: "g" + group.id, to: { groupId: group.id }, name: group.name, group: true,
      desc: (group.meetupId ? "组局群" : "群聊") + " · " + group.memberCount + " 人", initial: "群" });
  }
  return list;
}

const feature = game => game === "threeCard" ? "three-card" : game;
const empty = { loading: false, error: "", busy: false, rows: [], preview: null, recipient: "", selected: "", query: "" };
Page(withTemplate("friends.share", {
  data: { ...empty, flow: "", cardMode: false },
  onLoad(options) {
    this.account = getAccessToken();
    const draft = takeDraft(options.draft);
    this.card = draft?.card;
    this.flow = draft ? "send" : options.kind;
    this.target = draft ? draft.target : recipient(options);
    this.attempts = {};
  },
  onShow() {
    this.active = true;
    this.refresh();
  },
  onHide() { this.active = false; this.version++; },
  onAccessRevoked() {
    this.active = false;
    this.version++;
    this.entries = [];
    this.setData(empty);
  },
  redirectToAuth() { wx.redirectTo({ url: "/pages/auth/index?mode=login" }); },
  valid(seq) {
    return this.active && this.version === seq && this.account === getAccessToken() && this._tplRuntime?.live() && available();
  },
  async refresh() {
    const seq = this.version = (this.version || 0) + 1;
    const flow = this.flow;
    if (!this.valid(seq) || !this.card && (!this.target || !["game", "meetup", "meme"].includes(flow))) {
      return this.setData({ ...empty, error: "分享已失效，请返回原页面重新选择" });
    }
    this.setData({ ...empty, loading: true, flow, cardMode: !!this.card });
    try {
      const [contacts, groups] = await Promise.all([api("/contacts"), api("/groups")]);
      if (!this.valid(seq)) return;
      const all = recipients(contacts, groups);
      const first = this.target && all.find(p => this.target.groupId ? p.to.groupId === this.target.groupId : p.to.peerId === this.target.peerId);
      if (flow !== "send" && !first) return this.setData({ loading: false, error: "当前无法发给该会话，请检查好友或群成员关系" });
      let rows = all;
      if (flow === "game") {
        rows = gameList.filter(g => placement(feature(g.game))).map(g => ({ ...g, key: g.game, name: g.title }));
      } else if (flow === "meetup") {
        if (!placement("meetups")) return this.setData({ loading: false, error: "好友组局暂未开放" });
        const res = await request({ path: API, bearerToken: this.account });
        if (!this.valid(seq)) return;
        rows = (res.meetups || []).filter(m => m.status === "open" && m.members.some(p => p.id === m.selfId)
          && (m.waitlist || m.members.length < m.capacity)).map(m => ({
          key: m.id, name: m.title, image: "illustrations/meetup-entry.png",
          desc: chinaTime(m.startsAt).label + " · " + m.members.length + "/" + m.capacity + " 人" +
            (m.members.length >= m.capacity ? " · 候补" : ""),
        }));
      } else if (flow === "meme") {
        rows = placement("memes") ? [{ key: "memes", image: "illustrations/meme-entry.png", name: "打开表情包图库",
          desc: "在详情或配字页选择「发送到站内」" }] : [];
      }
      this.entries = rows;
      const selected = this.card ? first : null;
      this.setData({ rows, recipient: first?.name || "", loading: false, selected: selected?.key || "",
        preview: this.card ? cardView(this.card) : null });
    } catch (err) {
      if (this.valid(seq)) this.setData({ loading: false, error: reason(err) });
    }
  },
  search(event) {
    const query = event.detail.value;
    this.setData({ query, rows: this.entries.filter(x => (x.name + " " + x.desc).toLowerCase().includes(query.trim().toLowerCase())) });
  },
  create() {
    if (!this.valid(this.version) || this.flow !== "meetup" || !placement("meetups")) return;
    navigateTo(wx, { url: "/packages/meetups/create/index?from=discover" });
  },
  pick(event) {
    if (!this.valid(this.version) || this.data.busy) return;
    const key = event.currentTarget.dataset.key;
    const row = this.entries.find(r => r.key === key);
    if (!row) return;
    if (this.flow === "game" || this.flow === "meme") {
      if (!placement(feature(key))) return toast("该入口暂不可用");
      return navigateTo(wx, { url: discoverPath(key, true) + "?from=discover", fail: () => toast("打开失败，请重试") });
    }
    this.setData({ selected: key, recipient: this.card ? row.name : this.data.recipient });
  },
  async send() {
    const seq = this.version;
    if (!this.valid(seq) || this.data.busy) return;
    const row = this.entries.find(r => r.key === this.data.selected);
    if (!row) return;
    const target = this.card ? row.to : this.target;
    const card = this.card || { kind: "meetup", meetupId: row.key, text: row.name };
    if (!recipient(target) || !["meetup", "send"].includes(this.flow)) return;
    const id = this.attempts[row.key] || (this.attempts[row.key] = clientId());
    this.setData({ busy: true });
    try {
      await api("/messages", { ...target, ...card, clientId: id });
      if (!this.valid(seq)) return;
      const pages = getCurrentPages();
      const previous = pages[pages.length - 2];
      if (previous?._tplKey === "meetups.detail" && previous.data.panel === "share") previous.setData({ panel: "" });
      wx.navigateBack({ success: () => toast("已发送给" + this.data.recipient), fail: () => this.setData({ busy: false }) });
    } catch (err) {
      if (this.valid(seq)) {
        this.setData({ busy: false });
        toast(err.statusCode === 409 || err.code === "invalid_chat_card" ? "卡片已失效，请返回原页面确认" : reason(err));
      }
    }
  },
}));
