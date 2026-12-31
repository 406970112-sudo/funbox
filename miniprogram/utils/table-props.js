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
const atlas = n => n >= 60 ? "atlas-" + "efg"[Math.floor((n-60)/12)] :
  n < 48 ? "atlas-" + "abcd"[Math.floor(n/12)] : n < 56 ? "props-icons" : "friends";
const sceneDefaults = {
  threeCard: ["heart","hurry","slipper","tomato","rose","egg"],
  holdem: ["buoy","rod","director","shades","magnet","counter"],
  sangong: ["wash","magnet","shades","bricks","counter","bowl"],
  joker: ["rose","cheers","tea","heart","cappuccino","tomato"],
  sichuan: ["clothes","wind","hotpot","pig","match","flower"],
  gomoku: ["salute","fan","seal","scroll"],
  junqi: ["salute","guard","bomb","fan","seal","gongfu"],
  xiangqi: ["apprentice","guard","shoe","bulb","book","tap"],
};
function gameKey(page, board) {
  const route = page.route || "";
  if (board && route.includes("/junqi/")) return "junqi";
  if (board) return route.includes("/xiangqi/") ? "xiangqi" : "gomoku";
  if (route.includes("/sichuan/")) return "sichuan";
  if (route.includes("/sangong/")) return "sangong";
  if (route.includes("/joker/")) return "joker";
  return page.data.holdem || route.includes("/holdem/") ? "holdem" : "threeCard";
}
const sceneCategory = (game, board) => board ? "棋局" : game==="sichuan" ? "麻将" : "牌桌";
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
  return { ...saved, receive: saved.receive !== false };
}
const toast = title => wx.showToast({ title, icon: "none" });
function caption(id, name) {
  const n = ids.indexOf(id);
  return (captions[n] || (n >= 12 ? "对#使用了「" + names[n] + "」" : "与#互动")).replace("#", () => name || "牌友");
}
function item(id) {
  const n = ids.indexOf(id);
  if (n < 0) return { id, n };
  // 旧图集尾部的七格用于动画，首批八款和四张聊天贴纸占用 48 到 59。
  const art = n < 12 ? 48+n : n < 53 ? n-12 : 60+(n-53);
  const sticker = stickers[n-8] || 0;
  const cell = sticker ? (n-8)*4+(n===8?1:2) : n < 8 ? n : art%12;
  const x = cell%4, y = Math.floor(cell/4), rows = sticker ? 4 : n < 8 ? 2 : 3;
  return { id, name:names[n], brief:brief[n], line:responses[n]||extra[n-12]?.[3], tag:tags[n], n, art, sticker, label:"免费", src:atlas(art),
    context:extra[n-12]?.[4] || "", pos:"left:"+(-100*x)+"%;top:"+(-100*y)+"%;height:"+rows*100+"%;",
    fallback:"left:"+x*25+"%;top:"+(100*y/rows)+"%;height:"+(100/rows)+"%;" };
}
function choices(cat, board, game) {
  const list = (cat?.props || []).filter(p => p.enabled !== false && ids.includes(p.id) && !stickers[ids.indexOf(p.id)-8]).map(p => {
    const owned = !!cat.ownedProps?.includes(p.id), locked = !!p.unlockPrice && !owned;
    return { ...item(p.id), ...p, owned, locked, label: locked ? p.unlockPrice + " 积分解锁" : p.usePrice ? p.usePrice + " 积分" : "免费" };
  });
  if (!board) list.push(...ids.slice(8,12).map(item));
  if (!game || game === "threeCard") return list;
  if (game === "gomoku") {
    // 保持棋局常用的七款插画在首屏，其余项仍按目录顺序排列。
    const rank = p => (p.tag==="棋局" ? 1 : 0) + (p.art<60 ? 2 : 0);
    return list.sort((a,b)=>rank(b)-rank(a));
  }
  // 同一优先级沿用后台排序，管理端和商城不传游戏，直接使用原顺序。
  const category = sceneCategory(game, board);
  const priority = p => (p.tag===category ? 4 : 0) + (p.art>=60 ? 2 : 0) + (p.id==="tap" ? 1 : 0);
  return list.sort((a,b)=>priority(b)-priority(a));
}
function recipeFor(r,board) {
  return board && r.from==="tea" ? {...r,from:"gongfu"} : r;
}
// 雨伞、碰杯分别能回敬两种首件。旧服务端只支持前八组，无首件字段时兼容其回执。
function replyRecipe(m,board) {
  if (!m.propReplyTo) return null;
  const useGongfu = board || m.propReplyFrom==="gongfu";
  for (const recipe of recipes) {
    if (recipe.to !== m.propId) continue;
    const r = recipeFor(recipe, useGongfu);
    if (!m.propReplyFrom || r.from===m.propReplyFrom) return r;
  }
}
function combinations(list, board, game) {
  const byID = new Map(list.map(p => [p.id, p]));
  // 棋局没有聊天贴纸，只在玫瑰回敬中允许免费比心。
  if (board) byID.set("heart",item("heart"));
  const order = game==="threeCard" || game==="gomoku" ? recipes : recipes.slice(8).concat(recipes.slice(0,8));
  return order.map(r=>recipeFor(r,board))
    .filter(r=>byID.has(r.from) && byID.has(r.to))
    .map(r=>({ ...r, first:byID.get(r.from), counter:byID.get(r.to) }));
}
function filter(list, tab, balance) {
  if (tab === "新品") return list.filter(p=>p.art>=60);
  if (tab === "可用") return list.filter(p => !p.locked && (p.usePrice || 0) <= balance);
  if (tab === "免费") return list.filter(p => !p.locked && !p.usePrice);
  return tab === "全部" ? list : list.filter(p => p.tag === tab);
}
function tabs(list, board) {
  const categories = ["全部","免费","友好","搞怪",...(board ? ["棋局","牌桌"] : ["牌桌","棋局"]),"新品","麻将"];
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
function options(list, board, game, freeOnly = false) {
  if (list.some(p=>p.n>=12)) {
    const classic = board ? sceneDefaults.gomoku : sceneDefaults.threeCard;
    const scene = sceneDefaults[game] || [];
    const free = filter(list,"免费");
    const base = pick(list,scene).length ? scene : classic;
    // 只调整未自定义的首次推荐。下架或尚未解锁时，用可直接发送的道具补位。
    const available = freeOnly ? free : list.filter(p=>!p.locked);
    const initial = freeOnly ? ["heart","hurry","clap","tea","handshake","salute"] : base;
    const defaults = pick(available, initial.concat(available.map(p=>p.id))).slice(0,initial.length);
    const orders = [
      defaults.length ? defaults.map(p=>p.id) : base,
      ["clap","rose","boba","hug","koi","cheers"],
      ["slipper","pan","storm","egg","tomato","glove"],
      free.map(p=>p.id),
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

function soundFor(p) {
  if (p.sticker) return ["chicken","cappuccino","cheers","rose"][p.n-8];
  if (p.art<60) return p.id;
  if (p.id==="hotpot" || p.id==="tap") return "cheers";
  return ["buoy","basin","wash","extinguisher"].includes(p.id) ? "splash" : "throw";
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
const mahjongTimeout = { discard:"出牌", exchange:"换牌", lack:"定缺", win:"胡牌", pung:"过牌" };
function priority(g, board, mine, now, holdem = false) {
  const h = g?.hand;
  const blocked = board ? !g?.code || g.phase !== "playing" || !!g.offer :
    !g || !!(g.viewer || g.final || g.match?.done || g.table?.done || g.rematch || h?.vote ||
      (h?.turn < 0 && g.joker?.phase !== "playing") || g.me < 0);
  const seconds = board ? g?.seconds : holdem ? g?.rules?.turnSeconds ?? 30 : 30;
  const deadline = !seconds ? 0 : board ? g.startedAt + seconds * 1000 : g?.table?.deadline || h?.deadline;
  const urgent = !!(mine && deadline && deadline - now <= 5000);
  const danger = board ? "超时判负" : g?.table ? "超时自动" + (mahjongTimeout[g.table.actions?.[0]] || "代打") :
    holdem && h?.legal?.check ? "超时自动过牌" : "超时自动弃牌";
  return { blocked, mine:!!mine, urgent, deadline, seconds, danger };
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
    const holdem = !board && gameKey(this, false) === "holdem";
    const h = g?.hand, player = h?.players?.[g.me];
    const active = board ? mine : g?.table ? !!g.table.actions?.length && !g.auto :
      !!h && h.turn === g.me && !player?.out && !player?.folded && (!holdem || !!h.legal);
    const status = priority(g, board, active, board ? this.now() : Date.now() + (this.offset || 0), holdem);
    if (this.peekSession || this.data.liveReview) status.peeking = true;
    s.sync(this, g, board, status);
    if (this.peekSession?.pending) {
      s.events(this.peekSession.pending, Date.now() + (this.offset || 0));
      this.peekSession.pending = null;
    }
  },
  tickProps() {
    // 复用各游戏的时钟，仅在面板显示提醒时推送剩余秒数。
    if (this.active !== false && this.data.propTurn) stage(this)?.tickTurn?.();
  },
  tapOutsideProps(e) {
    // 首次点棋盘或麻将手牌只关道具栏，避免同一次触摸落子或出牌。
    this.propInterrupted = !!((this.game?.code || this.data.sichuan) && this.data.propTray && !e?.mark?.prop);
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
    if (e.currentTarget.dataset.prop === "fast") return stage(this)?.speed(e);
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
  if (e.source === "atelier") return e.propKind || e.taskLabel || "积分权益";
  const text = { unlock:"解锁道具", use:"互动道具", refund:"道具积分退回" };
  return (text[e.propKind] || "道具") + " · " + (names[ids.indexOf(e.propId)] || e.propId);
}
module.exports = { atlas, recipes, combinations, recipeFor, replyRecipe, gameKey, ledger, ids, names, item, caption, stickers, options, pick, reorder, choices, filter, tabs, price, payment, prefs, catalog, unlock, toast, errorText, soundFor, PropAudio, priority, methods, stage, getInteractionPreferences };
