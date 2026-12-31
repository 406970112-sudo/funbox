// Room decoration is a separate, optional stream. A slow art request must never
// block a deal, a bet, the voice channel, or a rematch response.
const atelier = require("../../../utils/atelier");
const media = require("../../../utils/online-assets");
const { themes, gifts:giftCatalog } = require("../../../utils/atelier-room");
const { item:propIcon } = require("../../../utils/table-props");
const { watchFeatureEntries, canOpenFeatureEntry } = require("../../../utils/feature-entries");
const { shouldCelebrate } = require("../../../utils/ui-motion");
const { navigateTo } = require("../../../utils/page-entry");
const { posterData, posterMethods } = require("./souvenir");

// Use the same symbols in the picker, order, receipt and final standings.
const themeSymbols = { 1:"tea", 3:"shades", 4:"crown", 7:"koi" };
const lantern = "holiday-clay/spring-festival.png";
const themesForPicker = themes.map(t => ({
  ...t, preview: t.id ? "atelier/preview-table-" + t.id + ".jpg" : t.cover,
  symbol:themeSymbols[t.id] ? propIcon(themeSymbols[t.id]) : null,
  badge:t.id === 5 ? lantern : "",
}));
const symbols = { boba:"boba", cheers:"cheers", pot:"hotpot", sky:"fireworks", yacht:"buoy",
  lion:"crackers", roses:"rose", koi:"koi", crown:"crown" };
const badges = { park:"festival-badge/children.png", cat:"avatars/cat.jpg", wishes:lantern };
const gifts = giftCatalog.map(g => ({ ...g,
  symbol:symbols[g.showKey] ? propIcon(symbols[g.showKey]) : null, badge:badges[g.showKey] || "" }));
const friend = { name: "送好友一份礼物", showKey: "friend", price: 30, src: "points/gift.png", wish: "谢谢你陪我玩" };
const premium = { name: "专属战报", price: 20, src: "three-card/champion.png" };
const giftFor = id => id === "gift-friend" ? friend : gifts.find(g => "gift-" + g.showKey === id);
const errors = {
  points_insufficient: "可用积分不足", atelier_invalid: "当前场次不可用", atelier_price_changed: "价格已更新，请重新选择",
  atelier_forbidden: "当前房间不可用", atelier_owned: "本场已兑换", atelier_expired: "此权益已过期",
  atelier_request_reused: "订单已更新，请重试", mini_feature_restricted: "此功能暂未开放",
  mini_feature_maintenance: "该功能维护中", rate_limited: "操作频繁，稍后再试", unauthorized: "请重新登录",
};
const toast = title => wx.showToast({ title, icon: "none" });
const eventData = e => e?.currentTarget?.dataset || {};
const appearance = ["frame", "nick", "bubble", "card", "entry", "win"];
const nickInk = { prism: "#ffffff", crown: "#ffe6a0", sky: "#174d80", leaf: "#226148", stamp: "#862419" };
const bubbleInk = { jelly: "#124b6b", lucky: "#892d1b", cloud: "#254e7a", sweet: "#812345", soda: "#672e15", cocoa: "#5d361d", clover: "#165d3f" };
const tabs = { themes: "房间主题", gifts: "全桌礼物", profile: "牌友装扮", friend: "选择收礼好友", report: "专属战报", confirm: "确认兑换" };
const { separateCanvas } = require("../../../utils/canvas-layer");
const blank = {
  atSplit: typeof wx !== "undefined" && separateCanvas(wx),
  atTheme: null, atChoice: themesForPicker[0], atDraft: themesForPicker[0],
  atLooks: {}, atBalance: null, atHistory: [], atPoster: false, atPending: false, atPreparing: "", atFilm: null,
  atWish:"谢谢陪伴", atCelebrate:false, atExtras:false, atWardrobe:false, atFilmWaiting:false,
  atTab: "", atPerson: null, atOrder: null, atIssue: "", atLoading: false, atRecipients: [],
  atGift: gifts[0], atFrame: 0, ...posterData,
};
const atelierData = { ...blank, atAccess: "hidden", atTabs: tabs, atThemes: themesForPicker, atGifts: gifts,
  atWishes:["谢谢陪伴","恭喜获胜","好运连连","友谊长存"] };

// Stable public BattleSeat.id, never the array index or the user's account ID.
// A returning player can change seats. A guest has no public wardrobe.
function wardrobe(raw, members) {
  const looks = {};
  for (const member of members) {
    const item = raw?.[member.id];
    if (!item || typeof item !== "object") continue;
    const gear = {};
    for (const k of appearance) if (/^[a-z][a-z0-9-]{0,40}$/.test(item[k] || "")) gear[k] = item[k];
    gear.ink = nickInk[gear.nick] || "#204672";
    gear.text = bubbleInk[gear.bubble] || "#142d4b";
    looks[member.id] = gear;
  }
  return looks;
}
function receipts(events, members, after) {
  const names = new Map(members.map(m => [String(m.id), m.name]));
  const rows = [];
  let cursor = after;
  for (const item of (events || []).slice().sort((a,b) => a.seq - b.seq)) {
    if (!Number.isSafeInteger(item.seq) || item.seq <= cursor) continue;
    cursor = item.seq;
    const gift = giftFor(item.id);
    if (!gift) continue;
    const single = gift === friend;
    const to = single ? names.get(String(item.recipientId)) || "好友" : "全桌";
    rows.push({ seq:item.seq, createdAt:item.createdAt, sender:names.get(String(item.senderId)) || "牌友",
      to, id:item.id, name:single ? item.wish || "好友礼物" : gift.name, src:gift.src,
      badge:gift.badge || "", symbol:gift.symbol || null, light:gift.light || "#ffe6cf" });
  }
  return { cursor, rows };
}

function inRoom(page) {
  return page.active && page.api?.token && page.data.atAccess === "visible" &&
    page.room?.code && !page.room.viewer && !page.room.closed && !page.room.left;
}
function valid(page, code, epoch) {
  return inRoom(page) && page.room.code === code && page._atEpoch === epoch && page.live();
}
function allowed(page) {
  if (!canOpenFeatureEntry(page.data.atAccess)) return false;
  if (!page.api?.token) {
    page.room ? page.loginProps() : page.openAuth();
    return false;
  }
  return true;
}
function canPresent(data) {
  return !data.motionClass && !data.propMuted && data.propPrefs?.receive !== false && shouldCelebrate();
}
function panelActive(data, tab) {
  return data.sheet === "atelier" && data.atTab === tab && !data.atFilm && !data.atPreparing;
}
function previewBlocked(d) {
  return d.duel || d.peek || d.hand?.vote || d.hand?.rematch || d.banners?.[0]?.flare ||
    (d.sheet === "atelier" && d.atTab === "confirm");
}
function themeDetails(selected) {
  return { id:"room-" + selected.id, expectedPrice:selected.price };
}

// The renderer lives in a different async package. Its table, deck and gift
// dependencies are compared with this list in three-card-atelier.test.js.
function artwork(id) {
  if (id.startsWith("room-")) {
    const n = Number(id.slice(5));
    return n === 7 ? ["pond","fish-pond","silk"] : ["worlds-"+n, n < 7 ? "decks-porcelain" : "decks-midnight"];
  }
  if (id === "gift-friend") return ["party-parcel","party-balcony"];
  const code = id.slice(5);
  if (["sky","wishes","yacht","park"].includes(code)) return ["gifts-rivers","gifts-voyage"];
  if (["boba","cheers","pot","lion"].includes(code)) return ["gifts-feast","gifts-table"];
  if (["roses","koi","cat","crown"].includes(code)) return ["gifts-dreams","gifts-treasures"];
  return [];
}
async function prepareArt(page,id) {
  const names = artwork(id);
  const epoch = page._atEpoch;
  const request = page._atArtRequest = {};
  let timer;
  page.setData({ atPreparing:id.startsWith("room-") ? "正在加载主题和牌背…" : "正在加载礼物特效…", atIssue:"" });
  try {
    if (!names.length) return false;
    const files = names.map(async name => {
      const src = await media.loadAsset("atelier/" + name + ".png");
      if (!src) throw Error("missing artwork");
      const info = await new Promise((success, fail) => wx.getImageInfo({src, success, fail}));
      if (!(info.width > 0 && info.height > 0)) throw Error("invalid image");
    });
    // 慢网下继续缓存，但不延长用户确认的有效期，避免迟到的下载触发扣分。
    return await Promise.race([Promise.all(files).then(() => true), new Promise(resolve => {
      timer = setTimeout(() => resolve(null), 12000);
    })]);
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
    if (page._atEpoch === epoch && page._atArtRequest === request) {
      page._atArtRequest = null;
      page.setData({atPreparing:""});
    }
  }
}
function playerById(data, id) {
  return data.members?.find(m => String(m.id) === String(id));
}
function canSpend(page) {
  const d = page.data;
  if (!inRoom(page)) return false;
  if (d.mode === "final") return !!page.room.final;
  return !d.match && !page.room.match && d.mode === "table" && !d.hand?.vote && !d.hand?.rematch;
}
function clearStream(page, forget) {
  clearTimeout(page._atTimer);
  clearTimeout(page._atEnd);
  page._atEpoch = (page._atEpoch || 0) + 1;
  page._atRead = null;
  page._atStartDialog = null;
  page._atRefresh = false;
  page._atPosterRender = null;
  page._atEntrance = null;
  if (!forget) return;
  page._atCursor = 0;
  page._atRoster = "";
  page._atUncertain = new Map();
  page._atStart = null;
  page._atRoom = "";
  page._atQueue = [];
  page.audio?.useTableTrack?.("");
}
function panel(page, tab) {
  // A lobby entrance must not become a full-screen preview when the picker opens.
  clearTimeout(page._atEnd);
  return { sheet:"atelier", atTab:tab, moreOpen:false, chatQuickOpen:false, voicePanel:false,
    atOrder:null, atIssue:"", atFilm:null, atLoading:false };
}
function suspend(page, access, loading = false) {
  // Don't drop the idempotency keys on a temporary permission/network change.
  // They are scoped to this room, and resetAtelier clears them on sign-out/exit.
  const { _atStart, _atUncertain } = page;
  const { atDraft, atChoice, atGift, atExtras } = page.data;
  clearStream(page, true);
  page._atStart = _atStart;
  page._atUncertain = _atUncertain;
  page.setData({ ...blank, atAccess:access, atExtras,
    ...(loading ? {atDraft,atChoice,atGift} : {}),
    ...(page.data.sheet === "atelier" ? { sheet:"" } : {}) });
}
const atelierMethods = {
  ...posterMethods,
  startAtelier() {
    this._atWatch?.();
    this._atExtrasWatch?.();
    this._atWatch = watchFeatureEntries("three-card", (entries, source, status) => {
      if (!this.active) return;
      const state = entries.pointsRoom || entries["points-room"] || "hidden";
      if (state !== "visible") return suspend(this, state, status === "loading");
      const wardrobe = entries.pointsAtelier || entries["points-atelier"];
      this.setData({ atAccess:state, atWardrobe:wardrobe === "visible", atCelebrate:shouldCelebrate() });
      if (this.data.sheet === "atelier" && this.data.atTab === "report" && !this.data.atPreview) {
        this.renderAtelierPoster();
      }
      this.readAtelier(true);
    }, { useConfirmed:true });
    this._atExtrasWatch = watchFeatureEntries("points", entries => {
      if (!this.active) return;
      const enabled = (entries.pointsExtras || entries["points-extras"]) === "visible";
      if (!enabled && this.data.sheet === "atelier" && (this.data.atTab === "report" || this.data.atOrder?.from === "report")) {
        this._atPosterRender = null;
        this.setData({ sheet:"", atTab:"", atPreview:"", atOrder:null });
      }
      this.setData({ atExtras:enabled });
    }, { useConfirmed:true });
  },
  stopAtelier() {
    this._atWatch?.();
    this._atExtrasWatch?.();
    this._atWatch = null;
    clearStream(this, false);
    this._atQueue = [];
    if (this.data.atFilm || this.data.atPending || this.data.atLoading || this.data.atPreparing) {
      this.setData({ atFilm:null, atPending:false, atLoading:false, atPreparing:"" });
    }
  },
  resetAtelier() {
    clearStream(this, true);
    const { atExtras, atWardrobe, atCelebrate } = this.data;
    return { ...blank, atExtras, atWardrobe, atCelebrate };
  },
  selectAtelierTheme(value) {
    const t = themesForPicker[Number(String(value).replace(/^room-/, ""))];
    if (!t || this.data.busy || this.data.atTheme || this.room && (this.room.me !== 0 || this.room.match || this.room.hand || this.room.records?.length)) return;
    this.setData({ atChoice:t, atDraft:t });
    if (this.data.sheet === "atelier") this.dismiss();
  },
  selectAtelierGift(value) {
    const gift = giftFor(value);
    if (gift && gift !== friend) this.setData({ atGift:gift });
  },
  openAtelierThemes() {
    const d = this.data;
    if (d.busy || d.atPreparing || !allowed(this) || d.atTheme || (this.room && (!d.host || this.room.match || d.rounds.length))) return;
    this.setData({ ...panel(this,"themes"), atChoice:d.atDraft });
  },
  chooseAtelierTheme(e) {
    if (!panelActive(this.data,"themes")) return;
    const t = themesForPicker[Number(eventData(e).id)];
    if (t) this.setData({ atChoice:t });
  },
  applyAtelierTheme() {
    if (panelActive(this.data,"themes")) this.selectAtelierTheme(this.data.atChoice.id);
  },
  browseAtelier(e) {
    if (!allowed(this)) return;
    const view = eventData(e).view;
    const { atChoice:t, atGift:g } = this.data;
    const suffix = view === "themes" ? "themes" + (t.id ? "&id=room-" + t.id : "") :
      view === "gifts" ? "gifts&id=gift-" + g.showKey : "mall";
    navigateTo(wx, { url:"/packages/atelier/index?from=three-card&view=" + suffix });
  },
  beginThemedRoom() {
    const d = this.data, room = this.room, t = d.atDraft;
    if (!t?.id || !room || room.match || room.me !== 0 || room.hand || room.records.length || !d.canStart ||
        this._atStartDialog || d.busy || d.atPreparing || !allowed(this)) return;
    const version = room.version, epoch = this._atEpoch;
    const current = () => valid(this, room.code, epoch) && this.data.canStart && !this.data.busy &&
      this.room.version === version && !this.room.hand && !this.room.match && this.room.me === 0 && this.data.atDraft.id === t.id;
    // Only the authenticated start command can charge the host. A reservation,
    // room creation, failed deal or rematch never sends a separate purchase.
    const dialog = this._atStartDialog = {};
    wx.showModal({
      title: "用「" + t.name + "」开局？",
      content: "首局成功发牌时扣 " + t.price + " 积分，全桌共享至散房。续局不再扣分。"
        + (d.atBalance == null ? "" : "\n当前可用 " + d.atBalance + " 积分。"),
      confirmText:"确认开局", cancelText:"再想想",
      fail: () => { if (this._atStartDialog === dialog) this._atStartDialog = null; },
      success: async res => {
        if (this._atStartDialog !== dialog) return;
        this._atStartDialog = null;
        if (!res.confirm || !current() || this.data.atPreparing) return;
        const key = [room.code, version, t.id].join("-");
        if (this._atStart?.key !== key) {
          const ready = await prepareArt(this,"room-" + t.id);
          if (!current()) return;
          if (ready === null) return toast("主题加载中，未扣分，请稍后重新开局");
          if (!ready) return toast("主题加载失败，未扣分，请重新开局");
          this._atStart = { key, id:atelier.requestId() };
        }
        this.send("start", { atelierTheme:themeDetails(t), requestId:this._atStart.id });
      },
    });
  },
  themedRoomError(e, command) {
    if (!command.atelierTheme) return false;
    if (!e.isNetworkError) this._atStart = null;
    if (!errors[e.code] && !e.isNetworkError) return false;
    toast(e.isNetworkError ? "开局结果待同步" : errors[e.code]);
    this.readAtelier(true);
    this.dirty = true;
    return true;
  },
  observeAtelier(room, old, command, patch, resuming) {
    if (!inRoom(this)) return;
    const hand = room.hand, d = this.data;
    const first = this._atRoom !== room.code;
    if (first) {
      if (this._atRoom) Object.assign(patch, this.resetAtelier());
      this._atRoom = room.code;
    }
    const roster = room.members.map(m => m.id + "/" + m.name).join("|");
    const join = !first && !resuming && room.members.find(m => !old?.members.some(p => p.id === m.id));
    if (!resuming && !room.final && join) {
      this._atEntrance = { id:join?.id ?? room.members[room.me]?.id, until:Date.now()+5000 };
    }
    const newHand = hand && old?.hand?.number !== hand.number;
    if (newHand && !resuming && !first && !old.records?.length) {
      this._atEntrance = { id:room.members[room.me]?.id, until:Date.now()+5000 };
    }
    if (command?.atelierTheme && hand && command.action === "start") {
      const theme = themesForPicker.find(t => "room-" + t.id === command.atelierTheme.id);
      if (theme?.id) patch.atTheme = theme;
      this._atStart = null;
    }
    if (d.sheet === "atelier" && d.mode === "table" && !patch.sheet && hand?.turn >= 0 &&
        hand.turn !== room.me && !hand.vote && !room.rematch && !newHand && !room.final) patch.sheet = "atelier";
    const settling = hand?.turn === -1 && old?.hand?.turn !== -1;
    if (newHand || settling || room.final || hand?.vote || room.rematch || hand?.turn === room.me && old?.hand?.turn !== room.me) {
      patch.atFilm = null;
      clearTimeout(this._atEnd);
    }
    if (first || newHand || resuming || room.final || this._atRoster !== roster) {
      this._atRoster = roster;
      // Discard a lobby response still in flight when a new hand starts.
      this._atRead = null;
      if (patch.sheet === "atelier" && d.atTab === "profile") {
        const person = playerById(patch, d.atPerson?.id);
        if (!person) patch.sheet = "";
        else {
          patch.atPerson = person;
          if (d.atFilm && patch.atFilm === undefined && person.name !== d.atPerson.name)
            patch.atFilm = { ...d.atFilm, name:person.name };
        }
      }
      this.readAtelier(true);
    }
    if (d.sheet === "atelier" && patch.sheet !== "atelier") Object.assign(patch,this.clearAtelierPanel());
  },
  clearAtelierPanel() {
    clearTimeout(this._atEnd);
    this._atPosterRender = null;
    this._atArtRequest = null;
    return { atTab:"", atFilm:null, atPerson:null, atOrder:null, atPreview:"", atIssue:"", atPreparing:"", atLoading:false };
  },
  async readAtelier(force = false) {
    if (!inRoom(this)) return;
    if (this._atRead) {
      if (force) this._atRefresh = true;
      return;
    }
    const code = this.room.code, epoch = this._atEpoch, after = this._atCursor || 0;
    clearTimeout(this._atTimer);
    const token = this._atRead = {};
    let delay = 4200;
    try {
      const result = await atelier.room({ roomId:code, after });
      if (!valid(this, code, epoch) || token !== this._atRead) return;
      const d = this.data, members = d.members || [];
      const looks = wardrobe(result.looks, members);
      const theme = themesForPicker[Number(result.themeId)] || null;
      const patch = { atBalance:result.balance, atPoster:!!result.poster };
      if (JSON.stringify(looks) !== JSON.stringify(d.atLooks)) patch.atLooks = looks;
      const recipients = members.filter(m => m.id !== d.self?.id && looks[m.id]);
      if (JSON.stringify(recipients) !== JSON.stringify(d.atRecipients)) patch.atRecipients = recipients;
      if ((theme?.id || 0) !== (d.atTheme?.id || 0)) patch.atTheme = theme?.id ? theme : null;
      if (this.room.hand && !this.room.final) this.audio?.useTableTrack?.(theme?.id ? theme.audio : "");
      const { cursor, rows } = receipts(result.events, members, after);
      this._atCursor = cursor;
      if (rows.length) {
        const now = result.now || Date.now() + (this.offset || 0);
        patch.atHistory = [...rows].reverse().concat(d.atHistory || []).slice(0, 20);
        if (canPresent(d)) {
          this._atQueue = (this._atQueue || []).concat(rows.filter(r => now - r.createdAt < 12000)).slice(-4);
        }
      }
      if (d.atLoading) patch.atLoading = false;
      // A successful background refresh restores a failed picker, never a purchase error.
      if (d.atIssue && d.sheet === "atelier" && ["friend","gifts","report"].includes(d.atTab)) patch.atIssue = "";
      if (result.events?.length >= 50) delay = 200;
      if (Object.keys(patch).some(k => patch[k] !== d[k])) this.setData(patch);
      this.playNextAtelier();
    } catch (e) {
      if (!valid(this, code, epoch) || token !== this._atRead) return;
      if (["mini_feature_restricted","mini_feature_maintenance","unauthorized"].includes(e.code))
        return suspend(this, e.code === "mini_feature_maintenance" ? "maintenance" : "hidden");
      delay = 12000;
      if (this.data.atLoading) this.setData({ atLoading:false, atIssue:errors[e.code] || "积分暂未同步，请重试" });
    } finally {
      if (this._atRead === token) {
        this._atRead = null;
        if (valid(this, code, epoch)) {
          if (this._atRefresh) delay = 0;
          this._atRefresh = false;
          this._atTimer = setTimeout(() => this.readAtelier(), delay);
          this._atTimer.unref?.();
        }
      }
    }
  },
  playNextAtelier() {
    const d = this.data;
    if (!inRoom(this) || this.deferredResult || d.atFilm || d.sheet || d.moreOpen || d.chatOpen || d.voicePanel || d.posterOpen ||
        d.duel || d.peek || d.banners?.[0]?.flare || d.hand?.vote || d.hand?.rematch || !canPresent(d)) return;
    const arrival = this._atEntrance;
    if (arrival) {
      this._atEntrance = null;
      const member = playerById(d, arrival.id);
      const code = d.atLooks[member?.id]?.entry;
      if (arrival.until > Date.now() && member && code) {
        return this.showAtelierFilm({ kind:"entry", code, name:member.name, caption:"入座了" });
      }
    }
    let next;
    const now = Date.now() + (this.offset || 0);
    while ((next = this._atQueue?.shift())) {
      if (now - next.createdAt < 18000) return this.playAtelierReceipt(next);
    }
  },
  playAtelierReceipt(row) {
    const g = giftFor(row.id);
    if (!g) return;
    this.showAtelierFilm({
      kind:g === friend ? "box" : "gift", code:g.showKey, name:row.name,
      sender:row.sender, caption:row.sender + " 送给 " + row.to,
    });
  },
  showAtelierFilm(film) {
    if (this.data.atFilm || this.data.atPreparing || this.data.atTab === "confirm") return;
    clearTimeout(this._atEnd);
    this._atPainted = false;
    const n = (this.data.atFrame || 0) + 1;
    const members = film.code === "wishes" ? this.data.members.map(m => ({name:m.name})) : [];
    // 仅主动预览允许等待高清图。对局中的自动播报仍按原时限退出。
    const preview = this.data.sheet === "atelier" || this.data.sheet === "result";
    const cover = preview && film.kind === "gift" ? gifts.find(g=>g.showKey===film.code)?.src : "";
    this.setData({ atFilm:{ ...film,members,cover:cover || "" }, atFrame:n, atFilmWaiting:preview });
    this._atEnd = setTimeout(() => this.closeAtelierFilm(), preview ? 115000 : 9000);
    this._atEnd.unref?.();
  },
  atelierFilmReady(e) {
    if (this._atPainted || Number(eventData(e).n) !== this.data.atFrame || !this.data.atFilm) return;
    this._atPainted = true;
    if (this.data.atFilmWaiting) this.setData({ atFilmWaiting:false });
    clearTimeout(this._atEnd);
    this._atEnd = setTimeout(() => this.closeAtelierFilm(), ["gift","box"].includes(this.data.atFilm.kind) ? 4700 : 3850);
    this._atEnd.unref?.();
  },
  atelierFilmError(e) {
    if (Number(eventData(e).n) !== this.data.atFrame || !this.data.atFilm) return;
    toast(this.data.atFilm.name + " · 插画暂未加载");
    this.closeAtelierFilm();
  },
  closeAtelierFilm(e) {
    if (!this.data.atFilm || (e && Number(eventData(e).n) !== this.data.atFrame)) return;
    clearTimeout(this._atEnd);
    this.setData({ atFilm:null, atFilmWaiting:false });
    this.playNextAtelier();
  },
  replayAtelier(e) {
    if (!panelActive(this.data,"gifts")) return;
    const receipt = this.data.atHistory.find(x => x.seq === Number(eventData(e).seq));
    if (receipt) this.playAtelierReceipt(receipt);
  },
  previewAtelierGift() {
    if (!panelActive(this.data,"gifts")) return;
    const g = this.data.atGift;
    this.showAtelierFilm({ kind:"gift", code:g.showKey, name:g.name, caption:"免费预览 · 未发送" });
  },
  previewAtelierLook(e) {
    if (!panelActive(this.data,"profile")) return;
    const kind = eventData(e).kind;
    const p = this.data.atPerson, code = this.data.atLooks[p?.id]?.[kind];
    if (code && (kind === "entry" || kind === "win"))
      this.showAtelierFilm({ kind, code, name:p.name, caption:kind === "entry" ? "入场动画" : "获胜特效" });
  },
  openAtelierProfile(e) {
    if (previewBlocked(this.data)) return;
    if (!this.api?.token) return this.loginProps();
    if (!this.data.atWardrobe || !inRoom(this)) return;
    const d = this.data;
    const person = playerById(d, eventData(e).id ?? d.self?.id);
    if (!person) return;
    this.setData({ ...panel(this,"profile"), atPerson:person });
  },
  openAtelierGifts(e) {
    if (previewBlocked(this.data) || !allowed(this) || !canSpend(this)) return;
    const kind = eventData(e).kind, gift = giftFor(eventData(e).id);
    this.setData({ ...panel(this,kind === "friend" ? "friend" : "gifts"),
      ...(gift && gift !== friend ? { atGift:gift } : {}), atLoading:true });
    this.readAtelier(true);
  },
  chooseAtelierGift(e) {
    if (!panelActive(this.data,"gifts")) return;
    this.selectAtelierGift(eventData(e).id);
  },
  chooseAtelierWish(e) {
    if (!panelActive(this.data,"friend")) return;
    const wish = eventData(e).wish;
    if (this.data.atWishes.includes(wish)) this.setData({ atWish:wish });
  },
  previewAtelierBox() {
    if (!panelActive(this.data,"friend")) return;
    this.showAtelierFilm({kind:"box", code:"friend", name:this.data.atWish, caption:"免费预览 · 未送出"});
  },
  replayAtelierWinner() {
    const d = this.data, hand = d.hand;
    if (!hand?.ended || hand.rematch || d.sheet !== "result") return;
    const code = d.atLooks[hand.players[hand.winners[0]]?.id]?.win;
    if (code || d.atTheme?.id) this.showAtelierFilm({ kind:code ? "win" : "table", code:code || d.atTheme.id,
      name:hand.result.winner, caption:"第 " + hand.number + " 局 · 本局赢家" });
  },
  prepareAtelier(e) {
    const d = this.data;
    if (!canSpend(this) || d.atPending || d.atPreparing || d.atFilm || d.atLoading || d.atIssue || d.sheet !== "atelier") return;
    const who = eventData(e).id;
    const target = d.atTab === "friend" && d.atRecipients.find(m => String(m.id) === String(who));
    const g = d.atTab === "report" && !d.atPoster && this.room.final ? premium :
      d.atTab === "gifts" ? d.atGift : target ? friend : null;
    if (!g || g === premium && (!d.atPreview || !d.atExtras)) return;
    const order = { ...g, from:d.atTab, recipientId:target ? String(target.id) : "",
      recipient:target ? target.name : "全桌牌友", roomId:this.room.code,
      wish:target ? d.atWish : "", itemId:g === premium ? "tool-poster" : "gift-" + g.showKey };
    this.setData({ atOrder:order, atTab:"confirm", atIssue:"" });
  },
  cancelAtelierOrder() {
    const order = this.data.atOrder;
    if (!this.data.atPending && order) {
      this._atArtRequest = null;
      this.setData({ atTab:order.from, atOrder:null, atIssue:"", atPreparing:"" });
    }
  },
  async placeAtelierOrder() {
    const { atOrder:order, atPending, atTab, sheet } = this.data;
    if (atPending || this.data.atPreparing || sheet !== "atelier" || atTab !== "confirm" || !canSpend(this) || !order ||
        order.roomId !== this.room.code || !this.live()) return;
    if (order.recipientId && !playerById(this.data, order.recipientId)) {
      this.setData({ atIssue:"好友已离桌，请重新选择" });
      return;
    }
    const epoch = this._atEpoch;
    if (order.from === "report" && !this.data.atExtras) return;
    const payload = { roomId:order.roomId, id:order.itemId, expectedPrice:order.price, days:0,
      ...(order.recipientId ? {recipientId:order.recipientId, wish:order.wish} : {}) };
    const key = JSON.stringify(payload);
    // Preserve the same idempotency key across a dropped response, hide/show
    // and re-opening the sheet, until the server returns a definite answer.
    if (!this._atUncertain) this._atUncertain = new Map();
    if (!this._atUncertain.has(key)) {
      // A report already has a successfully rendered preview. A lost purchase
      // response must be retried with its original key even on a weak network.
      if (order.showKey) {
        const ready = await prepareArt(this, order.itemId);
        if (!valid(this, order.roomId, epoch) || !canSpend(this) || this.data.sheet !== "atelier" ||
          this.data.atTab !== "confirm" || this.data.atOrder !== order) return;
        if (ready === null) return this.setData({atIssue:"礼物加载中，未扣分。请稍后重新确认送出。"});
        if (!ready) return this.setData({atIssue:"礼物加载失败，未扣分。请再次确认送出以重试。"});
        if (order.recipientId && !playerById(this.data, order.recipientId))
          return this.setData({atIssue:"好友已离桌，请重新选择"});
      }
      this._atUncertain.set(key, atelier.requestId());
    }
    const showingOrder = () => this.data.sheet === "atelier" && this.data.atTab === "confirm" && this.data.atOrder === order;
    this.setData({ atPending:true, atIssue:"" });
    try {
      const state = await atelier.buy({ ...payload, requestId:this._atUncertain.get(key) });
      if (!valid(this, order.roomId, epoch)) return;
      this._atUncertain.delete(key);
      this._atRead = null;
      const patch = { atPending:false, atBalance:state.balance };
      if (order.from === "report") patch.atPoster = true;
      if (showingOrder())
        Object.assign(patch, {atOrder:null}, order.from === "report" ? { atTab:"report" } : { sheet:"", atTab:"" });
      this.setData(patch);
      toast(order.from === "report" ? "已兑换本场战报" : "礼物已送出");
    } catch (e) {
      if (!valid(this, order.roomId, epoch)) return;
      if (errors[e.code]) this._atUncertain.delete(key);
      if (showingOrder()) {
        this.setData({ atPending:false, atIssue:errors[e.code] || "发送结果待确认，可重试核对，不会重复扣分" });
        if (e.code === "atelier_owned" && order.from === "report") this.cancelAtelierOrder();
      } else {
        this.setData({ atPending:false });
        toast(errors[e.code] || "兑换结果待确认，请稍后核对");
      }
    }
    if (valid(this, order.roomId, epoch)) this.readAtelier(true);
  },
  retryAtelierRead() {
    this.setData({ atLoading:true, atIssue:"" });
    this.readAtelier(true);
  },
};
module.exports = { atelierData, atelierMethods, wardrobe, receipts, themeDetails, artwork };
