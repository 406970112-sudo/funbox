const P = require("../../utils/table-props");
const { getAccessToken, getAuthErrorMessage, loginWithWeChat } = require("../../utils/auth");
const { requestId } = require("../../utils/battle-api");
const interactions = require("./interactions");
const { toast, pick, prefs } = P;
const dataId = e => e.currentTarget.dataset.id;
const roomRef = g => g && (g.roomId || (g.match && g.chatId) || g.code);
function tableBalance(g, receipt) {
  if (receipt && receipt.version > g.version) return receipt.balance;
  const me = g.match.players[g.matchId];
  if (!me || me.exit || me.leaving) return 0;
  const paid = g.table?.net && !g.table.done ? Math.max(0,-g.table.net[g.me])
    : g.hand?.turn >= 0 ? (g.hand.players[g.me]?.reserved ?? g.hand.players[g.me]?.paid) || 0 : 0;
  return Math.max(0,me.balance - paid);
}
Component({
  data: { mode: "", tab:"全部", editTab:"全部", scrollTop:0, list: [], quick: [], effects: [], pairs: [], reply: null, chosen: null, slots: [], indexPicked: -1, moving:-1, hover:-1, presets: [], balance: 0 },
  lifetimes: {
    attached() { this.audio = new P.PropAudio(); this.timers = new Set(); this.scrolls = {}; this.serial = 0; this.generation = 0; },
    ready() { this.triggerEvent("stageavailable"); },
    detached() { this.pause(); this.page = null; },
  },
  pageLifetimes: {
    resize() { this.close(true); this.clearFx(); },
  },
  methods: {
    ...interactions,
    noop() {},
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
      this.group = board ? "board" : "cards";
      const d = page.data;
      const round = board ? g.round : g.hand?.number;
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
        this.close();
        this.clearFx();
        this.cursor = 0;
        this.target = this.retry = null;
        this.times = []; this.propUntil = this.stickerUntil = 0;
        this.draft = page.propDraft?.ref === ref ? page.propDraft.draft : null;
        this.cat = null;
        this.ref = ref;
        this.setData({ board, holdem: !!d.holdem, draft: !!this.draft, tab:prefs()[this.group+"Tab"] || "全部" });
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
        const bottom = Math.max(0,...(seats || []).map(r=>r.bottom));
        const full = Math.max(height,Math.min(h*.49,(dock?.bottom || h)-bottom-7,366));
        const compact = full-safe <= 217;
        const header = compact ? 37 : Math.min(50,Math.max(41,h*.065));
        const tabs = compact ? 33 : 39;
        const space = full-safe-header-tabs-3;
        const rows = space>=216 ? 3 : space>=101 ? 2 : 1;
        const row = Math.max(49,(space-2*(rows-1)-.5)/rows);
        const icon = Math.min(47,Math.max(22,row-(h<=700?28:33)));
        this.setData({ trayStyle:`--dock:${height}px;--full:${full}px;--header:${header}px;--tabs:${tabs}px;--row:${row}px;--icon:${icon}px` });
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
      const preserveReply = !this.board && (mode==="login" || mode==="unlock");
      this.setData({ mode, reply:preserveReply ? this.data.reply : null, ...patch });
      if (mode) this.render();
      this.keepAlive();
    },
    render() {
      const list = P.choices(this.cat, this.board);
      // 棋局只调整展示顺序，保留服务端同类排序。
      if (this.board) list.sort((a,b)=>Number(b.tag==="棋局")-Number(a.tag==="棋局"));
      const pairs = P.combinations(list, this.board);
      const presets = P.options(list, this.board);
      if (this.counter && this.board && this.counter.to==="heart") list.push(P.item("heart"));
      const saved = pick(list, prefs()[this.group]);
      const defaults = pick(list, presets[0]?.ids);
      const quick = saved.length ? saved : defaults.length ? defaults : list.slice(0,6);
      // 仅订阅预览的牌桌需要这三个图标，编辑草稿不影响已保存的顺序。
      const preview = this.page?.data.propPreview;
      if (preview && (preview.length !== Math.min(3,quick.length) || preview.some((p,i)=>p.id !== quick[i].id))) {
        this.page.setData({ propPreview:quick.slice(0,3) });
      }
      const d = this.draft, slots = pick(list, d?.order);
      const tabs = P.tabs(list,this.board);
      const walletBalance = this.cat?.balance || 0;
      const tablePoints = !!this.game?.match && !this.board;
      const balance = tablePoints ? tableBalance(this.game,this.tableReceipt) : walletBalance;
      const tab = this.data.tab === "可用" || (pairs.length && this.data.tab==="组合技") || tabs.includes(this.data.tab) ? this.data.tab : "全部";
      const editTab = tabs.includes(d?.tab) ? d.tab : "全部";
      const shelf = P.filter(list, editTab).filter(p => !slots.some(s => s.id === p.id));
      const library = P.filter(list, tab, balance).map(p => ({ ...p, saved:quick.some(q => q.id === p.id) }));
      const selected = list.find(p => p.id === this.data.chosen?.id);
      const chosen = selected && (this.data.mode !== "all" || library.some(p => p.id === selected.id)) ? selected : null;
      const reply = this.data.reply;
      const replyItem = reply ? list.find(p=>p.id===(reply.pair?.to || reply.id)) : null;
      const wait = chosen ? this.waitFor(chosen) : 0;
      clearTimeout(this.coolTimer);
      if (wait > 0 && this.data.mode) this.coolTimer = setTimeout(() => this.render(), wait);
      const fields = { list, quick, pairs, counter:this.counter||null, presets, slots, shelf, tabs, tab, editTab, library, chosen, balance, walletBalance, tablePoints, replyItem,
        saved:quick.some(q => q.id === chosen?.id), scrollTop:this.scrolls[tab] || 0,
        blanks:[1,2,3,4,5,6].slice(slots.length), indexPicked:d ? d.index : -1, canUndo:!!d?.undo.length,
        draft:!!d, guest:!getAccessToken(), offline:!this.cat, cooling:wait > 0 };
      fields.pay = P.payment({ ...this.data, ...fields });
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
          if (r.width && r.height) points[r.dataset.propSeat] = { x:r.left+r.width/2, y:r.top+r.height/2, h:r.height, w:r.width };
        }
        if (!this.board && hand?.width && hand.height) {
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
    open(seat) {
      if (this.status?.mine) return toast("请先完成本轮操作");
      if (!this.available() || this.data.busy) return;
      if (seat === this.target?.seat) return this.close();
      if (seat === -1) { this.close(); return this.promptLogin(); }
      const p = this.game.members[seat];
      if (!p || seat === this.game.me || p.leaving || this.game.scheduled?.includes(p.id)) return;
      const expanded = !this.board && this.data.mode === "all";
      if (!expanded) this.close();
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
      this.display("quick", { chosen:null, feedback:"", tab:prefs()[this.group+"Tab"] || "全部" });
    },
    keepAlive() {
      clearTimeout(this.idle);
      const { mode, busy, chosen, receipt } = this.data;
      const reply = mode === "reply" && !this.data.reply?.trial;
      const timed = reply || (mode === "quick" && (receipt || (this.board && !chosen)));
      const delay = !timed || busy || this.pressed ? 0 : receipt ? 3000 :
        reply && !this.board ? Math.max(1,this.data.reply.until-Date.now()) : 5000;
      if (delay || this.data.delay) this.setData({ delay, tick:!this.data.tick });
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
      this.target = this.returnTo = this.fallbackTab = null;
      this.display("", { chosen:null, receipt:null, feedback:"", hover:-1, moving:-1, pending:"", toPin:null,
        tab:prefs()[this.group+"Tab"] || "全部" });
    },
    press() { this.pressed = true; this.keepAlive(); },
    release() { this.pressed = false; this.keepAlive(); },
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
    scroll(e) { this.scrolls[dataId(e)] = e.detail.scrollTop; },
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
      this.setData({ moving:drag.from, hover:drag.to, dx:t.clientX-drag.start.clientX, dy:t.clientY-drag.start.clientY });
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
      this.display("quick", { chosen:null, pending:"", tab:prefs()[this.group+"Tab"] || "全部" });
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
        if (chosen && !this.board && chosen.locked) this.display("unlock",{ chosen, feedback:"" });
        else if (this.data.reply && !this.board) this.resumeReply();
        else if (chosen) this.display(this.beforeLogin === "all" || chosen.locked ? "all" : "quick", { chosen, feedback:"" });
        else this.close();
      } catch (e) {
        if (gen === this.generation) toast(getAuthErrorMessage(e));
      } finally { if (this.page === page && this.generation === gen) this.setData({ busy:false }); }
    },
    choose(e) {
      if (!["quick","all"].includes(this.data.mode) || this.data.busy || Date.now()<this.ignoreTap) return;
      const items = this.board ? this.data.list : this.data.mode==="quick" ? this.data.quick : this.data.library;
      const p = items.find(p=>p.id===dataId(e));
      if (!p || !this.validTarget() || !this.available()) return;
      if (!this.board) return this.sendCard(p);
      if (this.data.mode === "quick" && !P.price(p)) return this.send(p);
      if (this.data.mode === "quick" && p.locked) return this.all(p);
      this.display(this.data.mode, { chosen:p, receipt:null, feedback:"" });
      if (this.data.mode==="all") this.preview();
    },
    sendCard(p, reply) {
      if (this.board || !p || this.data.busy || !this.validTarget() || !this.available()) return;
      if (reply && Date.now() >= reply.until) {
        this.close();
        return toast("回敬已过期，未扣积分");
      }
      this.counter = null;
      if (P.price(p) && !getAccessToken()) {
        this.setData({ chosen:p });
        return this.promptLogin();
      }
      if (p.locked) return this.display("unlock", { chosen:p, receipt:null, feedback:"" });
      if (P.price(p) > this.data.balance) return toast(this.data.tablePoints?"桌上积分不足，可以换个免费道具":"积分不足，可以换个免费道具");
      if (this.data.tablePoints && !this.game.hand && P.price(p) && P.price(p) === this.data.balance) return toast("请为开局保留 1 积分");
      if (reply?.pair) this.counter = { ...reply.pair, reference:reply.reference, until:reply.until };
      return this.send(p,true);
    },
    confirm() {
      const { mode, busy, pay, chosen } = this.data;
      if (this.data.review || busy || !chosen || pay.disabled || !this.available() || !this.validTarget()) return;
      if (this.board ? !["quick","all"].includes(mode) : mode!=="unlock" || !chosen.locked) return;
      if (pay.action === "login") return this.promptLogin();
      if (pay.action === "close") return this.close();
      if (pay.action === "details") return this.all(chosen);
      if (pay.action === "swap") {
        this.fallbackTab = this.data.tab;
        return this.display("all", { tab:this.board ? "可用" : "免费", chosen:null, receipt:null, feedback:"" });
      }
      return this.send(chosen, true);
    },
    resumeReply() {
      const reply = this.data.reply;
      this.counter = null;
      if (reply.until<=Date.now()) return this.close();
      this.display("reply", {reply, chosen:null, receipt:null});
    },
    reply(e) {
      const r = this.data.reply, action = e?.currentTarget?.dataset?.id;
      if (this.data.mode!=="reply" || !r || !this.available() || !this.validTarget() || this.data.busy) return;
      if (!this.board && action === "quick") {
        this.counter = null;
        return this.display("quick",{chosen:null,receipt:null,feedback:""});
      }
      if (!this.board && r.pair && !action) return this.counterPick();
      const p = this.data.list.find(q => q.id === (action === "heart" ? "heart" : r.id));
      if (!p || action === "all") return this.all();
      if (!this.board) return this.sendCard(p,r);
      if (action === "heart" && p.sticker) return this.send(p);
      if (p.locked || !this.data.quick.some(q => q.id === p.id)) return this.all(p);
      this.display("quick", { chosen:p, feedback:"" });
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
          if (!this.board && this.data.reply) return this.resumeReply();
          this.display("all", { feedback:"已解锁，尚未发送 · "+p.usePrice+" 积分/次" });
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
        this.display("quick", { chosen:p, receipt, sent:!this.board, name:t.name,
          tab:prefs()[this.group+"Tab"] || "全部" });
        if (!this.board) {
          clearTimeout(this.sentTimer);
          this.sentTimer = setTimeout(()=>this.setData({ sent:false }),1100);
        }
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
        if (!this.board && this.data.reply) return this.resumeReply();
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
      this.setData({ effects:[], reply:null });
      this.page?.setData({ propHits:{} });
    },
  },
});
