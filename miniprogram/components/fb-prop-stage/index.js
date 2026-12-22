const P = require("../../utils/table-props");
const { getAccessToken, getAuthErrorMessage, loginWithWeChat } = require("../../utils/auth");
const { requestId } = require("../../utils/battle-api");
const { loadAsset } = require("../../utils/online-assets");
const { toast, pick, prefs } = P;
const dataId = e => e.currentTarget.dataset.id;
const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
const travel = [560,680,740,510,600,770,630,710,575,700,465,642];
const lifetimes = [1500,1600,1740,1450,1350,1300,1300,1510,2215,2130,2055,2228];

function boardLayout({ a, w, pot, bar }, n, chess) {
  // Fit between the player and the clock in chess, or above the first grid line in gomoku.
  const packed = chess && n > 4;
  const width = packed ? 190 : chess ? 71 + n*35 : 83 + n*42;
  const height = packed ? 90 : 50;
  const start = a.x + a.w/2 + 9;
  const scale = chess ? clamp(((bar?.left || w-8)-start-4)/width,.65,1) : Math.min(1,(w-16)/width);
  const left = chess ? start : w-width*scale-9;
  const top = chess ? a.y-height*scale/2 : a.y+a.h/2+9;
  return { kind:packed ? "packed" : chess ? "chess" : "line", width, height, scale, left,
    top:Math.max(2, Math.min(top, (pot?.top || Infinity)-height*scale-4)),
    arrowX:chess ? 0 : clamp((a.x-left)/scale,14,width-14), arrowY:chess ? height/2 : 0 };
}

Component({
  data: { mode: "", list: [], quick: [], effects: [], reply: null, chosen: null, slots: [], indexPicked: -1, moving:-1, hover:-1, presets: [], balance: 0 },
  lifetimes: {
    attached() { this.audio = new P.PropAudio(); this.timers = new Set(); this.serial = 0; this.generation = 0; },
    detached() { this.pause(); this.page = null; },
  },
  pageLifetimes: {
    resize() { this.outside(); },
  },
  methods: {
    noop() {},
    sync(page, g, board, status) {
      const ref = g && (g.roomId || g.code);
      if (!ref || !g.members || g.viewer) {
        if (this.ref) { this.pause(); this.ref = ""; }
        return;
      }
      const changed = this.ref !== ref;
      const rejoin = changed || this.paused || this.epoch !== g.voiceEpoch;
      const prev = this.status || {};
      this.status = status;
      this.page = page;
      this.game = g;
      this.board = board;
      this.group = board ? "board" : "cards";
      const d = page.data;
      if (changed) {
        this.close();
        this.clearFx();
        this.cursor = 0;
        this.target = this.retry = null;
        this.draft = page.propDraft?.ref === ref ? page.propDraft.draft : null;
        this.cat = null;
        this.ref = ref;
        this.setData({ board, holdem: !!d.holdem, draft: false });
        page.setData({ propHistory: [], propDot: this.draft?.seat ?? null, propTarget:null, propTip:"" });
      }
      if (rejoin) {
        this.epoch = g.voiceEpoch;
        this.resume();
      }
      const locked = status.urgent || status.blocked || !!d.duel || !!d.disconnected;
      const layoutChanged = !board && (this.scene !== d.mode || this.count !== d.count);
      this.scene = d.mode;
      this.count = d.count;
      const interrupt = (!prev.mine && status.mine) || locked || (rejoin && !changed) || layoutChanged;
      if (interrupt || (this.target && !this.validTarget()) || d.sheet || d.chatOpen || d.moreOpen) {
        if (this.data.mode || this.data.reply || this.target) this.close(true);
      }
      if (locked !== d.propBlocked) page.setData({ propBlocked: locked });
      if (locked && (this.data.effects.length || this.data.reply)) this.clearFx();
      if (this.audio?.player) {
        const gain = this.gain();
        if (!gain) this.audio.stop();
        else if (this.audio.player.volume !== gain) this.audio.player.volume = gain;
      }
      if (board && rejoin && g.phase === "playing") this.pull();
    },
    validTarget() {
      const t = this.target, g = this.game;
      const p = t && g?.members[t.seat];
      return p && p.id === t.id && t.seat !== g.me && t.epoch === g.voiceEpoch && !g.scheduled?.includes(p.id) && !p.leaving;
    },
    available() {
      const d = this.page?.data;
      if (!d || !this.status || this.paused || d.duel || d.chatOpen || d.sheet || d.disconnected || this.status.blocked) return false;
      const now = this.board ? this.page.now() : Date.now() + (this.page.offset || 0);
      return !P.priority(this.game, this.board, this.status.mine, now).urgent;
    },
    resume() {
      if (!this.page) return;
      this.paused = false;
      this.page.setData({ propPrefs: prefs(), propGuest: !getAccessToken() });
      this.refresh();
    },
    pause() {
      if (this.page) this.page.propDraft = this.draft ? { ref:this.ref,draft:this.draft } : null;
      this.paused = true;
      this.fetchSeq = (this.fetchSeq || 0) + 1;
      this.close(true);
      this.clearFx();
      this.audio?.destroy();
    },
    async refresh() {
      const seq = this.fetchSeq = (this.fetchSeq || 0) + 1;
      try {
        const cat = await P.catalog();
        if (this.paused || seq !== this.fetchSeq) return;
        this.cat = cat;
      } catch (_) { /* Free reactions work even when catalog retrieval fails. */ }
      if (seq === this.fetchSeq && !this.paused) this.render();
    },
    render() {
      const list = P.choices(this.cat, this.board);
      const presets = P.options(list, this.board);
      const saved = pick(list, prefs()[this.group]);
      const quick = saved.length ? saved : pick(list, presets[0]?.ids);
      const d = this.draft;
      const slots = pick(list, d?.order);
      const selected = list.find(p => p.id === this.data.chosen?.id);
      const blanks = [1,2,3,4,5,6].slice(slots.length);
      const shelf = list.filter(p => !slots.some(s => s.id === p.id));
      const items = quick.length ? quick : list.slice(0,6);
      this.setData({ list, quick: items, presets, slots, shelf, blanks,
        ...(this.data.mode === "quick" && this.geometry ? this.position(items.length) : {}),
        indexPicked: d ? d.index : -1, canUndo: !!d?.undo.length, draft: !!d,
        chosen: selected || null, guest: !getAccessToken(), balance: this.cat?.balance || 0, offline: !this.cat });
    },
    measure(cb, layout = false) {
      const page = this.page, ref = this.ref;
      if (!page?.createSelectorQuery) return;
      const query = page.createSelectorQuery();
      query.selectAll(".prop-anchor").boundingClientRect();
      if (layout) {
        const selectors = this.board ? [".controls", ".clock", ".viewport"] :
          [".dock", ".table-bar", ...(page.data.holdem ? [".h-community", ".h-mine"] : [".pot-line", ".my-hand", ".turns"])];
        for (const selector of selectors) query.select(selector).boundingClientRect();
      }
      query.exec(([rects, dock, bar, pot, hand, turn]) => {
        if (this.paused || ref !== this.ref) return;
        const points = {};
        for (const r of rects || []) {
          if (r.width && r.height) points[r.dataset.propSeat] = { x: r.left+r.width/2, y: r.top+r.height/2, h:r.height, w:r.width };
        }
        cb(points, { dock, bar, pot, hand, turn });
      });
    },
    position(length) {
      const n = length || 2;
      const box = this.board ? boardLayout(this.geometry,n,this.page.data.chess) : this.page.propLayout(this.geometry,n);
      const { left, top, width, height, scale, kind } = box;
      const style = "left:"+left+"px;top:"+top+"px;width:"+width+"px;height:"+height+"px;transform:scale("+scale+")";
      const repeat = "left:"+(left+width*scale/2)+"px;top:"+(top+height*scale/2)+"px";
      const propTip = kind === "crowded" ? "prop-hidden" : kind === "strip" ? "prop-higher" : "";
      this.page.setData({ propTarget:this.target.seat, propTip });
      return { box, style, repeat, mine:this.status.mine };
    },
    open(seat, restore = false) {
      if (!this.available()) return;
      if (!restore && seat === this.target?.seat) return this.close();
      this.close();
      if (seat === -1) return this.promptLogin();
      const p = this.game.members[seat];
      if (!p || seat === this.game.me || p.leaving || this.game.scheduled?.includes(p.id)) return;
      this.target = { seat, name: p.name, id: p.id, epoch: this.epoch };
      this.render();
      if (!this.cat) this.refresh();
      const gen = this.generation;
      this.measure((points, bounds) => {
        if (gen !== this.generation || !this.available() || !this.validTarget()) return;
        const { windowWidth: w, windowHeight: h } = wx.getWindowInfo?.() || wx.getSystemInfoSync();
        if (!points[seat]) return this.close();
        this.geometry = { ...bounds, points, a:points[seat], w, h };
        const d = this.page.data;
        const member = d.members?.[seat];
        this.setData({ mode:"quick", ...this.position(this.data.quick.length), name:p.name,
          initial:Array.from(p.name || "友")[0], photo:member?.photo ? member.image : "",
          presetKey:member?.presetKey || "", extra:d.hand?.extra || "" });
        this.keepAlive();
      },true);
    },
    back() {
      if (this.data.mode !== "all") return;
      if (!this.validTarget()) return this.close();
      this.setData({ mode:"quick", chosen:null, ...this.position(this.data.quick.length) });
      this.keepAlive();
    },
    keepAlive() {
      clearTimeout(this.idle);
      if (this.data.mode !== "quick") return;
      this.setData({ tick:!this.data.tick });
      this.idle = setTimeout(() => this.close(true), 5000);
    },
    outside() { if (["quick","again"].includes(this.data.mode) || (!this.data.mode && this.target)) this.close(); },
    close(forced = false) {
      this.generation++;
      clearTimeout(this.idle);
      clearTimeout(this.restore);
      this.drag = null;
      if (this.pressed && forced === true) this.page.propInterrupted = true;
      this.pressed = false;
      if (this.draft && this.page) this.page.setData({ propDot: this.draft.seat });
      if (this.geometry) this.page?.setData({ propTarget:null, propTip:"" });
      this.geometry = null;
      this.target = null;
      this.setData({ mode:"", chosen:null, reply:null, hover:-1, moving:-1, pending:"", repeat:"" });
      this.returnTo = null;
    },
    press() { this.pressed = true; this.keepAlive(); },
    release() { this.pressed = false; },
    profile(e) {
      if (!this.data.box?.profile || !this.validTarget()) return;
      const seat = this.target.seat;
      this.close();
      this.page.openSheet(e?.currentTarget?.dataset?.id === "log" ? "log" : "person", seat);
    },
    canEdit() {
      if (this.status?.mine || this.status?.blocked) { toast("请先完成本轮操作"); return false; }
      return !!this.page && !this.paused;
    },
    all() {
      if (!this.available() || !this.canEdit()) return;
      clearTimeout(this.idle);
      this.setData({ mode:"all", chosen:null });
    },
    edit(e) {
      if (e?.type === "longpress") this.ignoreTap = Date.now()+450;
      if (!this.canEdit() || !this.available()) return;
      clearTimeout(this.idle);
      const resumed = !!this.draft;
      if (!this.draft) {
        this.draft = { order:this.data.quick.map(p=>p.id), undo:[], index:-1,
          seat:this.target?.seat ?? (this.game.me ? 0 : 1) };
      }
      this.page.setData({ propDot:null });
      if (this.data.mode === "all") this.returnTo = { id:this.data.chosen?.id };
      this.setData({ mode:"edit", chosen:null, resumed });
      this.render();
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
      if (this.draft) this.draft.index = -1;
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
      if (this.data.mode === "edit") return this.finish(e);
      this.close();
    },
    finish(e) {
      if (this.data.mode !== "edit" || !this.draft || this.status.mine) return;
      if (dataId(e) === "save") {
        if (!this.data.slots.length) return toast("至少保留一个常用动作");
        prefs({ [this.group]:this.data.slots.map(p=>p.id) });
      }
      this.draft = this.page.propDraft = null;
      this.page.setData({ propDot:null });
      if (dataId(e) !== "save" && this.returnTo && this.validTarget()) {
        const chosen = this.data.list.find(p=>p.id===this.returnTo.id) || null;
        this.returnTo = null;
        this.setData({ mode:"all", chosen, pending:"" });
        this.render();
        return;
      }
      const seat = this.target?.seat;
      this.close();
      this.render();
      if (seat != null) this.open(seat);
    },
    promptLogin() {
      if (!this.available() || !this.canEdit() || getAccessToken()) return;
      clearTimeout(this.idle);
      this.setData({ mode:"login" });
    },
    async login() {
      if (this.data.mode !== "login" || this.data.busy || !this.canEdit()) return;
      const gen = this.generation, page = this.page, id = this.data.chosen?.id;
      this.setData({ busy:true });
      try {
        const api = page.api;
        await loginWithWeChat({ isActive: () => this.page === page && page.api === api && !this.paused && gen === this.generation });
        api.pinWallet();
        page._tplRuntime?.guestGameLogin?.();
        page.setData({ propGuest:false });
        await this.refresh();
        if (gen !== this.generation || !this.validTarget() || !id || !this.available()) return this.data.mode === "login" && this.close();
        const chosen = this.data.list.find(p=>p.id===id);
        if (chosen) this.setData({ mode:"confirm", chosen });
        else this.close();
      } catch (e) {
        if (gen === this.generation) toast(getAuthErrorMessage(e));
      } finally { if (this.page) this.setData({ busy:false }); }
    },
    choose(e) {
      if (!["quick","all"].includes(this.data.mode) || this.data.busy || Date.now()<this.ignoreTap) return;
      const p = this.data.list.find(p=>p.id===dataId(e));
      if (!p) return;
      this.keepAlive();
      if (this.data.mode === "all") this.setData({ chosen:p });
      else this.send(p);
    },
    confirm() { if (["all","confirm","again"].includes(this.data.mode)) this.send(this.data.chosen, true); },
    reply() {
      const r = this.data.reply;
      if (!r || !this.available()) return;
      this.close();
      this.target = r.from;
      this.send(this.data.list.find(p=>p.id===r.id));
    },
    async send(p, confirmed = false) {
      if (!p || !this.validTarget() || !this.available() || this.data.busy) return;
      const page = this.page, g = this.game, t = this.target, seat = t.seat;
      if (!p.sticker && (p.usePrice || p.unlockPrice) && !getAccessToken()) {
        this.setData({ chosen:p });
        return this.promptLogin();
      }
      if (p.locked && !confirmed) {
        if (!this.canEdit()) return;
        clearTimeout(this.idle);
        return this.setData({ mode:"confirm", chosen:p });
      }
      const price = p.locked ? p.unlockPrice : p.usePrice || 0;
      if (price > this.data.balance) return toast(P.errorText({ code:"points_insufficient" }, this.data.balance));
      if (!p.locked && Date.now() < this.cooldown) return toast("稍等一下再发");
      const gen = this.generation;
      const key = [this.ref,this.epoch,seat,p.id,p.locked,price].join("/");
      const id = this.retry?.key === key ? this.retry.id : requestId();
      this.retry = { key,id };
      clearTimeout(this.restore);
      this.setData({ busy:true });
      clearTimeout(this.idle);
      try {
        if (p.locked) {
          const res = await P.unlock(p,id);
          this.retry = null;
          if (!this.page) return;
          this.cat = { ...this.cat, ownedProps:res.ownedProps, balance:res.wallet.balance };
          this.render();
          if (gen !== this.generation) return;
          toast("已永久解锁，尚未发送");
          this.setData({ mode:"confirm", chosen:this.data.list.find(q=>q.id===p.id) });
          return;
        }
        const req = { requestId:id, code:g.code, action:p.sticker ? "chat" : "prop",
          ...(this.board ? { propAfter:this.cursor } : { chatAfter:page.data.chatLast, voiceEpoch:g.voiceEpoch || 0 }),
          ...(p.sticker ? { sticker:p.sticker, chatTarget:seat } : { propId:p.id, expectedUsePrice:price, ...(!this.board && { targetSeat:seat }) }) };
        const res = await page.api.send(req);
        this.retry = null;
        if (!this.page || this.paused || page !== this.page || (g.roomId || g.code) !== this.ref || g.voiceEpoch !== this.epoch) return;
        this.cooldown = Date.now() + (p.sticker ? 700 : this.cat?.limits?.cooldownMs || 800);
        if (typeof res.balance === "number" && this.cat) {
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
        if (!prefs().keep || !this.available()) return this.close();
        if (page.data.propTip) page.setData({ propTip:"" });
        this.setData({ mode:"again", chosen:p, name:t.name });
        clearTimeout(this.restore);
        this.restore = setTimeout(() => { if (gen === this.generation) this.open(seat,true); },travel[p.n]+lifetimes[p.n]);
      } catch(e) {
        if (e.statusCode && e.statusCode<500) this.retry = null;
        if (!this.page) return;
        if (e.response?.data?.catalog) { this.cat = e.response.data.catalog; this.render(); }
        else if (e.code?.startsWith("prop_")) this.refresh();
        if (gen === this.generation) {
          toast(P.errorText(e,this.data.balance));
          if (e.code === "prop_disabled") this.close();
          else this.keepAlive();
        }
      } finally { if (this.page) this.setData({ busy:false }); }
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
      const g = this.game;
      for (const m of rows || []) {
        const id = m.propId || (P.stickers.includes(m.sticker) ? P.ids[8+P.stickers.indexOf(m.sticker)] : "");
        const seat = m.chatTarget ?? m.target;
        if (!g.members[m.seat] || !g.members[seat] || !P.ids.includes(id)) continue;
        const name = g.members[m.seat].name;
        if (this.board) {
          if (m.id <= this.cursor) continue;
          this.cursor = m.id;
          const line = name + " " + P.caption(id,g.members[seat].name);
          this.page.setData({ propHistory:[line,...(this.page.data.propHistory || [])].slice(0,12) });
        }
        const { motion, haptics } = P.getInteractionPreferences();
        if (!prefs().receive || !Number.isFinite(m.at) || now-m.at>2500 || this.status.urgent || this.status.blocked || this.page.data.duel) continue;
        if (motion !== "off" && seat === g.me && this.available() && !this.data.mode) {
          const from = { seat:m.seat, id:g.members[m.seat].id, name, epoch:this.epoch };
          const action = this.data.list.find(p=>p.id===id);
          if (action) this.setData({ reply:{ id,from,line:name+" "+P.caption(id,"你"), label:action.label } });
          clearTimeout(this.replyTimer);
          this.replyTimer=setTimeout(()=>this.setData({ reply:null }),3500);
        }
        if (motion === "off") continue;
        const stamp = this.fxEpoch;
        this.measure(points=>{
          if (stamp !== this.fxEpoch || !points[m.seat] || !points[seat] || this.status.urgent) return;
          this.fly(P.item(id), points[m.seat], points[seat], m.seat, seat, m.at, motion==="full", haptics);
        });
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
    fly(p, from, to, sender, seat, at, full, haptics) {
      const key = ++this.serial, list = this.data.effects;
      const chain = this.chains || (this.chains = {});
      const tag = sender+"/"+seat+"/"+p.id;
      const combo = chain[tag] && at-chain[tag].at<3000 ? chain[tag].combo+1 : 1;
      chain[tag]={ at, combo };
      const ms = full ? travel[p.n] : 0, life = full ? lifetimes[p.n] : 780;
      this.page.setData({ ["propHits."+seat]:"" });
      const sound = p.sticker ? ["chicken","cappuccino","cheers","rose"][p.n-8] : p.id;
      const style = "left:"+to.x+"px;top:"+to.y+"px;--x:"+(from.x-to.x)+"px;--y:"+(from.y-to.y)+"px;--t:"+ms+"ms;--life:"+life+"ms";
      const fx = { key,seat,p,style,full,combo,land:!full };
      const others = list.filter(v=>v.seat!==seat);
      if (others.length > 3) this.page.setData({ ["propHits."+others.shift().seat]:"" });
      this.setData({ effects:others.concat(fx) });
      const current = () => this.data.effects.some(v=>v.key===key);
      if (full) {
        if (!p.sticker) loadAsset("table-props/fx-"+p.id+".png").catch(()=>{});
        if (this.gain()) this.audio.play("throw",()=>this.gain());
        this.later(()=>{
          if (!current() || !this.page) return;
          this.setData({ effects:this.data.effects.map(v=>v.key===key ? { ...v,land:true } : v) });
          this.page.setData({ ["propHits."+seat]:p.id });
          this.later(()=>{ if (current()) this.page?.setData({ ["propHits."+seat]:"" }); },500);
          if (p.id==="bomb" && seat===this.game.me && haptics) wx.vibrateShort?.({ type:"light" });
          this.audio.play(sound,()=>this.gain());
        },ms);
      }
      this.later(()=>this.setData({ effects:this.data.effects.filter(v=>v.key!==key) }),ms+life);
    },
    clearFx() {
      this.fxEpoch = (this.fxEpoch || 0)+1;
      for (const timer of this.timers || []) clearTimeout(timer);
      this.timers?.clear();
      clearTimeout(this.replyTimer);
      this.audio?.stop();
      this.chains = {};
      this.setData({ effects:[], reply:null });
      this.page?.setData({ propHits:{} });
    },
  },
});
