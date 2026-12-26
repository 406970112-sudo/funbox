const P = require("../../utils/table-props");
const { getAccessToken, getAuthErrorMessage, loginWithWeChat } = require("../../utils/auth");
const { requestId } = require("../../utils/battle-api");
const interactions = require("./interactions");
const { panelData, panelSize, railOffset } = require("./panel");
const { toast, pick, prefs } = P;
const dataId = e => e.currentTarget.dataset.id;
const roomRef = g => g && (g.roomId || (g.match && g.chatId) || g.code);
// 麻将的竖屏布局将整张桌面顺时针转过 90°。测得的是窗口坐标，画布使用桌面坐标。
function anchor(r,desk) {
  const x = r.left+r.width/2, y = r.top+r.height/2;
  if (!desk) return {x,y,w:r.width,h:r.height};
  if (desk.rotate) return {x:desk.width/2+y-desk.y,y:desk.height/2-x+desk.x,w:r.height,h:r.width};
  return {x:desk.width/2+x-desk.x,y:desk.height/2+y-desk.y,w:r.width,h:r.height};
}
function tableBalance(g, receipt) {
  if (receipt && receipt.version > g.version) return receipt.balance;
  const me = g.match.players[g.matchId];
  if (!me || me.exit || me.leaving) return 0;
  const paid = g.table?.net && !g.table.done ? Math.max(0,-g.table.net[g.me])
    : g.hand?.turn >= 0 ? (g.hand.players[g.me]?.reserved ?? g.hand.players[g.me]?.paid) || 0 : 0;
  return Math.max(0,me.balance - paid);
}
Component({
  properties: { desk:{type:Object,value:null} },
  data: { mode: "", tab:"全部", editTab:"全部", scrollTop:0, list: [], quick: [], effects: [], pairs: [], reply: null, chosen: null, slots: [], indexPicked: -1, moving:-1, hover:-1, presets: [], balance: 0 },
  lifetimes: {
    attached() { this.audio = new P.PropAudio(); this.timers = new Set(); this.scrolls = {}; this.serial = 0; this.generation = 0; },
    ready() { this.triggerEvent("stageavailable"); },
    detached() { this.pause(); this.page = null; },
  },
  pageLifetimes: {
    resize() { this.bounds = null; this.close(true); this.clearFx(); },
  },
  methods: {
    ...interactions,
    noop() {},
    preferredTab() {
      const saved = prefs();
      return saved[this.group+"Tab"] || saved[this.legacyGroup+"Tab"] || "全部";
    },
    sync(page, g, board, status) {
      const ref = roomRef(g);
      if (!ref || !g.members || g.viewer) {
        if (this.ref) { this.pause(); this.ref = ""; }
        return;
      }
      const changed = this.ref !== ref;
      const rejoin = changed || this.paused || this.epoch !== g.voiceEpoch;
      const enteringPeek = status.peeking && !this.status?.peeking;
      this.status = status;
      this.page = page;
      this.game = g;
      if (changed || !g.match || this.tableReceipt?.version <= g.version) this.tableReceipt = null;
      this.board = board;
      this.legacyGroup = board ? "board" : "cards";
      this.group = P.gameKey(page, board);
      const d = page.data;
      const round = board ? g.round : g.table?.number ?? g.hand?.number;
      if (!changed && (round !== this.round || this.epoch!==g.voiceEpoch)) {
        if (this.counter || this.data.reply) this.close(true);
        this.clearFx();
      }
      if (changed || round !== this.round) {
        this.deferred = null;
        this.counter = null;
        this.round = round;
        this.muted = false;
        page.setData({ propMuted:false });
      }
      if (changed) {
        this.bounds = null;
        this.close();
        this.clearFx();
        this.cursor = 0;
        this.target = this.retry = null;
        this.times = []; this.propUntil = this.stickerUntil = 0;
        this.draft = page.propDraft?.ref === ref ? page.propDraft.draft : null;
        this.cat = null;
        this.ref = ref;
        this.setData({ board, holdem: !!d.holdem, draft: !!this.draft, tab:this.preferredTab() });
        page.setData({ propHistory: [], propDot: this.draft?.seat ?? null, propTarget:null, propTray:false });
      }
      if (rejoin) {
        this.deferred = null;
        this.epoch = g.voiceEpoch;
        this.resume();
      } else if (g.match && tableBalance(g,this.tableReceipt) !== this.data.balance) {
        this.render();
      }
      const locked = status.mine || status.urgent || status.blocked || !!status.peeking || !!d.duel || !!d.disconnected;
      const layoutChanged = !board && (this.scene !== d.mode || this.count !== d.count);
      this.scene = d.mode;
      this.count = d.count;
      const interrupt = locked || (rejoin && !changed) || layoutChanged;
      if (interrupt || (this.target && !this.validTarget()) || d.sheet || d.chatOpen || d.moreOpen) {
        if (this.data.mode || this.data.reply || this.target) this.close(true);
      }
      if (locked !== d.propBlocked) page.setData({ propBlocked: locked });
      if (enteringPeek || (locked && this.peekQueue && this.incoming?.size)) {
        // 已发出的测量回调、音效和命中定时器也要让位给手牌。
        this.holdIncoming();
        this.clearFx(true);
      } else if (locked && (this.data.effects.length || this.data.reply)) {
        this.clearFx(!status.blocked && !d.disconnected);
      }
      if (status.blocked || d.disconnected) this.peekQueue = null;
      if (this.audio?.player) {
        const gain = this.gain();
        if (!gain) this.audio.stop();
        else if (this.audio.player.volume !== gain) this.audio.player.volume = gain;
      }
      if (!locked && this.deferred && this.available()) {
        const {m,at,member} = this.deferred;
        this.deferred = null;
        if (g.members[m.seat]?.id===member) this.handleEvent(m,m.at+Date.now()-at,true);
      }
      if (!locked && this.peekQueue?.length && !this.incoming?.size && this.available() && !this.data.busy &&
          !this.data.mode && !this.data.effects.length && !d.voicePanel && !d.chatQuickOpen) this.replayPeek();
      if (board && rejoin && g.phase === "playing") this.pull();
    },
    validTarget() {
      const t = this.target, g = this.game;
      const p = t && g?.members[t.seat];
      return p && p.id === t.id && t.seat !== g.me && t.epoch === g.voiceEpoch && !g.scheduled?.includes(p.id) && !p.leaving;
    },
    available() {
      const d = this.page?.data;
      if (!d || !this.status || this.paused || d.duel || d.chatOpen || d.sheet || d.moreOpen || d.disconnected || this.status.mine || this.status.blocked) return false;
      if (this.page._tplRuntime && !this.page._tplRuntime.live()) return false;
      return !this.status.urgent && !this.status.peeking;
    },
    resume() {
      if (!this.page || (this.page._tplRuntime && !this.page._tplRuntime.live())) return;
      this.paused = false;
      this.page.setData({ propPrefs: prefs(), propGuest: !getAccessToken() });
      this.render();
      this.refresh();
    },
    pause() {
      if (this.page) this.page.propDraft = this.draft ? { ref:this.ref,draft:this.draft } : null;
      this.paused = true;
      clearTimeout(this.coolTimer);
      this.fetchSeq = (this.fetchSeq || 0) + 1;
      this.close(true);
      this.clearFx();
      this.audio?.destroy();
    },
    async refresh() {
      const runtime = this.page?._tplRuntime;
      if (runtime && !runtime.live()) return;
      const seq = this.fetchSeq = (this.fetchSeq || 0) + 1;
      try {
        const cat = await P.catalog();
        if (this.paused || seq !== this.fetchSeq || (runtime && !runtime.live())) return;
        this.cat = cat;
      } catch (_) { /* Free reactions work even when catalog retrieval fails. */ }
      if (seq === this.fetchSeq && !this.paused && (!runtime || runtime.live())) this.render();
    },
    // 牌桌底栏在原操作区上方浮动，展开时给最下方的玩家和倒计时留出空间。
    measureTray() {
      const page = this.page, gen = this.generation;
      const desk = this.data.desk;
      if (desk) {
        this.bounds = null;
        const dock = Math.min(78,Math.max(54,desk.width*.087));
        const full = Math.min(366,desk.height*.49);
        const rows = full >= 182 ? 2 : 1;
        const row = Math.max(48,(full-73-2*(rows-1)-.5)/rows);
        const icon = Math.min(47,Math.max(21,row-28));
        this.dockHeight = dock;
        this.setData({trayStyle:`--dock:${dock}px;--full:${full}px;--header:37px;--tabs:33px;--row:${row}px;--icon:${icon}px;--pick:${Math.min(41,desk.width*.046)}px`});
        return;
      }
      if (!page?.createSelectorQuery) return;
      const query = page.createSelectorQuery();
      query.select(this.scene === "lobby" ? ".lobby-dock" : ".dock").boundingClientRect();
      query.selectAll(this.data.holdem ? ".h-holding" : ".holding, .turns").boundingClientRect();
      const dense = this.count >= (this.data.holdem ? 5 : 6);
      if (dense) query.select(".board").boundingClientRect();
      query.exec(([dock, seats, board]) => {
        if (gen !== this.generation || this.page !== page || !page.data.propTray) return;
        const {windowHeight:h, windowWidth:w, screenHeight, safeArea} = wx.getWindowInfo();
        const safe = safeArea && screenHeight ? Math.max(0,screenHeight-safeArea.bottom) : 0;
        const height = this.scene==="lobby" ? Math.max(dock?.height || 0,124+safe) : dock?.height || 124+safe;
        this.dockHeight = height;
        const bottom = Math.max(0,...(seats || []).map(r=>r.bottom));
        this.bounds = { height, bottom:dock?.bottom || h, seat:bottom };
        this.setData({trayStyle:"", ...panelSize(this.data,this.bounds)});
        if (board && bottom) {
          // 多人桌下排座位靠近语音和聊天入口，给这两个入口及速发键分配剩余空间。
          const gap = board.bottom-bottom;
          const width = Math.max(35,Math.min(50,w*.13,(gap-29)/1.15));
          const quick = Math.max(18,Math.min(28,gap-width*1.15-9));
          const rest = gap-width*1.15-quick;
          const y = Math.max(2,Math.min(31,rest*.53));
          const trigger = y+width*1.15+Math.max(2,Math.min(10,rest*.23));
          page.setData({ propSpacing:`--voice-key:${width}px;--prop-y:${y}px;--prop-trigger:${trigger}px;--prop-size:${quick}px` });
        }
      });
    },
    display(mode, patch = {}) {
      const tray = ["quick","reply","result"].includes(mode) || (!this.board && mode === "all");
      const expanded = !this.board && mode==="all";
      const page = this.page;
      if (page && (!!page.data.propTray !== tray || !!page.data.propExpanded !== expanded)) {
        const opening = tray && !page.data.propTray;
        const layout = { propTray:tray };
        if (!this.board) {
          layout.propExpanded = expanded;
          if (!tray) layout.propSpacing = "";
        }
        page.setData(layout);
        if (this.board && !this.paused) page.layoutBoard?.(page.data.zoom);
        if (!this.board && opening) this.measureTray();
      }
      this.stopPreview();
      const preserveReply = mode==="login" || mode==="unlock";
      this.setData({ mode, reply:preserveReply ? this.data.reply : null, ...patch });
      if (mode) this.render();
      this.keepAlive();
    },
    render() {
      const list = P.choices(this.cat, this.board, this.group);
      const pairs = P.combinations(list, this.board, this.group);
      const walletBalance = this.cat?.balance || 0;
      const tablePoints = !!this.game?.match && !this.board;
      const balance = tablePoints ? tableBalance(this.game,this.tableReceipt) : walletBalance;
      const guest = !getAccessToken();
      const freeOnly = !this.board && (guest || !balance);
      const presets = P.options(list, this.board, this.group, freeOnly);
      const preferences = prefs();
      const saved = pick(list, preferences[this.group] || preferences[this.legacyGroup]);
      const defaults = pick(list, presets[0]?.ids);
      const quick = saved.length ? saved : defaults.length ? defaults : list.slice(0,6);
      // 仅订阅预览的牌桌需要这三个图标，编辑草稿不影响已保存的顺序。
      const preview = this.page?.data.propPreview;
      if (preview && (preview.length !== Math.min(3,quick.length) || preview.some((p,i)=>p.id !== quick[i].id))) {
        this.page.setData({ propPreview:quick.slice(0,3) });
      }
      const d = this.draft, slots = pick(list, d?.order);
      const tabs = P.tabs(list,this.board);
      const active = !this.data.mode || this.data.mode==="quick" ? this.preferredTab() : this.data.tab;
      const tab = active === "可用" || (pairs.length && active==="组合技") || tabs.includes(active) ? active : "全部";
      const editTab = tabs.includes(d?.tab) ? d.tab : "全部";
      const shelf = P.filter(list, editTab).filter(p => !slots.some(s => s.id === p.id));
      const library = P.filter(list, tab, balance).map(p => ({ ...p, saved:quick.some(q => q.id === p.id) }));
      const selected = list.find(p => p.id === this.data.chosen?.id);
      const chosen = selected && (this.data.mode !== "all" || library.some(p => p.id === selected.id)) ? selected : null;
      const reply = this.data.reply;
      // 棋盘上的比心是专用回敬，不进入普通贴纸列表。
      const offered = reply?.pair?.to || reply?.id;
      const replyItem = this.board && reply?.pair?.to==="heart" ? P.item("heart") :
        (reply && list.find(p=>p.id===offered)) || null;
      const wait = chosen ? this.waitFor(chosen) : 0;
      clearTimeout(this.coolTimer);
      if (wait > 0 && this.data.mode) this.coolTimer = setTimeout(() => this.render(), wait);
      const fields = { list, quick, pairs, counter:this.counter||null, presets, slots, shelf, tabs, tab, editTab, library, chosen, balance, walletBalance, tablePoints, replyItem,
        saved:quick.some(q => q.id === chosen?.id), scrollTop:this.scrolls[tab] || 0,
        blanks:[1,2,3,4,5,6].slice(slots.length), indexPicked:d ? d.index : -1, canUndo:!!d?.undo.length,
        draft:!!d, guest, offline:!this.cat, cooling:wait > 0, fast:this.board && preferences.fast===true };
      const state = { ...this.data, ...fields };
      fields.pay = P.payment(state);
      if (state.mode) Object.assign(fields,panelData(state,this.bounds));
      if (this.data.mode === "edit") {
        const order = slots.map(p=>p.id).join();
        fields.activePreset = presets.findIndex(p=>p.ids.join() === order);
      }
      if (this.data.review && (!chosen || this.data.library.map(p=>p.id).join()!==library.map(p=>p.id).join())) this.stopPreview();
      this.setData(fields);
    },
    measure(cb) {
      const page = this.page, ref = this.ref;
      if (!page?.createSelectorQuery) return;
      const query = page.createSelectorQuery();
      query.selectAll(".prop-anchor").boundingClientRect();
      query.select(this.data.holdem?".h-mine":".my-hand").boundingClientRect();
      query.exec(([rects,hand]) => {
        if (this.paused || ref !== this.ref) return;
        const points = {};
        for (const r of rects || []) {
          if (r.width && r.height && r.dataset.propSeat!=null) points[r.dataset.propSeat] = anchor(r,this.data.desk);
        }
        if (!this.board && !this.data.desk && hand?.width && hand.height) {
          points[this.game.me] = {x:hand.left+hand.width/2,y:hand.top+hand.height/2,w:hand.width,h:hand.height};
        }
        cb(points);
      });
    },
    recipient(seat) {
      const d = this.page.data, name = this.game.members[seat].name;
      const player = this.board ? d.players?.find(p => p.seat === seat) : d.members?.[seat];
      return { name, initial:Array.from(name || "友")[0],
        photo:this.board || player?.photo ? player?.image || "" : "", presetKey:player?.presetKey || player?.fallback || "" };
    },
    open(seat, full = false) {
      if (this.status?.mine) return toast("请先完成本轮操作");
      if (!this.available() || this.data.busy) return;
      if (seat === this.target?.seat && !full) return this.close();
      if (seat === -1) { this.close(); return this.promptLogin(); }
      const p = this.game.members[seat];
      if (!p || seat === this.game.me || p.leaving || this.game.scheduled?.includes(p.id)) return;
      const expanded = !this.board && (full || this.data.mode==="all");
      if (!expanded || this.data.mode!=="all") this.close();
      this.target = { seat, name:p.name, id:p.id, epoch:this.epoch };
      this.page.setData({ propTarget:seat });
      this.display(expanded ? "all" : "quick", { ...this.recipient(seat), chosen:null, receipt:null, feedback:"" });
      if (!this.cat) this.refresh();
    },
    back() {
      if (this.data.mode !== "all" || this.data.busy) return;
      this.counter = null;
      if (!this.validTarget()) return this.close();
      if (this.fallbackTab) {
        const tab = this.fallbackTab;
        this.fallbackTab = null;
        return this.display("all", { tab, chosen:null, feedback:"" });
      }
      this.display("quick", { chosen:null, feedback:"", tab:this.preferredTab() });
    },
    keepAlive() {
      clearTimeout(this.idle);
      const { mode, busy, chosen, receipt, reply } = this.data;
      // 回敬使用消息的剩余时间。触摸、试看、解锁返回都不重置这十秒。
      if (mode==="reply" && reply && !reply.trial) {
        const left = reply.until-Date.now();
        if (left<=0) {
          if (!busy) this.close(true);
          return;
        }
        const seconds = Math.ceil(left/1000);
        if (seconds!==this.data.seconds) this.setData({seconds});
        this.idle = setTimeout(()=>this.keepAlive(),left-(seconds-1)*1000);
        return;
      }
      const delay = mode!=="quick" || busy || this.pressed ? 0 :
        receipt ? 3000 : this.board && !chosen ? 5000 : 0;
      if (delay!==this.data.delay) this.setData({ delay });
      if (delay) this.idle = setTimeout(() => this.close(true), delay);
    },
    outside() {
      if (["quick","reply"].includes(this.data.mode) || (!this.board && this.data.mode==="all")) this.close();
    },
    close(forced = false) {
      this.generation++;
      clearTimeout(this.idle);
      clearTimeout(this.coolTimer);
      clearTimeout(this.sentTimer);
      this.drag = null;
      if (this.pressed && forced === true && this.page) this.page.propInterrupted = true;
      this.pressed = false;
      if (this.page) this.page.setData({ propTarget:null, propDot:this.draft?.seat ?? null });
      this.counter = null;
      this.target = this.returnTo = this.fallbackTab = this.beforeLock = this.grab = null;
      this.display("", { chosen:null, receipt:null, sent:false, feedback:"", hover:-1, moving:-1, pending:"", toPin:null,
        tab:this.preferredTab() });
    },
    press() { this.pressed = true; this.keepAlive(); },
    release() { this.pressed = false; this.keepAlive(); },
    shrink() {
      if (this.data.busy || Date.now()<this.gripUntil) return;
      if (this.data.mode==="all") this.back();
      else this.close();
    },
    dragGrip(e) { this.grab=e.touches[0]; },
    cancelGrip() { this.grab=null; },
    dropGrip(e) {
      const point=e.changedTouches?.[0], start=this.grab;
      this.grab=null;
      if (!point || !start || this.data.busy) return;
      const dy=this.data.desk?.rotate ? start.clientX-point.clientX : point.clientY-start.clientY;
      if (dy>24) this.shrink();
      else if (dy< -24 && this.data.mode==="quick") this.all();
      else return;
      this.gripUntil=Date.now()+300;
    },
    profile() {
      if (!this.data.holdem || !this.validTarget() || this.data.busy) return;
      const seat = this.target.seat;
      this.close();
      this.page.openSheet("person", seat);
    },
    canEdit() {
      if (this.status?.mine || this.status?.blocked) { toast("请先完成本轮操作"); return false; }
      return !!this.page && !this.paused && !this.data.busy;
    },
    all(chosen) {
      if (!this.available() || !this.canEdit() || !this.validTarget()) return;
      if (!chosen?.id) chosen = null;
      const tab = this.data.tab==="组合技" || (chosen && !this.data.library.some(p=>p.id===chosen.id)) ? "全部" : this.data.tab;
      this.display("all", { chosen, tab, receipt:null, feedback:"",anchor:chosen?"prop-"+chosen.id:"" });
      if (chosen && this.board) this.setData({anchor:"prop-"+chosen.id},()=>{
        if (this.data.chosen?.id===chosen.id && this.data.mode==="all") this.preview();
      });
    },
    category(e) {
      const tab = dataId(e);
      if (!["all","edit"].includes(this.data.mode) || this.data.busy || !this.data.tabs.includes(tab)) return;
      if (this.data.mode === "edit") {
        this.draft.tab = tab;
        this.setData({ pending:"", shelfAnchor:"" }, () => this.setData({ shelfAnchor:"candidates" }));
        return this.render();
      }
      this.fallbackTab = null;
      prefs({ [this.group+"Tab"]:tab });
      this.display("all", { tab, chosen:null, feedback:"" });
    },
    scroll(e) {
      const tab=dataId(e);
      this.scrolls[tab]=e.detail.scrollTop;
      const { mode, chosen, review, busy, previewFx, rail }=this.data;
      if (mode!=="all" || tab!==this.data.tab) return;
      if (rail) {
        const railTop=railOffset(rail,e.detail.scrollTop);
        if (railTop!==this.data.railTop) this.setData({railTop});
      }
      if (!chosen || (!this.board && !previewFx) || review || busy || this.checkingScroll || !this.createSelectorQuery) return;
      this.checkingScroll=true;
      const q=this.createSelectorQuery();
      q.select(".collection").boundingClientRect();
      q.select(".picked").boundingClientRect();
      q.exec(([pane,item])=>{
        this.checkingScroll=false;
        if (!pane || !item || this.data.mode!=="all" || this.data.tab!==tab || this.data.chosen?.id!==chosen.id ||
            this.data.review || this.data.busy || (item.bottom>pane.top && item.top<pane.bottom)) return;
        this.stopPreview();
        this.setData({chosen:null});
        this.render();
      });
    },
    pin(e) {
      if (this.data.mode !== "all" || !this.canEdit() || !this.validTarget()) return;
      if (this.counter || this.data.review) return;
      const id = e?.currentTarget?.dataset?.id || this.data.chosen?.id;
      const p = this.data.library.find(q => q.id === id);
      if (!p) return;
      if (e?.type === "longpress") this.ignoreTap = Date.now()+350;
      if (p.saved) return toast("已在常用栏中");
      if (this.data.quick.length < 6) return this.savePin(p, this.data.quick.length);
      this.display("replace", { toPin:p });
    },
    replace(e) {
      const i = +dataId(e);
      if (this.data.mode !== "replace" || !this.data.quick[i] || !this.canEdit()) return;
      this.savePin(this.data.toPin, i);
    },
    savePin(p, i) {
      const order = this.data.quick.map(q => q.id);
      if (!p || !this.validTarget() || order.includes(p.id) || !this.data.list.some(q => q.id === p.id)) return this.cancelPin();
      const old = order[i];
      order[i] = p.id;
      prefs({ [this.group]:order });
      const d = this.draft;
      if (d && !d.order.includes(p.id)) {
        const slot = d.order.indexOf(old);
        d.order[slot >= 0 ? slot : d.order.length < 6 ? d.order.length : i] = p.id;
      }
      this.display("all", { chosen:p, toPin:null, feedback:"" });
      toast("已加入常用");
    },
    cancelPin() { if (this.data.mode === "replace") this.display("all", { toPin:null }); },
    edit(e) {
      if (e?.type === "longpress") this.ignoreTap = Date.now()+350;
      if (!this.canEdit() || !this.available() || this.counter) return;
      const resumed = !!this.draft;
      if (!this.draft) {
        const order = this.data.quick.map(p=>p.id);
        this.draft = { order, undo:[], index:e?.type === "longpress" ? order.indexOf(dataId(e)) : -1,
          seat:this.target?.seat ?? (this.game.me ? 0 : 1) };
      }
      this.page.setData({ propDot:null });
      if (e?.returnSheet) this.returnTo = { sheet:e.returnSheet };
      else if (this.data.mode === "all") this.returnTo = { id:this.data.chosen?.id };
      this.display("edit", { chosen:null, resumed, receipt:null, feedback:"" });
    },
    change(order, index = -1) {
      const d = this.draft;
      if (!d || this.data.mode !== "edit" || !this.canEdit()) return;
      if (order.join() !== d.order.join()) {
        d.undo.push({ order:d.order, index:d.index });
        if (d.undo.length > 32) d.undo.shift();
      }
      d.order = order;
      d.index = index;
      this.setData({ pending:"" });
      this.render();
    },
    undo() {
      const d = this.draft;
      if (!d?.undo.length) return;
      Object.assign(d, d.undo.pop());
      this.setData({ pending:"" });
      this.render();
    },
    preset(e) { this.change(this.data.presets[dataId(e)].ids.slice()); },
    slot(e) {
      if (!this.draft || this.suppress) return;
      const i = +dataId(e), order = this.data.slots.map(p=>p.id);
      if (this.data.pending) { order[i] = this.data.pending; this.change(order); return; }
      this.draft.index = this.draft.index === i ? -1 : i;
      this.render();
    },
    remove(e) {
      const order = this.data.slots.map(p=>p.id);
      order.splice(+dataId(e),1);
      this.change(order);
    },
    candidate() {
      this.setData({ indexPicked:-1, shelfAnchor:"" }, () => this.setData({shelfAnchor:"candidates"}));
      if (this.draft) { this.draft.index = -1; this.draft.tab = "全部"; this.render(); }
    },
    add(e) {
      const id = dataId(e), order = this.data.slots.map(p=>p.id);
      if (this.data.indexPicked >= 0) order[this.data.indexPicked] = id;
      else if (order.length < 6) order.push(id);
      else { this.setData({ pending: this.data.pending === id ? "" : id }); return; }
      this.change(order);
    },
    move(e) {
      const from = this.data.indexPicked, to = from + Number(dataId(e));
      const order = this.data.slots.map(p=>p.id);
      if (from >= 0 && to >= 0 && to < order.length) this.change(P.reorder(order,from,to),to);
    },
    startDrag(e) {
      this.press();
      const drag = this.drag = { from:+dataId(e), start:e.touches[0] };
      this.createSelectorQuery().selectAll(".slot").boundingClientRect(rects => {
        if (this.drag === drag) drag.rects = rects;
      }).exec();
    },
    dragOver(e) {
      const drag = this.drag, t = e.touches[0];
      if (!drag?.rects || !t || !this.draft) return;
      if (Math.hypot(t.clientX-drag.start.clientX,t.clientY-drag.start.clientY)<7 && !drag.moved) return;
      drag.moved = true;
      drag.to = drag.rects.findIndex(r=>t.clientX>=r.left && t.clientX<=r.right && t.clientY>=r.top && t.clientY<=r.bottom);
      const dx=t.clientX-drag.start.clientX, dy=t.clientY-drag.start.clientY;
      this.setData({ moving:drag.from, hover:drag.to, ...(this.data.desk?.rotate ? {dx:dy,dy:-dx} : {dx,dy}) });
    },
    drop(e) {
      const drag = this.drag;
      this.drag = null;
      this.release();
      if (!drag?.moved) return;
      this.suppress = true;
      setTimeout(() => { this.suppress = false; }, 250);
      this.setData({ moving:-1, hover:-1 });
      if (e.type !== "touchcancel" && drag.to >= 0) {
        this.change(P.reorder(this.data.slots.map(p=>p.id), drag.from, drag.to), drag.to);
      }
    },
    backdrop(e) {
      if (this.data.busy) return;
      if (this.data.mode === "replace") return this.cancelPin();
      if (this.data.mode === "edit") { this.close(); return toast("已暂存，可继续编辑"); }
      if (this.data.mode !== "all" || !e.detail) return this.close();
      const gen = this.generation;
      this.measure(points => {
        if (gen !== this.generation || this.data.mode !== "all") return;
        const seat = Object.keys(points).find(k => {
          const a = points[k];
          return Math.abs(e.detail.x-a.x) <= a.w/2 && Math.abs(e.detail.y-a.y) <= a.h/2;
        });
        if (seat != null && +seat !== this.game.me) this.open(+seat);
        else this.close();
      });
    },
    finish(e) {
      if (this.data.mode !== "edit" || !this.draft || this.status.mine) return;
      if (dataId(e) === "save") {
        if (!this.data.slots.length) return toast("至少保留一个常用动作");
        prefs({ [this.group]:this.data.slots.map(p=>p.id) });
      }
      this.draft = this.page.propDraft = null;
      this.page.setData({ propDot:null });
      // 只有主动保存或取消才回到设置。回合抢占会直接 close，保留草稿。
      if (this.returnTo?.sheet) {
        const sheet = this.returnTo.sheet;
        this.close();
        if (dataId(e) === "save") this.render();
        this.page.setData({ sheet });
        return;
      }
      if (dataId(e) !== "save" && this.returnTo && this.validTarget()) {
        const chosen = this.data.list.find(p=>p.id===this.returnTo.id) || null;
        this.returnTo = null;
        this.display("all", { chosen, pending:"" });
        return;
      }
      const seat = this.target?.seat;
      if (seat == null) return this.close();
      this.fallbackTab = null;
      this.display("quick", { chosen:null, pending:"", tab:this.preferredTab() });
    },
    promptLogin() {
      if (!this.available() || !this.canEdit() || getAccessToken()) return;
      this.beforeLogin = this.data.mode;
      this.display("login", { receipt:null });
    },
    skipLogin() {
      if (this.data.busy) return;
      if (this.board || !this.data.chosen || !this.validTarget()) return this.close();
      this.display("all", { tab:"免费", chosen:null, feedback:"" });
    },
    async login() {
      if (this.data.mode !== "login" || this.data.busy || !this.canEdit()) return;
      const gen = this.generation, page = this.page, id = this.data.chosen?.id;
      const runtime = page?._tplRuntime;
      if (!runtime?.live()) return;
      this.setData({ busy:true });
      try {
        const api = page.api;
        await loginWithWeChat({ isActive: () => this.page === page && page.api === api && !this.paused && gen === this.generation });
        if (this.page !== page || page.api !== api || this.paused || gen !== this.generation || page._tplRuntime !== runtime) return;
        // Keep the guest seat alive, but wait for account approval before using the wallet.
        api.pinWallet();
        await runtime.guestGameLogin();
        const active = () => gen === this.generation && !this.paused && this.page === page &&
          page.api === api && page._tplRuntime === runtime && runtime.live();
        if (!active()) return;
        page.setData({ propGuest:false });
        await this.refresh();
        if (!active()) return;
        if (!this.validTarget() || !id || !this.available()) return this.close();
        const chosen = this.data.list.find(p=>p.id===id);
        if (chosen && chosen.locked) this.display("unlock",{ chosen, feedback:"" });
        else if (this.data.reply) this.resumeReply();
        else if (chosen) this.display(this.beforeLogin === "all" ? "all" : "quick", { chosen, feedback:"" });
        else this.close();
      } catch (e) {
        if (gen === this.generation) toast(getAuthErrorMessage(e));
      } finally {
        if (this.page === page) {
          this.setData({busy:false});
          this.keepAlive();
        }
      }
    },
    // 牌桌点按即发。棋局付费道具默认先试看，主动开启快捷发送后才直发。
    speed(e) {
      if (!this.board || !this.page || this.paused) return;
      const page = this.page;
      const apply = fast => {
        if (this.page!==page || this.paused) return;
        const propPrefs = prefs({fast});
        page.setData({propPrefs});
        this.setData({fast});
      };
      if (!e.detail.value) return apply(false);
      this.setData({fast:false});
      page.setData({propPrefs:prefs()});
      wx.showModal({
        title:"开启快捷发送？",
        content:"棋局中点按已解锁的收费道具会直接发送并扣除标示的积分。永久解锁仍需确认。",
        confirmText:"确认开启",
        success:res=>{ if (res.confirm) apply(true); },
      });
    },
    quickBoard(p) {
      return !p.locked && (!P.price(p) || (this.data.fast && !this.data.guest && p.usePrice<=this.data.balance));
    },
    choose(e) {
      const {mode, busy, receipt, repeatable, chosen} = this.data;
      if (!["quick","all"].includes(mode) || busy || Date.now()<this.ignoreTap) return;
      const id = dataId(e);
      const items = mode==="quick" ? this.data.quick : this.data.library;
      const p = repeatable && receipt?.id===id ? chosen : items.find(item=>item.id===id);
      if (!p || !this.validTarget() || !this.available()) return;
      this.counter = null;
      if (!this.board) return this.sendCard(p);
      if (this.quickBoard(p)) return this.send(p,true);
      if (mode==="quick") return this.all(p);
      const selected = chosen?.id===id ? null : p;
      this.display("all", { chosen:selected, receipt:null, feedback:"" });
      if (selected) this.preview();
    },
    swapFree() {
      const {list, tab, balance} = this.data;
      this.counter = null;
      const next = this.board && !P.filter(list,"免费").length ? "可用" : "免费";
      if (!P.filter(list,next,balance).length) {
        this.close();
        return toast("积分不足，暂无可用道具");
      }
      if (tab!==next) this.fallbackTab = tab;
      this.display("all", {tab:next, chosen:null, receipt:null, feedback:""});
    },
    sendCard(p, reply) {
      if (this.board || !p || this.data.busy || !this.validTarget() || !this.available()) return;
      if (this.data.tablePoints && !this.game.hand && !p.locked && P.price(p) && P.price(p)===this.data.balance) {
        return toast("请为开局保留 1 积分");
      }
      return this.direct(p, reply);
    },
    direct(p, reply) {
      if (reply && Date.now()>=reply.until) {
        this.close();
        return toast("回敬已过期，未扣积分");
      }
      this.counter = null;
      this.stopPreview();
      if (p.locked) this.beforeLock = {mode:this.data.mode,tab:this.data.tab};
      if (P.price(p) && !getAccessToken()) {
        this.setData({ chosen:p });
        return this.promptLogin();
      }
      if (p.locked) return this.display("unlock", { chosen:p, receipt:null, feedback:"" });
      if (P.price(p)>this.data.balance) {
        this.swapFree();
        if (this.data.mode) toast(this.data.tablePoints ? "桌上积分不足，已切换道具" : "积分不足，已切换道具");
        return;
      }
      if (reply?.pair?.to===p.id) this.counter = { ...reply.pair, reference:reply.reference, until:reply.until };
      return this.send(p,true);
    },
    confirm() {
      const {mode, busy, pay, chosen} = this.data;
      if (this.data.review || busy || !chosen || pay.disabled || !this.available() || !this.validTarget()) return;
      if (mode==="unlock" ? !chosen.locked : !this.board || mode!=="all") return;
      if (pay.action === "login") return this.promptLogin();
      if (pay.action === "close") return this.close();
      if (pay.action === "swap") return this.swapFree();
      if (chosen.locked && mode!=="unlock") {
        this.beforeLock = {mode,tab:this.data.tab};
        return this.display("unlock",{chosen});
      }
      return this.send(chosen,true);
    },
    cancelUnlock() {
      if (this.data.mode!=="unlock" || this.data.busy) return;
      if (this.data.reply) return this.resumeReply();
      const prev = this.beforeLock;
      this.beforeLock = null;
      const chosen = this.board ? this.data.chosen : null;
      this.display(prev?.mode==="quick" ? "quick" : "all", {
        chosen, tab:prev?.tab || this.data.tab, receipt:null, anchor:chosen ? "prop-"+chosen.id : "",
      });
    },
    resumeReply() {
      const reply = this.data.reply;
      this.counter = null;
      if (!reply || reply.until<=Date.now()) return this.close();
      this.display("reply", {reply, chosen:null, receipt:null});
    },
    reply(e) {
      const r = this.data.reply, action = e?.currentTarget?.dataset?.id;
      if (this.data.mode!=="reply" || !r || !this.available() || !this.validTarget() || this.data.busy) return;
      if (r.trial) return this.counterPick();
      if (action==="quick" || action==="all") {
        this.counter = null;
        if (this.board || action==="all") return this.all();
        return this.display("quick",{chosen:null,receipt:null,feedback:""});
      }
      const p = action==="heart" ? this.data.list.find(q=>q.id==="heart") : this.data.replyItem;
      if (!p) return this.all();
      return this.board ? this.direct(p,r) : this.sendCard(p,r);
    },
    mute(value) {
      this.muted = value !== false;
      this.page.setData({ propMuted:this.muted });
      if (this.muted) {
        this.clearFx();
        toast("本局互动已静音");
      }
    },
    waitFor(p) {
      return (p.sticker && this.counter?.to!==p.id ? this.stickerUntil : this.propUntil) - Date.now();
    },
    cooldown(p, counter) {
      const now = Date.now();
      if (p.sticker && !counter) { this.stickerUntil = now+700; return; }
      const limits = this.cat?.limits || {};
      this.propUntil = now+(limits.cooldownMs || 800);
      if (!limits.burstLimit || !limits.burstWindowSec) return;
      const windowMs = limits.burstWindowSec*1000;
      this.times = this.times.filter(at => at > now-windowMs).concat(now);
      if (this.times.length >= limits.burstLimit) this.propUntil = Math.max(this.propUntil, this.times[0]+windowMs);
    },
    async send(p, confirmed = false) {
      if (!p || !this.validTarget() || !this.available() || this.data.busy) return;
      const page = this.page, g = this.game, t = this.target, seat = t.seat;
      const price = P.price(p);
      const counter = this.counter?.to===p.id ? this.counter : null;
      const chat = !!p.sticker && !counter;
      if (price && !getAccessToken()) {
        this.setData({ chosen:p });
        return this.promptLogin();
      }
      if (price && !confirmed) return this.all(p);
      if (price > (p.locked ? this.data.walletBalance : this.data.balance)) return this.all(p);
      if (!p.locked && this.waitFor(p) > 0) return toast("稍等一下再发");
      const gen = this.generation;
      const key = [this.ref,this.epoch,seat,t.id,p.id,!!p.locked,price,counter?.reference||0].join("/");
      if (counter && Date.now()>counter.until && this.retry?.key!==key) {
        this.close();
        return toast("回敬已过期，未扣积分");
      }
      const id = this.retry?.key === key ? this.retry.id : requestId();
      this.retry = { key,id };
      this.stopPreview();
      this.setData({ busy:true, sent:false, feedback:"" });
      clearTimeout(this.idle);
      try {
        if (p.locked) {
          const res = await P.unlock(p,id);
          if (this.retry?.id === id) this.retry = null;
          if (!this.page || this.paused || this.page !== page || roomRef(g) !== this.ref) return;
          this.fetchSeq++;
          this.cat = { ...this.cat, ownedProps:res.ownedProps, balance:res.wallet.balance };
          this.render();
          if (gen !== this.generation) return;
          this.propUntil = Math.max(this.propUntil, Date.now()+700);
          toast("已永久解锁，尚未发送");
          if (this.data.reply) return this.resumeReply();
          const quick = this.beforeLock?.mode==="quick" && this.data.quick.some(item=>item.id===p.id);
          const tab = this.data.library.some(item=>item.id===p.id) ? this.data.tab : "全部";
          this.beforeLock = null;
          this.display(quick ? "quick" : "all", { tab, anchor:quick ? "" : "prop-"+p.id,
            feedback:"已解锁，尚未发送 · "+p.usePrice+" 积分/次" });
          return;
        }
        const req = { requestId:id, code:g.code, action:chat ? "chat" : "prop",
          ...(counter && {propReplyTo:counter.reference}),
          ...(this.board ? { propAfter:this.cursor } : { chatAfter:page.data.chatLast, voiceEpoch:g.voiceEpoch || 0 }),
          ...(chat ? { sticker:p.sticker, chatTarget:seat } : { propId:p.id, expectedUsePrice:price, ...(!this.board && { targetSeat:seat }) }) };
        const res = await page.api.send(req);
        if (this.retry?.id === id) this.retry = null;
        if (!this.page || this.paused || page !== this.page || roomRef(g) !== this.ref || g.voiceEpoch !== this.epoch) return;
        this.cooldown(p,counter);
        if (g.match && res.roomVersion && !chat) {
          if (res.roomVersion > this.game.version && typeof res.balance === "number") {
            this.tableReceipt = {version:res.roomVersion,balance:res.balance};
            this.render();
          }
          page.sync();
        } else if (!g.match && typeof res.balance === "number" && this.cat) {
          this.fetchSeq++;
          this.cat.balance = res.balance;
          this.setData({ balance:res.balance });
        }
        if (this.board) this.events(res.props, Math.max(res.now || 0, page.now()));
        else {
          const patch = {};
          page.observeTableChat(page.room, res.messages, patch);
          page.setData(patch);
        }
        if (gen !== this.generation) return;
        this.counter = null;
        if (!prefs().keep || !this.available() || !this.validTarget()) return this.close();
        const last = this.data.receipt, at = Date.now();
        const combo = last?.id === p.id && at-last.at < 3000 ? last.combo+1 : 1;
        this.fallbackTab = null;
        const receipt = { id:p.id, price, combo, at, reply:!!counter || this.data.mode==="reply" };
        this.display("quick", { chosen:p, receipt, sent:true, name:t.name,
          tab:this.preferredTab() });
        clearTimeout(this.sentTimer);
        this.sentTimer = setTimeout(()=>this.setData({ sent:false }),1100);
      } catch(e) {
        const rejected = e.statusCode && e.statusCode < 500;
        if (rejected && this.retry?.id === id) this.retry = null;
        if (!this.page || this.paused || page !== this.page || roomRef(g) !== this.ref) return;
        const catalog = e.response?.data?.catalog;
        if (catalog) { this.fetchSeq++; this.cat = catalog; this.render(); }
        else if (e.code?.startsWith("prop_") || e.code === "points_insufficient") await this.refresh();
        if (gen !== this.generation) return;
        const tableShort = g.match && !p.locked && e.code === "points_insufficient";
        if (g.match && !p.locked) page.sync();
        const message = tableShort ? "桌上积分不足，可以换个免费道具" :
          rejected ? P.errorText(e,p.locked ? this.data.walletBalance : this.data.balance) : "结果待确认，请重试或查看积分记录";
        toast(message);
        if (e.code === "prop_reply_expired" || e.code === "prop_disabled" || e.code === "score_action_forbidden") return this.close();
        const chosen = this.data.list.find(q => q.id === p.id);
        if (!chosen) return this.close();
        if (this.data.reply) return this.resumeReply();
        this.display(chosen.locked || this.data.mode === "all" ? "all" : "quick", {
          chosen, receipt:null, feedback:rejected ? "" : "结果待确认，重试沿用原请求",
        });
      } finally {
        if (this.page) { this.setData({ busy:false }); this.keepAlive(); }
      }
    },
    async pull(seq) {
      if (!this.page || this.paused || !this.board || this.game.phase !== "playing" || seq <= this.cursor) return;
      if (this.reading) { this.again = true; return; }
      const code = this.ref;
      this.reading = true;
      try {
        const res = await this.page.api.send({ action:"props",code,propAfter:this.cursor });
        if (!this.paused && code===this.ref) this.events(res.props, Math.max(res.now || 0, this.page.now()));
      } catch (_) { /* Next heartbeat also checks for missed events. */ }
      finally { this.reading = false; if (this.again) { this.again = false; this.pull(); } }
    },
    events(rows, now) {
      if (!this.page || this.paused) return;
      for (const m of rows || []) {
        if (this.board) {
          if (m.id<=this.cursor) continue;
          this.cursor = m.id;
        }
        this.handleEvent(m,now);
      }
    },
    gain() {
      const a = this.page?.audio;
      if (!this.page || this.paused || a?.micActive || a?.interrupted || a?.disabled) return 0;
      return this.board ? (this.page.data.sound ? .65 : 0) : (a?.settings?.effects ? .75*(a.cueGain ?? 1) : 0);
    },
    later(fn, ms) {
      const timer = setTimeout(()=>{ this.timers.delete(timer); fn(); },ms);
      this.timers.add(timer);
    },
    clearFx(keepQueue = false) {
      if (!keepQueue) this.peekQueue = null;
      this.incoming = null;
      this.deferred = null;
      this.fxEpoch = (this.fxEpoch || 0)+1;
      for (const timer of this.timers || []) clearTimeout(timer);
      this.timers?.clear();
      if (this.data.mode === "reply") this.close();
      this.audio?.stop();
      this.chains = {};
      this.setData({ effects:[], reply:null, caption:null });
      this.page?.setData({ propHits:{} });
    },
  },
});
