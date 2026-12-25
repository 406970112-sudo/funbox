const { request } = require("./request");
const { requestId } = require("./battle-api");
const { getAccessToken } = require("./auth");
const { loadAsset } = require("./online-assets");
const { getInteractionPreferences } = require("./ui-motion");

const ids = "tomato cappuccino rose egg splash bomb cheers chicken catch tea hurry heart".split(" ");
const names = "砸番茄 倒卡布奇诺 献玫瑰 扔鸡蛋 泼冷水 小炸弹 干杯碰杯 抓小鸡 抓鸡 递茶 催一下 比心".split(" ");
const captions = ["向#砸了个番茄", "给#倒了杯卡布奇诺", "给#送了束玫瑰", "向#扔了个鸡蛋", "给#泼了盆冷水", "向#扔了颗小炸弹", "和#碰了个杯", "抓住了#的小鸡", "抓到了#的小鸡", "给#递了一杯茶", "催了催#", "向#比心"];
const brief = "番茄 咖啡 玫瑰 鸡蛋 冷水 炸弹 干杯 小鸡 抓鸡 递茶 催促 比心".split(" ");
const responses = ["接住这颗番茄！","给大佬倒杯卡布奇诺","送你一束玫瑰","送你一个荷包蛋！","给你降降温","嘭！","干杯！","偷鸡被抓住了！","抓到你的小鸡了","给高手敬杯茶","快点呀","给你一颗心"];
const stickers = [28, 7, 19, 2];
const { extra, recipes } = require("./prop-catalog");
const tags = "搞怪 友好 友好 搞怪 搞怪 搞怪 友好 搞怪 搞怪 友好 搞怪 友好".split(" ");
for (const [id, name, tag] of extra) {
  ids.push(id);
  names.push(name);
  brief.push(name.length > 4 ? name.slice(-3) : name);
  tags.push(tag);
}
const atlas = n => n < 48 ? "atlas-" + "abcd"[Math.floor(n/12)] : n < 56 ? "props-icons" : "friends";
const key = "funbox.tableProps.prefs.v1";
const presets = [
  ["默认组合", 11, 10, 0, 2, 3, 6], ["友好互动", 11, 9, 2, 6, 1, 8],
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
  const n = ids.indexOf(id);
  return (captions[n] || (n >= 12 ? "对#使用了「" + names[n] + "」" : "与#互动")).replace("#", () => name || "牌友");
}
function item(id) {
  const n = ids.indexOf(id);
  if (n < 0) return { id, n };
  const art = n < 12 ? 48+n : n-12;
  const sticker = stickers[n-8] || 0;
  const cell = sticker ? (n-8)*4+(n===8?1:2) : n < 8 ? n : art%12;
  const x = cell%4, y = Math.floor(cell/4), rows = sticker ? 4 : n < 8 ? 2 : 3;
  return { id, name:names[n], brief:brief[n], line:responses[n]||extra[n-12]?.[3], tag:tags[n], n, art, sticker, label:"免费", src:atlas(art),
    pos:"left:"+(-100*x)+"%;top:"+(-100*y)+"%;height:"+rows*100+"%;",
    fallback:"left:"+x*25+"%;top:"+(100*y/rows)+"%;height:"+(100/rows)+"%;" };
}
function choices(cat, board) {
  const list = (cat?.props || []).filter(p => p.enabled !== false && ids.includes(p.id) && !stickers[ids.indexOf(p.id)-8]).map(p => {
    const owned = !!cat.ownedProps?.includes(p.id), locked = !!p.unlockPrice && !owned;
    return { ...item(p.id), ...p, owned, locked, label: locked ? p.unlockPrice + " 积分解锁" : p.usePrice ? p.usePrice + " 积分" : "免费" };
  });
  return board ? list : list.concat(ids.slice(8,12).map(item));
}
function combinations(list, board) {
  const byID = new Map(list.map(p => [p.id, p]));
  // 棋局没有聊天贴纸，只在玫瑰回敬中允许免费比心。
  if (board) byID.set("heart",item("heart"));
  return recipes.filter(r=>byID.has(r.from) && byID.has(r.to))
    .map(r=>({ ...r, first:byID.get(r.from), counter:byID.get(r.to) }));
}
function filter(list, tab, balance) {
  if (tab === "可用") return list.filter(p => !p.locked && (p.usePrice || 0) <= balance);
  if (tab === "免费") return list.filter(p => !p.locked && !p.usePrice);
  return tab === "全部" ? list : list.filter(p => p.tag === tab);
}
function tabs(list, board) {
  const categories = ["全部","免费","友好","搞怪",...(board ? ["棋局","牌桌"] : ["牌桌","棋局"])];
  return categories.filter(tab => tab === "全部" || filter(list, tab).length);
}
function price(p) { return p.locked ? p.unlockPrice : p.usePrice || 0; }
// 所有收费入口共用同一份展示与动作，解锁绝不隐含一次发送。
function payment({ chosen:p, mode, balance, walletBalance, tablePoints, name, guest, board, list, feedback, receipt, cooling }) {
  if (!p) return { button:"请选择道具", disabled:true };
  // 永久解锁走账户，按次发送才从桌上扣。两种余额不能相互替代。
  if (p.locked && tablePoints) balance = walletBalance;
  const fee = price(p), left = balance - fee, label = fee ? fee + " 积分" : "免费";
  if (guest && fee) return { button:"登录后确认", detail:(p.locked ? "解锁 " : "发送 ") + label, action:"login" };
  if (left < 0) {
    const canSwap = filter(list, "可用", balance).length > 0;
    return { action:canSwap ? "swap" : "close", button:!canSwap ? "继续对局" : board ? "换个道具" : "换免费",
      detail:(p.locked && tablePoints ? "永久解锁用账户积分，" : "") + "还差 " + -left + " 积分", short:true };
  }
  if (p.locked) return {
    button:mode === "quick" ? "查看解锁详情" : "只解锁 · " + label,
    detail:tablePoints ? "账户解锁后余 "+left+" 分 · 发送扣桌上 "+p.usePrice+" 分" :
      "解锁后余 " + left + " 积分 · " + (left < p.usePrice ? "不足首次发送" : "发送 " + p.usePrice + " 积分/次"),
    action:mode === "quick" ? "details" : "submit",
  };
  const detail = feedback || (fee ? "余额 " + balance + " → " + left + " 积分" : "免费 · 不扣积分");
  return { action:"submit", disabled:cooling, to:!cooling && !receipt, detail,
    button:cooling ? "发送冷却中" : (receipt ? "再送一次" : "发给" + name) + " · " + label };
}
function pick(list, order) {
  const items = Array.isArray(order) ? [...new Set(order)].map(id => list.find(p => p.id === id)).filter(Boolean) : [];
  return items.slice(0,6);
}
function options(list, board) {
  if (list.some(p=>p.n>=12)) {
    const orders = [
      board ? ["salute","fan","seal","scroll"] : ["heart","hurry","slipper","pan","award","egg"],
      ["clap","rose","boba","hug","koi","cheers"],
      ["slipper","pan","storm","egg","tomato","glove"],
      filter(list,"免费").map(p=>p.id),
    ];
    return orders.map((order,i)=>({ name:presets[i][0], ids:pick(list,order).map(p=>p.id) })).filter(p=>p.ids.length);
  }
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
    prop_reply_expired: "回敬已过期或已接招，未扣积分", prop_price_changed: "价格已更新，请重新确认", prop_disabled: "该道具已下架", prop_locked: "请先解锁道具",
    prop_login_required: "请登录后使用积分", prop_owned: "已解锁", rate_limited: "发得太快了，稍等一下",
    points_insufficient: "当前可用 " + balance + " 积分，可前往「我的 → 积分中心」签到获取",
    score_action_forbidden: "座位已变化，请重新选择", unauthorized: "登录已过期",
  })[e.code] || "互动未完成，请稍后重试";
}

class PropAudio {
  async play(id, gain) {
    if (!wx.createInnerAudioContext || !gain()) return;
    if (id !== "throw" && !ids.slice(0,8).includes(id)) return;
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
  const urgent = !!(mine && deadline && deadline - now <= 5000);
  return { blocked, mine: mine && (board || !g?.match || urgent), urgent };
}
function stage(page) {
  const component = page.selectComponent?.("#propStage");
  return component?.sync ? component : null;
}
const methods = {
  propStageReady() {
    if (this.active === false) return;
    const waiting = this.pendingProps;
    if (waiting) this.updateProps(waiting.g, waiting.mine, waiting.board);
    else if (this.game?.code) this.updateProps(this.game, this.data.active===0, true);
    else if (this.room) this.updateProps(this.room);
  },
  updateProps(game, mine, board = false) {
    if (this.active === false) return;
    const s = stage(this);
    const g = game || this.room;
    // 分包可能稍后才到，按最后一份房间状态初始化。
    this.pendingProps = !s && g ? {g, mine, board} : null;
    if (!s) return;
    const active = board ? mine : g?.table?.actions ? !!g.table.actions.length && !g.auto : g?.hand?.turn === g?.me && !!g?.hand;
    const status = priority(g, board, active, board ? this.now() : Date.now() + (this.offset || 0));
    if (this.peekSession || this.data.liveReview) status.peeking = true;
    s.sync(this, g, board, status);
    if (this.peekSession?.pending) {
      s.events(this.peekSession.pending, Date.now() + (this.offset || 0));
      this.peekSession.pending = null;
    }
  },
  tapOutsideProps(e) {
    this.propInterrupted = false;
    // Keep the current target until the avatar tap can toggle or switch it.
    if (!e?.mark?.prop) stage(this)?.outside();
  },
  loginProps() {
    if (this.room?.match && this.showMatchLedger) {
      stage(this)?.outside();
      return this.showMatchLedger();
    }
    if (!getAccessToken()) stage(this)?.open(-1);
    else stage(this)?.outside();
  },
  openBoardProps(e) {
    if (!this.game?.code || this.game.phase !== "playing") return;
    const s = stage(this);
    if (!s) return toast("互动道具正在加载，请稍后再试");
    if (s.page !== this) this.updateProps(this.game, this.data.active === 0, true);
    const seat = Number(e.currentTarget.dataset.propSeat);
    if (seat === this.game.me) return this.loginProps();
    s.open(seat);
  },
  propSetting(e) {
    if (e.currentTarget.dataset.prop === "muted") return stage(this)?.mute(e.detail.value);
    const patch = { [e.currentTarget.dataset.prop]: !!e.detail.value };
    const next = prefs(patch);
    this.setData({ propPrefs: next });
    if (!next.receive) stage(this)?.clearFx();
  },
  editProps(e) {
    const s = stage(this);
    if (!s) return toast("互动道具正在加载，请稍后再试");
    if (!s.canEdit()) return;
    const returnSheet = e?.currentTarget?.dataset?.returnSheet;
    this.setData({ sheet: "", moreOpen: false }, () => s.edit({ returnSheet }));
  },
  refreshProps() { stage(this)?.resume(); },
  hideProps() { this.pendingProps = null; stage(this)?.pause(); },
};
function ledger(e) {
  const text = { unlock:"解锁道具", use:"互动道具", refund:"道具积分退回" };
  return (text[e.propKind] || "道具") + " · " + (names[ids.indexOf(e.propId)] || e.propId);
}
module.exports = { atlas, recipes, combinations, ledger, ids, names, item, caption, stickers, options, pick, reorder, choices, filter, tabs, price, payment, prefs, catalog, unlock, toast, errorText, PropAudio, priority, methods, stage, getInteractionPreferences };
