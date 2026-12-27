const { withTemplate } = require("../../../utils/template-host");
const { getAccessToken } = require("../../../utils/auth");
const { api } = require("../../../utils/friends");
const { onFeatureSnapshot } = require("../../../utils/feature-entries");
const { choose, gameList, placement } = require("../../../utils/friend-cards");
const { contacts, report, reason, person, link, entry, go, confirm } = require("../contacts");

const empty = () => ({ info:null, mutual:[], records:[], error:"", panel:"", busy:false, favorite:false, hideStatus:false, canReport:false,
  alias:"", category:"", greeting:"", canHistory:false, historyError:false, historyReady:false, battle:false, meetups:false });
const games = { mahjong:"麻将记分", generic:"通用记分", zhajinhua:"炸金花记分", threeCard:"炸金花", "three-card":"炸金花", gomoku:"五子棋", xiangqi:"中国象棋", holdem:"德州扑克", sichuan:"四川麻将", sangong:"比三公" };
function records(data) {
  return [...(data.games || []), ...(data.rooms || [])].map(r => {
    const stamp = r.finishedAt > 1e11 ? r.finishedAt : r.finishedAt * 1000;
    const date = new Date(stamp);
    return { stamp, key:(r.outcome ? "g" : "r") + r.id, type:games[r.gameType] || "好友对战",
      title:r.title || games[r.gameType] || "好友对战", result:({ win:"胜", loss:"负", draw:"和" })[r.outcome] || "已结算",
      when:date.getMonth()+1 + "月" + date.getDate() + "日", detail:r.reason || "" };
  }).sort((a,b) => b.stamp-a.stamp);
}
Page(withTemplate("friends.person", {
  ...contacts,
  data:empty(),
  onLoad(options) {
    this.ticket = this.serial = 0;
    this.lookup = options.code ? "code=" + encodeURIComponent(options.code) : "id=" + encodeURIComponent(options.id || "");
  },
  resetView() { this.setData(empty()); },
  onShow() {
    if (this.owner !== getAccessToken()) this.resetView();
    this.owner = getAccessToken();
    this.ticket++;
    this.stopAccess?.();
    this.stopAccess = onFeatureSnapshot(() => { if (this._tplRunning) this.features(); });
    this.reload();
  },
  onHide() {
    this.stopAccess?.();
    this.stopAccess = null;
    contacts.onHide.call(this);
  },
  onPullDownRefresh() { return this.reload().finally(() => wx.stopPullDownRefresh()); },
  features() {
    const canHistory = this.data.info?.relation === "friend" && entry("gameHistory","profile");
    const battle = gameList.some(g => placement(g.game === "threeCard" ? "three-card" : g.game));
    this.setData({ meetups:entry("meetups"), canReport:entry("feedback","profile"), battle, canHistory,
      ...(!canHistory ? { records:[], historyReady:false, historyError:false } : {}) });
  },
  async reload() {
    const n = this.ticket, serial = ++this.serial;
    try {
      const p = await api("/person?" + this.lookup);
      if (!this.live(n) || serial !== this.serial) return;
      this.lookup = "id=" + encodeURIComponent(p.id);
      this.setData({ info:person(p), mutual:(p.mutual || []).map(person), error:"" });
      this.features();
      if (this.data.canHistory) this.history();
    } catch(err) {
      if (this.live(n) && serial === this.serial) this.setData({ ...empty(),error:err.statusCode === 404 ? "没有找到该用户，好友码可能已关闭" : reason(err) });
    }
  },
  async history() {
    const stamp = this.ticket, serial = this.serial;
    if (!this.data.canHistory) return;
    const valid = () => this.live(stamp) && serial === this.serial && this.data.canHistory;
    this.setData({ historyError:false });
    try {
      const result = await api("/shared?id=" + encodeURIComponent(this.data.info.id));
      if (valid()) this.setData({ records:records(result), historyReady:true });
    } catch(e) {
      if (valid()) this.setData({ historyError:true, records:[] });
    }
  },
  retry() { this.reload(); },
  together(e) {
    const { action } = e.currentTarget.dataset, id = this.data.info.id;
    if (action === "group") return go("group",{ pick:id });
    choose(action,{ peerId:id });
  },
  show(e) {
    const p = this.data.info;
    this.setData({ panel:e.currentTarget.dataset.panel, alias:p.alias || "", category:p.category || "", favorite:!!p.favorite, hideStatus:!!p.hideStatus });
  },
  favorite(e) { this.setData({ favorite:e.detail.value }); },
  hideStatus(e) { this.setData({ hideStatus:e.detail.value }); },
  report() { if (this.data.info) report({ peerId:this.data.info.id }); },
  edit() {
    const { info,alias,category,favorite,hideStatus } = this.data;
    this.change({ action:"edit",peerId:info.id,alias,category,favorite,hideStatus }, "已保存",() => this.setData({ panel:"" }));
  },
  request() {
    this.change({ action:"request",peerId:this.data.info.id,greeting:this.data.greeting.trim() },"已发送申请",() => this.setData({ panel:"",greeting:"" }));
  },
  manage() { go("group",{ peerId:this.data.info.id }); },
  full() { link("/pages/game-history/index?from=profile"); },
  async remove(e) {
    const stamp = this.ticket, action = e.currentTarget.dataset.action, peerId = this.data.info.id;
    const [title,detail,label] = {
      delete:["删除好友？","删除后无法继续私聊，重新联系需要对方通过申请。共同群聊不受影响。","删除"],
      block:["加入黑名单？","会解除好友关系，阻止新的好友申请和私聊。共同群聊中仍可能看到彼此。","拉黑"],
      unblock:["移出黑名单？","不会自动恢复好友关系。","移出"],
    }[action];
    if (await confirm(title,detail,label,action !== "unblock") && this.live(stamp)) {
      this.change({ action,peerId },{ delete:"已删除好友",block:"已拉黑",unblock:"已移出" }[action],() => this.setData({panel:""}));
    }
  },
  home() { wx.redirectTo({ url:"/packages/friends/index/index?from=profile" }); },
}));
