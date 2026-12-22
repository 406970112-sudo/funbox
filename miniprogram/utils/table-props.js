const { request } = require("./request");
const { requestId } = require("./battle-api");
const { getAccessToken } = require("./auth");
const { loadAsset } = require("./online-assets");
const { getInteractionPreferences } = require("./ui-motion");

const ids = "tomato cappuccino rose egg splash bomb cheers chicken catch tea hurry heart".split(" ");
const names = "砸番茄 倒卡布奇诺 献玫瑰 扔鸡蛋 泼冷水 小炸弹 干杯碰杯 抓小鸡 抓鸡 递茶 催一下 比心".split(" ");
const captions = ["向#砸了个番茄", "给#倒了杯卡布奇诺", "给#送了束玫瑰", "向#扔了个鸡蛋", "给#泼了盆冷水", "向#扔了颗小炸弹", "和#碰了个杯", "抓住了#的小鸡", "抓到了#的小鸡", "给#递了一杯茶", "催了催#", "向#比心"];
const brief = "番茄 咖啡 玫瑰 鸡蛋 冷水 炸弹 干杯 小鸡 抓鸡 递茶 催促 比心".split(" ");
const stickers = [28, 7, 19, 2];
const key = "funbox.tableProps.prefs.v1";
const presets = [
  ["默认组合", 0, 2, 3, 6, 10, 11], ["友好互动", 11, 9, 2, 6, 1, 8],
  ["趣味互怼", 0, 3, 4, 5, 8, 10], ["只用免费", 8, 9, 10, 11],
];
function prefs(patch) {
  let saved = {};
  try {
    saved = { ...wx.getStorageSync(key), ...patch };
    if (patch) wx.setStorageSync(key, saved);
  } catch (_) { if (patch) toast("未能保存到本机"); }
  return { ...saved, receive: saved.receive !== false, keep: saved.keep !== false };
}
const toast = title => wx.showToast({ title, icon: "none" });
function caption(id, name) {
  return (captions[ids.indexOf(id)] || "与#互动").replace("#", () => name || "牌友");
}
function item(id) {
  const n = ids.indexOf(id), free = n >= 8, x = free ? [1,2,2,2][n-8] : n%4, y = free ? n-8 : Math.floor(n/4);
  return { id, name: names[n], brief:brief[n], n, sticker: stickers[n-8] || 0, label: "免费", src: free ? "friends" : "props-icons",
    pos: "left:" + (-100*x) + "%;top:" + (-100*y) + "%;height:" + (free ? 400 : 200) + "%;" };
}
function choices(cat, board) {
  const list = (cat?.props || []).filter(p => ids.slice(0,8).includes(p.id)).map(p => {
    const owned = !!cat.ownedProps?.includes(p.id), locked = !!p.unlockPrice && !owned;
    return { ...item(p.id), ...p, owned, locked, label: locked ? "未解锁" : p.usePrice ? p.usePrice + " 积分" : "免费" };
  });
  return board ? list : list.concat(ids.slice(8).map(item));
}
function pick(list, order) {
  const items = Array.isArray(order) ? [...new Set(order)].map(id => list.find(p => p.id === id)).filter(Boolean) : [];
  return items.slice(0,6);
}
function options(list, board) {
  return presets.map(([name, ...nums], i) => {
    const items = i === 3 && board ? list.filter(p => !p.locked && !p.usePrice) : pick(list, nums.map(n => ids[n]));
    return { name, ids: items.slice(0,6).map(p => p.id) };
  }).filter(p => p.ids.length);
}
function reorder(order, from, to) {
  const a = order.slice();
  if (from >= 0 && to >= 0 && from < a.length && to < a.length) a.splice(to, 0, ...a.splice(from, 1));
  return a;
}
function catalog() { return request({ path: "/miniprogram/props/catalog", auth: !!getAccessToken() }); }
function unlock(p, rid = requestId()) {
  return request({ path: "/miniprogram/props/unlock", auth: true, method: "POST",
    data: { propId: p.id, expectedUnlockPrice: p.unlockPrice, requestId: rid } });
}
function errorText(e, balance) {
  return ({
    prop_price_changed: "价格已更新，请重新确认", prop_disabled: "该道具已下架", prop_locked: "请先解锁道具",
    prop_login_required: "请登录后使用积分", prop_owned: "已解锁", rate_limited: "发得太快了，稍等一下",
    points_insufficient: "当前可用 " + balance + " 积分，可前往「我的 → 积分中心」签到获取",
    score_action_forbidden: "座位已变化，请重新选择", unauthorized: "登录已过期",
  })[e.code] || "互动未完成，请稍后重试";
}

class PropAudio {
  async play(id, gain) {
    if (!wx.createInnerAudioContext || !gain()) return;
    const seq = this.seq = (this.seq || 0) + 1;
    try {
      const path = await loadAsset("table-props/sfx-" + id + ".mp3");
      if (!path || seq !== this.seq || !gain()) return;
      const player = this.player || (this.player = wx.createInnerAudioContext());
      player.stop();
      player.volume = gain();
      player.src = path;
      player.play();
    } catch (_) { /* Media is optional on a cold start. */ }
  }
  stop() { this.seq = (this.seq || 0) + 1; this.player?.stop(); }
  destroy() { this.stop(); this.player?.destroy(); this.player = null; }
}
function priority(g, board, mine, now) {
  const h = g?.hand;
  const blocked = board ? !g?.code || g.phase !== "playing" || !!g.offer :
    !g || !!(g.viewer || g.final || g.rematch || h?.vote || h?.turn < 0 || g.me < 0);
  const deadline = board ? (g?.seconds ? g.startedAt + g.seconds * 1000 : 0) : h?.deadline;
  return { blocked, mine, urgent: !!(mine && deadline && deadline - now <= 5000) };
}
function stage(page) { return page.selectComponent?.("#propStage"); }
const methods = {
  updateProps(game, mine, board = false) {
    const s = stage(this);
    if (!s) return;
    const g = game || this.room;
    const active = board ? mine : g?.hand?.turn === g?.me && !!g?.hand;
    s.sync(this, g, board, priority(g, board, active, board ? this.now() : Date.now() + (this.offset || 0)));
  },
  tapOutsideProps(e) {
    this.propInterrupted = false;
    // Keep the current target until the avatar tap can toggle or switch it.
    if (!e?.mark?.prop) stage(this)?.outside();
  },
  loginProps() {
    if (!getAccessToken()) stage(this)?.open(-1);
    else stage(this)?.outside();
  },
  openBoardProps(e) {
    if (!this.game?.code || this.game.phase !== "playing") return;
    const s = stage(this);
    if (!s) return;
    if (s.page !== this) this.updateProps(this.game, this.data.active === 0, true);
    const seat = Number(e.currentTarget.dataset.propSeat);
    if (seat === this.game.me) return this.loginProps();
    s.open(seat);
  },
  propSetting(e) {
    const patch = { [e.currentTarget.dataset.prop]: !!e.detail.value };
    const next = prefs(patch);
    this.setData({ propPrefs: next });
    if (!next.receive) stage(this)?.clearFx();
  },
  editProps() {
    const s = stage(this);
    if (s && s.canEdit()) {
      this.setData({ sheet: "", moreOpen: false }, () => s.edit());
    }
  },
  refreshProps() { stage(this)?.resume(); },
  hideProps() { stage(this)?.pause(); },
};
function ledger(e) {
  const text = { unlock:"解锁道具", use:"互动道具", refund:"道具积分退回" };
  return (text[e.propKind] || "道具") + " · " + (names[ids.indexOf(e.propId)] || e.propId);
}
module.exports = { ledger, ids, names, item, caption, stickers, options, pick, reorder, choices, prefs, catalog, unlock, toast, errorText, PropAudio, priority, methods, stage, getInteractionPreferences };
