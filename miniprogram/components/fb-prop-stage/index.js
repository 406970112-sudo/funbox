const P = require("../../utils/table-props");
const { getAccessToken, getAuthErrorMessage, loginWithWeChat } = require("../../utils/auth");
const { requestId } = require("../../utils/battle-api");
const interactions = require("./interactions");
const { panelData, panelSize, railOffset, noticeInset } = require("./panel");
const { toast, pick, prefs } = P;
const dataId = e => e.currentTarget.dataset.id;
const slotAt = (rects, {clientX:x, clientY:y}) => rects.findIndex(r=>x>=r.left && x<=r.right && y>=r.top && y<=r.bottom);
const roomRef = g => g && (g.roomId || (g.match && g.chatId) || g.code);
const turnLocked = status => !!(status.blocked || status.peeking);
// 同房的互动游标跨局连续。断线后收到的第一份快照可能已走了几手，
// 棋局当前手的开始时间减去双方已累计用时才是本局开始时间。
function interactionStart(g, board) {
  const now = Number.isFinite(g.now) && g.now > 0 ? g.now : 0;
  let start = g.hand?.events?.[0]?.at;
  if (board) {
    const spent = g.elapsed;
    start = Array.isArray(spent) && spent.length === 2 && spent.every(n => Number.isFinite(n) && n >= 0)
      ? g.startedAt - spent[0] - spent[1] : 0;
  }
  return Number.isFinite(start) && start > 0 && (!now || start <= now) ? start : now;
}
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
  const paid = g.joker ? 10 : g.table?.net && !g.table.done ? Math.max(0,-g.table.net[g.me])
    : g.hand?.turn >= 0 ? (g.hand.players[g.me]?.reserved ?? g.hand.players[g.me]?.paid) || 0 : 0;
  return Math.max(0,me.balance - paid);
}
Component({
  properties: { desk:{type:Object,value:null} },
  data: { mode: "", turn:null, lostTarget:false, tab:"全部", editTab:"全部", scrollTop:0, list: [], quick: [], effects: [], pairs: [], reply: null, chosen: null, slots: [], indexPicked: -1, moving:-1, hover:-1, presets: [], balance: 0 },
  lifetimes: {
    attached() { this.audio = new P.PropAudio(); this.timers = new Set(); this.scrolls = {}; this.serial = 0; this.generation = 0; },
    ready() { this.triggerEvent("stageavailable"); },
    detached() { this.pause(); this.page = null; },
  },
  pageLifetimes: {
    resize() {
      this.bounds = null;
      if (!this.data.mode) return;
      this.stopPreview();
      this.render();
      if (!this.board && this.page.data.propTray) this.measureTray();
    },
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
      // 用房间快照识别开局，避免页面 setData 晚一帧，或重连直接跨到下一局。
      const playing = board ? g.phase==="playing" : !!(g.hand || g.table);
      const newHand = !changed && (playing !== this.playing || round !== this.round);
      this.playing = playing;
      if (changed || newHand || this.epoch !== g.voiceEpoch) {
        this.resetRequests();
        this.eventsFrom = interactionStart(g, board);
        // 发送意图属于当局；永久解锁是账户操作，超时重试仍沿用同一订单。
        if (newHand && !this.retry?.unlock) this.retry = null;
      }
      if (newHand) {
        this.close(true);
        this.clearFx();
      } else if (!changed && this.epoch!==g.voiceEpoch) {
        // 同桌增减席位会换互动批次。原座位仍是同一人时可继续浏览，不沿用旧回敬凭据。
        const target = this.target;
        if (target && g.members[target.seat]?.id===target.id) {
          this.target = {...target,epoch:g.voiceEpoch};
          if (this.counter || this.data.reply) this.expireReply();
        } else if (target) this.loseTarget();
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
      // 棋局离线时重试按钮在底部，必须让出操作区。
      const locked = turnLocked(status) || !!d.duel || !!(board && d.disconnected);
      const scene = g.joker?.phase === "waiting" ? "lobby" : d.mode;
      const layoutChanged = !board && (this.scene !== scene || this.count !== d.count);
      const sceneChanged = this.scene && this.scene !== scene;
      if (layoutChanged) this.bounds = null;
      this.scene = scene;
      this.count = d.count;
      if (locked || sceneChanged || d.sheet || d.chatOpen || d.moreOpen) {
        if (this.data.mode || this.data.reply || this.target) this.close(true);
      } else if (this.target && !this.validTarget()) {
        this.loseTarget();
      } else if (this.data.mode) {
        this.tickTurn();
        if (layoutChanged && d.propTray) this.measureTray();
      }
      if (locked !== d.propBlocked) page.setData({ propBlocked: locked });
      const waiting = status.mine && !this.data.mode;
      if (enteringPeek || ((locked || waiting) && this.peekQueue && this.incoming?.size)) {
        // 已发出的测量回调、音效和命中定时器也要让位给手牌。
        this.holdIncoming();
        this.clearFx(true);
      } else if ((locked || waiting) && (this.data.effects.length || this.data.reply)) {
        this.clearFx(!status.blocked && !d.disconnected);
      }
      if (status.blocked || d.disconnected) this.peekQueue = null;
      if (this.audio?.player) {
        const gain = this.gain();
        if (!gain) this.audio.stop();
        else if (this.audio.player.volume !== gain) this.audio.player.volume = gain;
      }
      if (!locked && !status.mine && this.deferred && this.available()) {
        const {m,at,member} = this.deferred;
        this.deferred = null;
        if (g.members[m.seat]?.id===member) this.handleEvent(m,m.at+Date.now()-at,true);
      }
      if (!locked && !status.mine && this.peekQueue?.length && !this.incoming?.size && this.available() && !this.data.busy &&
          !this.data.mode && !this.data.effects.length && !d.voicePanel && !d.chatQuickOpen) this.replayPeek();
      if (board && (rejoin || newHand) && playing) this.pull();
    },
    // 沿用对局的校时时间及截止时间，打开面板、切换分类都不重新计时。
    turnNotice(mode) {
      const s = this.status;
      if (!mode || !s?.mine || turnLocked(s) || this.paused) return null;
      const now = this.page.now?.() ?? Date.now() + (this.page.offset || 0);
      const seconds = s.seconds || 30;
      const left = s.deadline ? Math.max(0,Math.min(seconds,Math.ceil((s.deadline-now)/1000))) : null;
      if (left === 0) return null;
      return {
        left, urgent:left !== null && left <= 5, danger:s.danger,
        label:this.board && this.page.data.chess && this.page.data.check ? "请应将" : "轮到你了",
        back:this.board ? "回棋盘" : "回牌桌",
        progress:left >= seconds ? 100 : Math.max(0,left-1)*100/seconds
      };
    },
    tickTurn() {
      const d = this.data, turn = this.turnNotice(d.mode);
      if (!d.turn && !turn) return;
      const patch = {turn};
      const changed = !!d.turn !== !!turn;
      if (changed) {
        this.page.setData({propTurn:!!turn});
        Object.assign(patch,panelSize({...d,turn,scrollTop:this.scrolls[d.tab] || 0},this.bounds));
      } else if (turn.left === d.turn.left && turn.danger === d.turn.danger &&
          turn.label === d.turn.label && turn.progress === d.turn.progress) return;
      this.setData(patch);
      if (changed && this.page.data.propTray && !this.board) this.measureTray();
      if (changed && this.data.previewFx) this.measureSample(this.previewTask);
    },
    returnTable() {
      if (!this.data.turn) return;
      const edited = this.data.mode === "edit";
      this.close();
      // 立即停掉当前动画和迟到的座位测量，保留本人操作时暂缓的其他互动。
      this.stopActiveFx();
      if (edited) toast("已暂存，可继续编辑");
    },
    loseTarget() {
      const mode = this.data.mode;
      this.generation++;
      this.counter = this.target = this.beforeLock = this.retry = null;
      clearTimeout(this.sentTimer);
      this.page.setData({propTarget:null});
      this.display(mode==="all" || mode==="edit" ? mode : "quick", {
        chosen:null, receipt:null, sent:false, lostTarget:true,
        feedback:"", name:"", presetKey:"", initial:"", photo:""
      });
      toast("该玩家已离开，请重新选择");
    },
    pickAnother() {
      const generation = this.generation;
      const rows = this.game.members.map((m,i)=>({m,i})).filter(({i})=>this.canReceive(i));
      if (!rows.length) return toast("暂无可互动的牌友");
      // 微信菜单最多显示六项，八人以上的对局也要能选到末位。
      const show = start => {
        const more = rows.length-start>6;
        const choices = rows.slice(start,start+(more ? 5 : 6));
        const itemList = choices.map(({m})=>m.name);
        if (more) itemList.push("更多牌友");
        wx.showActionSheet({itemList,success:({tapIndex})=>{
          if (!this.data.lostTarget || this.generation!==generation) return;
          if (more && tapIndex===choices.length) return show(start+choices.length);
          const row = choices[tapIndex];
          if (row && this.game.members[row.i]?.id===row.m.id) this.open(row.i);
        }});
      };
      show(0);
    },
    expireReply(){
      this.counter=null;
      this.beforeLock=null;
      this.display("quick",{chosen:null,receipt:null,feedback:""});
    },
    canReceive(seat) {
      const g = this.game, p = g?.members[seat];
      if (!p || seat===g.me || p.leaving || g.scheduled?.includes(p.id) || g.joker?.players[seat]?.phase === "left") return false;
      const account = g.match?.players?.[p.id];
      return !account?.leaving && !account?.exit;
    },
    validTarget() {
      const t = this.target;
      return t && this.canReceive(t.seat) && this.game.members[t.seat].id === t.id && t.epoch === this.game.voiceEpoch;
    },
    available() {
      const d = this.page?.data;
      if (!d || !this.status || this.paused || d.duel || d.chatOpen || d.sheet || d.moreOpen || d.disconnected || turnLocked(this.status)) return false;
      return !this.page._tplRuntime || this.page._tplRuntime.live();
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
      this.resetRequests();
      clearTimeout(this.coolTimer);
      this.fetchSeq = (this.fetchSeq || 0) + 1;
      this.close(true);
      this.clearFx();
      this.audio?.destroy();
    },
    resetRequests() {
      this.reading = null;
      this.again = false;
      if (this.sending) {
        this.sending = null;
        this.setData({busy:false});
      }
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
      const measure = this.measureRequest = {};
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
      const fitHand = this.scene==="table" && (this.group==="threeCard" || this.group==="sangong");
      if (dense || fitHand) query.select(".board").boundingClientRect();
      if (fitHand) {
        // 旋转的牌角和看牌键都可能伸出手牌容器。首次测完再显示，避免默认高度先盖住它们。
        query.selectAll(".my-hand .card, .my-hand .look").boundingClientRect();
        if (!this.bounds?.handSpace) this.setData({trayStyle:"visibility:hidden"});
      }
      query.exec(([dock, seats, board, hand]) => {
        if (measure !== this.measureRequest || gen !== this.generation || this.page !== page || !page.data.propTray) return;
        const {windowHeight:h, windowWidth:w, screenHeight, safeArea} = wx.getWindowInfo();
        const safe = safeArea && screenHeight ? Math.max(0,screenHeight-safeArea.bottom) : 0;
        const height = this.scene==="lobby" ? Math.max(dock?.height || 0,124+safe) : dock?.height || 124+safe;
        this.dockHeight = height;
        const bottom = Math.max(0,...(seats || []).map(r=>r.bottom));
        this.bounds = { height, bottom:dock?.bottom || h, seat:bottom };
        if (fitHand) {
          const edge = Math.max(board?.bottom || 0,...(hand || []).map(r=>r.bottom));
          this.bounds.handSpace = Math.floor(Math.min(height,this.bounds.bottom-edge)-safe-4);
        }
        this.setData({trayStyle:"", ...panelSize(this.data,this.bounds)});
        if (dense && board && bottom) {
          // 多人桌下排座位靠近语音和聊天入口，给这两个入口及速发键分配剩余空间。
          const lift = noticeInset({turn:page.data.propTurn && !page.data.propExpanded});
          const gap = board.bottom-bottom-lift;
          const width = Math.max(35,Math.min(50,w*.13,(gap-29)/1.15));
          const quick = Math.max(18,Math.min(28,gap-width*1.15-9));
          const rest = gap-width*1.15-quick;
          const y = Math.max(2,Math.min(31,rest*.53));
          const trigger = y+width*1.15+Math.max(2,Math.min(10,rest*.23));
          const hideQuick = lift && trigger+quick>gap ? ";--prop-quick-display:none" : "";
          const hideVoice = lift && y+width*1.15>gap ? ";--prop-voice-visibility:hidden" : "";
          page.setData({ propSpacing:`--prop-key:${width}px;--prop-y:${y+lift}px;--prop-trigger:${trigger+lift}px;--prop-size:${quick}px${hideQuick}${hideVoice}` });
        } else if (page.data.propSpacing) {
          page.setData({propSpacing:""});
        }
      });
    },
    display(mode, patch = {}) {
      const tray = ["quick","reply","result"].includes(mode) || (!this.board && mode === "all");
      const expanded = !this.board && mode==="all";
      const page = this.page;
      const turn = this.turnNotice(mode);
      if (page && (!!page.data.propTray !== tray || !!page.data.propExpanded !== expanded || !!page.data.propTurn !== !!turn)) {
        const opening = tray && !page.data.propTray;
        const layout = { propTray:tray, propTurn:!!turn };
        if (!this.board) {
          layout.propExpanded = expanded;
          if (!tray) layout.propSpacing = "";
        }
        page.setData(layout);
        if (!this.board && tray && (opening || turn)) this.measureTray();
      }
      this.stopPreview();
      const preserveReply = mode==="login" || mode==="unlock";
      this.setData({ mode, turn, reply:preserveReply ? this.data.reply : null, ...(!tray && !this.data.desk && {trayStyle:""}), ...patch });
      if (mode) this.render();
      this.tickReply();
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
      const d = this.draft;
      // 目录未到时快捷栏只显示兜底贴纸，不能拿来初始化常用草稿。
      if (d && !d.order && this.cat) d.order = quick.map(p=>p.id);
      const slots = pick(list, d?.order);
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
        xiangqi:this.group==="xiangqi" || this.group==="junqi",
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
          points[this.game.me] = {x:hand.left+hand.width/2,y:hand.top+hand.height/2,w:hand.width,h:hand.height,
            hand:this.group==="threeCard" || this.group==="sangong"};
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
      if (!this.canEdit() || !this.available()) return;
      if (seat === this.target?.seat && !full) return this.close();
      if (seat === -1) { this.close(); return this.promptLogin(); }
      const p = this.game.members[seat];
      if (!this.canReceive(seat)) return toast("该玩家已离开");
      const expanded = !this.board && (full || this.data.mode==="all");
      if (!expanded || this.data.mode!=="all") this.close();
      this.target = { seat, name:p.name, id:p.id, epoch:this.epoch };
      this.page.setData({ propTarget:seat });
      this.display(expanded ? "all" : "quick", { ...this.recipient(seat), lostTarget:false, chosen:null, receipt:null, feedback:"" });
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
      const receipt = !this.board && this.data.receipt;
      const chosen = receipt ? this.data.list.find(p=>p.id===receipt.id) : null;
      this.display("quick", { chosen:chosen || null, feedback:"", tab:this.preferredTab() });
    },
    tickReply() {
      clearTimeout(this.replyTimer);
      const { mode, busy, reply } = this.data;
      // 回敬使用消息的剩余时间。触摸、试看、解锁返回都不重置这十秒。
      if (mode!=="reply" || busy || !reply || reply.trial) return;
      const left = reply.until-Date.now();
      if (left<=0) return this.expireReply();
      const seconds = Math.ceil(left/1000);
      if (seconds!==this.data.seconds) this.setData({seconds});
      this.replyTimer = setTimeout(()=>this.tickReply(),left-(seconds-1)*1000);
    },
    outside() {
      if (["quick","reply"].includes(this.data.mode) || (!this.board && this.data.mode==="all")) this.close();
    },
    close(forced = false) {
      this.generation++;
      clearTimeout(this.replyTimer);
      clearTimeout(this.coolTimer);
      clearTimeout(this.sentTimer);
      this.drag = null;
      if (this.pressed && forced === true && this.page) this.page.propInterrupted = true;
      this.pressed = false;
      if (this.page) this.page.setData({ propTarget:null, propDot:this.draft?.seat ?? null });
      this.counter = null;
      this.target = this.returnTo = this.fallbackTab = this.beforeLock = this.grab = null;
      this.display("", { lostTarget:false, chosen:null, receipt:null, sent:false, feedback:"", hover:-1, moving:-1, pending:null, toPin:null,
        tab:this.preferredTab() });
    },
    press() { this.pressed = true; },
    release() { this.pressed = false; },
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
      if (this.status && turnLocked(this.status)) { toast("请先完成本轮操作"); return false; }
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
        this.setData({ pending:null, shelfAnchor:"" }, () => this.setData({ shelfAnchor:"candidates" }));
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
      if (!this.cat) return toast("请先重新加载道具列表");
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
      if (d?.order && !d.order.includes(p.id)) {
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
        const order = this.cat ? this.data.quick.map(p=>p.id) : null;
        this.draft = { order, undo:[], index:order && e?.type === "longpress" ? order.indexOf(dataId(e)) : -1,
          seat:this.target?.seat ?? (this.game.me ? 0 : 1) };
      }
      this.page.setData({ propDot:null });
      if (e?.returnSheet) this.returnTo = { sheet:e.returnSheet };
      else if (this.data.mode === "all") this.returnTo = { id:this.data.chosen?.id };
      else this.returnTo = null;
      this.display("edit", { chosen:null, resumed, receipt:null, feedback:"" });
    },
    change(order, index = -1) {
      const d = this.draft;
      if (!d?.order || this.data.mode !== "edit" || !this.canEdit()) return;
      if (order.join() !== d.order.join()) {
        d.undo.push({ order:d.order, index:d.index });
        if (d.undo.length > 32) d.undo.shift();
      }
      d.order = order;
      d.index = index;
      this.setData({ pending:null });
      this.render();
    },
    undo() {
      const d = this.draft;
      if (!d?.undo.length) return;
      Object.assign(d, d.undo.pop());
      this.setData({ pending:null });
      this.render();
    },
    preset(e) { this.change(this.data.presets[dataId(e)].ids.slice()); },
    slot(e) {
      if (!this.draft || this.suppress) return;
      const i = +dataId(e), order = this.data.slots.map(p=>p.id);
      if (this.data.pending) { order[i] = this.data.pending.id; this.change(order); return; }
      this.draft.index = this.draft.index === i ? -1 : i;
      this.render();
    },
    remove(e) {
      const order = this.data.slots.map(p=>p.id);
      order.splice(+dataId(e),1);
      this.change(order);
    },
    candidate() {
      if (!this.draft) return;
      this.draft.index = -1;
      this.draft.tab = "全部";
      this.setData({ shelfAnchor:"" }, () => this.setData({shelfAnchor:"candidates"}));
      this.render();
      toast("点下方道具加入常用");
    },
    add(e) {
      const id = dataId(e), order = this.data.slots.map(p=>p.id);
      const item = this.data.shelf.find(p=>p.id === id);
      if (!this.draft || !item) return;
      if (this.data.indexPicked >= 0) order[this.data.indexPicked] = id;
      else if (order.length < 6) order.push(id);
      else return this.setData({ pending:this.data.pending?.id === id ? null : item });
      this.change(order);
    },
    move(e) {
      const from = this.data.indexPicked, to = from + Number(dataId(e));
      const order = this.data.slots.map(p=>p.id);
      if (from >= 0 && to >= 0 && to < order.length) this.change(P.reorder(order,from,to),to);
    },
    startDrag(e) {
      this.suppress = false;
      if (this.data.pending || !this.draft) return;
      const drag = this.drag = { from:+dataId(e), start:e.touches[0], order:this.draft.order };
      this.createSelectorQuery().selectAll(".slot").boundingClientRect(rects => {
        if (this.drag !== drag) return;
        drag.rects = rects || [];
        if (drag.end) this.finishDrag(drag);
      }).exec();
    },
    dragOver(e) {
      const drag = this.drag, t = e.touches[0];
      if (!drag || !t || !this.draft) return;
      const dx=t.clientX-drag.start.clientX, dy=t.clientY-drag.start.clientY;
      if (!drag.point && Math.hypot(dx,dy)<7) return;
      drag.point = t;
      if (!drag.rects) return;
      this.setData({ moving:drag.from, hover:slotAt(drag.rects,t), ...(this.data.desk?.rotate ? {dx:dy,dy:-dx} : {dx,dy}) });
    },
    drop(e) {
      const drag = this.drag;
      if (!drag?.point) { this.drag = null; return; }
      this.suppress = true;
      setTimeout(() => { this.suppress = false; }, 250);
      this.setData({ moving:-1, hover:-1 });
      if (e.type === "touchcancel") { this.drag = null; return; }
      // 快速拖动可能先松手，再收到格子的测量结果。只处理仍在编辑的这次拖动。
      drag.end = e.changedTouches?.[0] || drag.point;
      if (drag.rects) this.finishDrag(drag);
    },
    finishDrag(drag) {
      this.drag = null;
      if (this.draft?.order !== drag.order) return;
      const to = slotAt(drag.rects,drag.end);
      if (to >= 0) this.change(P.reorder(this.data.slots.map(p=>p.id), drag.from, to), to);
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
      if (this.data.mode !== "edit" || !this.draft || !this.canEdit()) return;
      if (dataId(e) === "save") {
        if (!this.cat) return toast("请先重新加载道具列表");
        if (this.data.pending) return toast("请先点上方要替换的道具");
        if (!this.data.slots.length) return toast("至少保留一个常用动作");
        prefs({ [this.group]:this.data.slots.map(p=>p.id) });
      }
      this.draft = this.page.propDraft = null;
      this.page.setData({ propDot:null });
      // 从设置进入后若已轮到自己，结束编辑直接回到对局。
      if (this.returnTo?.sheet) {
        const sheet = this.returnTo.sheet;
        this.close();
        if (dataId(e) === "save") this.render();
        if (!this.status.mine) this.page.setData({ sheet });
        return;
      }
      if (dataId(e) !== "save" && this.returnTo && this.validTarget()) {
        const chosen = this.data.list.find(p=>p.id===this.returnTo.id) || null;
        this.returnTo = null;
        this.display("all", { chosen, pending:null });
        return;
      }
      const seat = this.target?.seat;
      if (seat == null) return this.close();
      this.fallbackTab = null;
      this.display("quick", { chosen:null, pending:null, tab:this.preferredTab() });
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
          this.tickReply();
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
      if (this.data.lostTarget) return this.pickAnother();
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
    callCost() {
      if (this.group==="holdem") return this.game.hand?.legal?.callBy;
      if (this.group==="threeCard") return this.page.data.hand?.cost;
    },
    sendCard(p, reply) {
      if (this.board || !p || this.data.busy || !this.validTarget() || !this.available()) return;
      if (this.data.tablePoints && !this.game.hand && !p.locked && P.price(p) && P.price(p)===this.data.balance) {
        return toast("请为开局保留 1 积分");
      }
      const cost=this.callCost(), price=P.price(p), balance=this.data.balance;
      if (this.data.tablePoints && !p.locked && price>0 && cost>0 && this.game.hand?.turn>=0 &&
          !this.page.data.hand?.mine?.out && balance>=cost && balance-price<cost && balance>=price) {
        const generation=this.generation, target=this.target;
        return wx.showModal({
          title:"发送后将不足以跟注",
          content:"桌上可用 "+balance+" 分，发送后剩 "+(balance-price)+" 分，当前跟注需要 "+cost+" 分。",
          confirmText:"仍要发送", cancelText:"暂不发送", confirmColor:"#c43a31",
          success:res=>{
            if (!res.confirm || generation!==this.generation || !this.available() || !this.validTarget() ||
              target!==this.target || balance!==this.data.balance || this.data.busy || this.callCost()!==cost) return;
            this.direct(p,reply);
          }
        });
      }
      return this.direct(p, reply);
    },
    direct(p, reply) {
      if (reply && Date.now()>=reply.until) {
        this.expireReply();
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
      if (!reply || reply.until<=Date.now()) return this.expireReply();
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
        this.expireReply();
        return toast("回敬已过期，未扣积分");
      }
      const id = this.retry?.key === key ? this.retry.id : requestId();
      const attempt = this.retry = this.sending = { key,id,unlock:!!p.locked };
      const current = () => this.sending === attempt && this.page === page && !this.paused;
      const settled = () => {
        if (this.retry === attempt) this.retry = null;
        if (current()) return true;
        // 上一局可能已扣款。只重查账户，不让迟到回执覆盖新余额或重播旧互动。
        if (this.page === page && !this.paused && !this.sending && (p.locked || !g.match)) this.refresh();
        return false;
      };
      this.stopPreview();
      this.setData({ busy:true, sent:false, feedback:"" });
      clearTimeout(this.replyTimer);
      try {
        if (p.locked) {
          const res = await P.unlock(p,id);
          if (!settled()) return;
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
        if (!settled()) return;
        this.cooldown(p,counter);
        if (g.match && res.roomVersion && !chat) {
          if (res.roomVersion > this.game.version && typeof res.balance === "number") {
            this.tableReceipt = {version:res.roomVersion,balance:res.balance};
            this.render();
            page.applyPropBalance?.(res.balance);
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
        if (!this.available() || !this.validTarget()) return;
        const last = this.data.receipt, at = Date.now();
        const combo = last?.id === p.id && at-last.at < 3000 ? last.combo+1 : 1;
        this.fallbackTab = null;
        const receipt = { id:p.id, price, combo, at, reply:!!counter || this.data.mode==="reply" };
        const full=this.data.mode==="all";
        this.display(full ? "all" : "quick", { chosen:full && !this.board ? null : p, receipt, sent:true, name:t.name,
          tab:full ? this.data.tab : this.preferredTab() });
        clearTimeout(this.sentTimer);
        this.sentTimer = setTimeout(()=>this.setData({ sent:false }),1100);
      } catch(e) {
        const rejected = e.statusCode && e.statusCode < 500;
        if (rejected && this.retry === attempt) this.retry = null;
        if (!current()) return;
        const catalog = e.response?.data?.catalog;
        if (catalog) { this.fetchSeq++; this.cat = catalog; this.render(); }
        else if (e.code?.startsWith("prop_") || e.code === "points_insufficient") await this.refresh();
        if (!current() || gen !== this.generation) return;
        const tableShort = g.match && !p.locked && e.code === "points_insufficient";
        if (g.match && !p.locked) page.sync();
        const message = tableShort ? "桌上积分不足，可以换个免费道具" :
          rejected ? P.errorText(e,p.locked ? this.data.walletBalance : this.data.balance) : "结果待确认，请重试或查看积分记录";
        toast(message);
        if (e.code === "prop_reply_expired") return this.expireReply();
        if (e.code === "score_action_forbidden") return this.loseTarget();
        const chosen = this.data.list.find(q => q.id === p.id);
        if (!chosen) return this.expireReply();
        if (this.data.reply) return this.resumeReply();
        this.display(chosen.locked || this.data.mode === "all" ? "all" : "quick", {
          chosen, receipt:null, feedback:rejected ? "" : "结果待确认，重试沿用原请求",
        });
      } finally {
        if (current()) {
          this.sending = null;
          this.setData({ busy:false });
          this.tickReply();
        }
      }
    },
    async pull(seq) {
      if (!this.page || this.paused || !this.board || this.game.phase !== "playing" || seq <= this.cursor) return;
      if (this.reading) { this.again = true; return; }
      const code = this.ref;
      const request = this.reading = {};
      try {
        const res = await this.page.api.send({ action:"props",code,propAfter:this.cursor });
        if (this.reading === request && !this.paused) this.events(res.props, Math.max(res.now || 0, this.page.now()));
      } catch (_) { /* Next heartbeat also checks for missed events. */ }
      finally {
        if (this.reading === request) {
          this.reading = null;
          if (this.again) { this.again = false; this.pull(); }
        }
      }
    },
    events(rows, now) {
      if (!this.page || this.paused) return;
      for (const m of rows || []) {
        if (this.board) {
          if (m.id<=this.cursor) continue;
          this.cursor = m.id;
        }
        // 过滤动画前仍推进房间游标，避免后续心跳重复拉取同一批旧事件。
        if (m.at < this.eventsFrom) continue;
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
      this.deferred = null;
      this.stopActiveFx();
    },
    stopActiveFx() {
      this.incoming = null;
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
