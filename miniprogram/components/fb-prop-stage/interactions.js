const P = require("../../utils/table-props");
const { noticeInset } = require("./panel");
const { impacts } = require("./film/scene");
const { interceptTime } = require("./film/combos");
const dataID = e => e.currentTarget.dataset.id;
const pairSounds = ["egg","bomb","rose","cheers","chicken","throw","splash","splash","throw","cheers","splash","throw","throw","rose","splash","cheers","cheers","throw"];
const rebounds = ["bomb","slipper","rod"];
const fullMotion = () => P.getInteractionPreferences().motion === "full";
const trialMs = 2310, pairMs = 2670;

module.exports = {
  people(sender, target) {
    return [sender, target].map(seat=>{
      const {name, presetKey} = this.recipient(seat);
      return {name:seat===this.game.me?"我":name, presetKey};
    });
  },
  stopPreview() {
    this.previewTask = null;
    clearTimeout(this.previewTimer);
    if (this.data.previewFx || this.data.review || this.data.anchor) {
      const reset = !this.board && this.data.previewFx && !this.data.receipt;
      this.setData({previewFx:null, review:null, anchor:"", ...(reset && {chosen:null})});
    }
  },
  holdQuick(e) {
    if (this.board) return this.edit(e);
    this.tryItem(e);
  },
  holdItem(e) {
    if (this.board) return this.pin(e);
    this.tryItem(e);
  },
  tryItem(e) {
    const {mode, busy, quick, library} = this.data;
    if (busy || !this.validTarget() || !this.available() || !["quick","all"].includes(mode)) return;
    const p = (mode==="quick" ? quick : library).find(item=>item.id===dataID(e));
    if (!p) return;
    this.ignoreTap = Date.now()+350;
    this.stopPreview();
    this.setData({chosen:p,receipt:null,sent:false});
    this.render();
    this.showSample(p,null);
  },
  sampleReply() {
    const {mode,reply,replyItem,busy} = this.data;
    if (mode!=="reply" || !this.board || reply?.trial || !reply?.pair || !replyItem ||
        !this.validTarget() || !this.available() || busy) return;
    this.stopPreview();
    this.showSample(replyItem,reply.pair);
  },
  preview() {
    const p = this.data.chosen;
    if (!this.board || !p || this.data.mode!=="all" || !this.available() || this.data.busy) return;
    this.stopPreview();
    const pair = this.counter?.to===p.id ? this.counter : null;
    this.showSample(p,pair);
  },
  showSample(p,pair,next,hold=false,resume=false) {
    const task = this.previewTask = {};
    this.measureSample(task, sampleHeight=>{
      const people = this.people(this.game.me,this.target.seat);
      const previewFx = {p:pair?.first || p, hold, offset:resume?interceptTime:0, people:pair?people.reverse():people, started:Date.now(),
        title:pair?.name || p.name, pair:pair?.id ?? null, trial:true, full:fullMotion()};
      this.setData({previewFx, sampleHeight});
      if (!hold) this.previewTimer = setTimeout(next || (()=>this.stopPreview()),pair?pairMs-previewFx.offset:trialMs);
    });
  },
  // 回合提醒出现或消失时只调整试看区域，不重新播放或延长计时。
  measureSample(task, ready) {
    const start = rects=>{
      if (task!==this.previewTask || !this.validTarget() || !this.available()) return;
      const rect = rects?.[0], desk = this.data.desk;
      const top = desk ? desk.height - ((desk.rotate ? rect?.width : rect?.height) || 124) :
        rect?.top || wx.getWindowInfo().windowHeight*.3;
      const sampleHeight = Math.max(1,top-noticeInset(this.data));
      if (ready) ready(sampleHeight);
      else this.setData({sampleHeight});
    };
    if (!this.createSelectorQuery) return start();
    const q = this.createSelectorQuery();
    const {mode,reply} = this.data;
    const panel = mode==="reply" && !reply?.trial ? ".reply-panel" :
      mode==="all" || mode==="quick" ? ".picker" : ".tray";
    q.select(panel).boundingClientRect();
    q.exec(start);
  },
  review(e) {
    if (!this.board || this.data.mode!=="all" || this.data.busy || this.counter || !this.available()) return;
    const list = this.data.library;
    const i = this.data.review ? this.data.review.i + Number(dataID(e)) : 0;
    this.reviewItem(list,i);
  },
  reviewItem(list,i) {
    const p = list[i];
    if (!p || !this.validTarget() || !this.data.library.some(s=>s.id===p.id)) return this.stopReview();
    clearTimeout(this.previewTimer);
    const request = this.previewTask = {};
    this.setData({chosen:p,review:{i,total:list.length},anchor:"prop-"+p.id},()=>{
      if (request===this.previewTask) this.showSample(p,null,()=>this.reviewItem(list,i+1));
    });
  },
  stopReview() {
    this.stopPreview();
    this.render();
  },
  combos() {
    if (!this.validTarget() || !this.available() || this.data.busy) return;
    this.counter = null;
    this.display("all",{tab:"组合技",chosen:null,receipt:null,feedback:""});
  },
  watch(e) {
    if (!this.validTarget() || !this.available() || this.data.busy) return;
    const id = dataID(e);
    const list = this.data.pairs;
    const index = id==="all" ? 0 : list.findIndex(r=>r.id===+id);
    this.showPair(list,index,id==="all");
  },
  showPair(list,i,series,resume=false) {
    const r = list[i];
    if (!r || !this.validTarget() || !this.available()) return this.combos();
    this.display("result",{result:r,playing:true,position:series?(i+1)+" / "+list.length+" · ":""});
    const request = this.previewTask = {};
    this.setData({chosen:null},()=>{
      if (this.previewTask!==request) return;
      this.showSample(r.first,r,()=>{
        if (series && i+1<list.length) return this.showPair(list,i+1,true);
        this.stopPreview();
        this.setData({playing:false});
      },false,resume);
    });
  },
  // 组合技页的我来回敬是本地排练，不构造订单和聊天请求。
  rehearse(e) {
    const r = this.data.pairs.find(r=>r.id===+dataID(e));
    if (!r || !this.validTarget() || !this.available() || this.data.busy) return;
    this.display("reply",{reply:{trial:true,pair:r,line:(this.data.desk?"":"试看 · ")+this.data.name+" 发来"+r.first.name}});
    const task = this.previewTask = {};
    this.setData({chosen:null},()=>{
      if (this.previewTask!==task) return;
      this.showSample(r.first,r,null,true);
    });
  },
  pairTap(e) { return this.board ? this.watch(e) : this.startPair(e); },
  startPair(e) {
    const result = !this.board && this.data.mode==="result" && !this.data.playing && this.data.result?.id===+dataID(e);
    if (!result && (this.data.mode!=="all" || this.data.tab!=="组合技")) return;
    const r = this.data.pairs.find(r=>r.id===+dataID(e));
    if (result && (!r || r.first.label!==this.data.result.first.label)) {
      this.combos();
      return P.toast("道具已更新，请重新确认");
    }
    if (r && this.validTarget() && this.available() && !this.data.busy) {
      this.counter = null;
      if (!this.board) return this.sendCard(r.first);
      if (this.quickBoard(r.first)) return this.send(r.first,true);
      this.all(r.first);
    }
  },
  counterPick() {
    const r = this.data.reply;
    if (!r?.trial || !r.pair || this.data.busy || !this.available() || !this.validTarget()) return;
    return this.showPair([r.pair],0,false,true);
  },
  // 只缓存本桌本局的展示事件。连发同一道具合成一次动画，不重发请求。
  queuePeek(m, at, count = 1) {
    const g = this.game, target = m.chatTarget ?? m.target;
    if (!g.members[m.seat] || !g.members[target]) return;
    const queue = this.peekQueue || (this.peekQueue = []);
    const last = queue[queue.length-1];
    const entry = {m, at, count, from:g.members[m.seat].id, to:g.members[target].id};
    if (last && !m.propReplyTo && !last.m.propReplyTo && last.from === entry.from && last.to === entry.to &&
        m.propId === last.m.propId && m.sticker === last.m.sticker) {
      entry.count += last.count;
      queue.pop();
    }
    queue.push(entry);
  },
  holdIncoming() {
    // 补播途中轮到自己，尚未命中的道具仍排在原队列前面。
    const waiting = this.peekQueue || [];
    this.peekQueue = [];
    for (const {m,at,count} of this.incoming?.values() || []) this.queuePeek(m,at,count);
    this.peekQueue.push(...waiting);
    const prior = this.deferred;
    if (prior && this.game.members[prior.m.seat]?.id === prior.member) this.queuePeek(prior.m,prior.at);
  },
  replayPeek() {
    const {m,at,count,from,to} = this.peekQueue.shift();
    const members = this.game.members;
    if (members[m.seat]?.id !== from || members[m.chatTarget ?? m.target]?.id !== to) return;
    this.handleEvent(m,m.at+Date.now()-at,true,count);
  },
  // 仅服务端接受的引用可以形成组合。相邻的普通消息不能拼成一次回敬。
  handleEvent(m,now,delayed=false,replayCount=0) {
    const id = m.propId || (P.stickers.includes(m.sticker) ? P.ids[8+P.stickers.indexOf(m.sticker)] : "");
    const seat = m.chatTarget ?? m.target;
    const g = this.game;
    if (!g.members[m.seat] || !g.members[seat] || m.seat===seat || !P.ids.includes(id)) return;
    const name = g.members[m.seat].name;
    const paired = P.replyRecipe(m,this.board);
    if (this.board && !delayed) {
      const line = name+" "+P.caption(id,g.members[seat].name)+(paired?" · "+paired.name:"");
      this.page.setData({propHistory:[line,...(this.page.data.propHistory||[])].slice(0,12)});
    }
    const {motion,haptics} = P.getInteractionPreferences();
    const age = Math.max(0,now-m.at);
    if (!Number.isFinite(m.at) || (!replayCount && age>(delayed?9500:2500)) || this.muted || !P.prefs().receive ||
      motion==="off" || this.status.blocked || this.page.data.duel) return;
    if (this.status.peeking || (!delayed && this.peekQueue?.length)) {
      if (seat===g.me || paired) this.queuePeek(m,Date.now()-age);
      return;
    }
    if (this.status.mine && !this.data.mode) {
      // 本人正在操作牌桌或棋盘时不主动弹出回敬；已打开的道具栏仍可互动。
      if (!delayed && (seat===g.me || paired)) this.deferred = {m,at:Date.now()-age,member:g.members[m.seat].id};
      return;
    }
    const {mode,chosen,busy} = this.data;
    const canReply = !this.pressed && !this.data.reply?.trial &&
      (!mode || (["reply","quick"].includes(mode) && !chosen && this.target?.seat===m.seat));
    let offer = !paired && this.data.pairs.find(r=>r.from===id);
    if (!paired && !this.board && id==="gongfu") {
      const tea = this.data.pairs.find(r=>r.from==="tea");
      if (tea) offer = {...P.recipeFor(tea,true), first:P.item(id)};
    }
    // 补播不延长回敬时限。只允许最后一条仍在有效期内的互动弹出面板。
    if (!paired && seat===g.me && !this.peekQueue?.length && age<9500 && this.available() && !busy && canReply) {
      const action = this.data.list.find(p=>p.id===id);
      if (action && this.canReceive(m.seat)) {
        this.target = {seat:m.seat,id:g.members[m.seat].id,name,epoch:this.epoch};
        this.page.setData({propTarget:m.seat});
        this.display("reply",{...this.recipient(m.seat),lostTarget:false,chosen:null,receipt:null,reply:{id,line:name+" "+P.caption(id,"你"),
          label:action.label,locked:!!action.locked,pair:offer||null,reference:m.id,until:Date.now()+10000-age}});
      }
    }
    const stamp = this.fxEpoch;
    if ((this.page.data.hand?.canLook || replayCount) && (seat===g.me || paired)) {
      if (!this.incoming) this.incoming = new Map();
      this.incoming.set(m.id,{m, at:Date.now()-age, count:replayCount || 1});
    }
    const sender = paired?seat:m.seat, target = paired?m.seat:seat;
    this.measure(points=>{
      if (stamp!==this.fxEpoch) return;
      if (!points[sender] || !points[target] || (this.status.mine && !this.data.mode) || this.status.peeking) {
        this.incoming?.delete(m.id);
        return;
      }
      const animation = {id:m.id, seat:target, sender, from:points[sender], to:points[target],
        p:P.item(paired?paired.from:id), full:motion==="full", at:m.at, haptics, people:this.people(sender,target)};
      if (paired) {
        const held = this.data.effects.find(f=>f.id===m.propReplyTo);
        animation.pair = paired.id;
        animation.title = paired.name;
        if (held || !delayed) animation.offset = interceptTime;
      } else if (this.board && offer && (seat!==g.me || this.data.reply?.reference===m.id)) {
        // 双方保持同一个拦截点。窗口内的回敬替换待命场景，避免再次投掷。
        animation.wait = Math.max(450,Math.min(5000,10000-age));
        animation.hold = true;
        animation.pair = offer.id;
      }
      this.fly(animation,replayCount);
    });
  },
  fly(fx,replayCount=0) {
    const {sender,seat,p,at} = fx;
    fx.cards = !this.board;
    // 避开底栏，尤其是麻将左下角会被底栏盖住的本人头像。
    if (this.page.data.propTray && (p.art>=60 || fx.pair>=8)) {
      const desk = this.data.desk;
      const {windowHeight,screenHeight,safeArea} = wx.getWindowInfo();
      const safe = screenHeight && safeArea ? Math.max(0,screenHeight-safeArea.bottom) : 0;
      const dock = this.board ? this.data.boardDock : this.dockHeight || 124+safe;
      fx.height = Math.max(100,(desk?.height || windowHeight) - dock - noticeInset(this.data));
      if (fx.cards && (sender===this.game.me || seat===this.game.me)) {
        const key = sender===this.game.me ? "from" : "to", point = fx[key];
        fx[key] = desk ? {x:42,y:fx.height-49,w:54,h:54,own:true} :
          {...point, y:Math.min(point.y,fx.height-61),own:true};
      }
    }
    if (fx.cards && fx.full && fx.pair==null && ["egg","tomato","slipper"].includes(p.id)) fx.flight = 1000;
    fx.own = fx.from.own?0:fx.to.own?1:-1;
    const key = fx.key = ++this.serial;
    fx.started = Date.now();
    const tag = sender+"/"+seat+"/"+p.id;
    const prev = this.chains[tag];
    fx.combo = replayCount || (prev && at-prev.at<3000 ? prev.combo+1 : 1);
    this.chains[tag]={at,combo:fx.combo};
    // 连发间隔可能短于飞行时间。让上一件先命中，后一件无需排队。
    const others = this.data.effects.filter(v=>{
      if (v.seat!==seat || (fx.pair==null && v.flight && fx.started-v.started<v.flight)) return true;
      this.resetHit(v);
      return false;
    });
    if (others.length>3) this.resetHit(others.shift());
    this.page.setData({["propHits."+seat]:""});
    this.setData({effects:others.concat(fx)});
    const current = () => !!this.page && this.data.effects.some(v=>v.key===key);
    if (fx.hold) {
      this.later(()=>{if(current())this.releaseHeld(fx.id);},fx.wait);
      return;
    }
    this.finishFx(fx,current);
  },
  releaseHeld(id) {
    const fx = this.data.effects.find(f=>f.id===id && f.hold);
    if (!fx) return;
    if (this.counter?.reference===id && this.counter.until>Date.now()) {
      this.later(()=>this.releaseHeld(id),this.counter.until-Date.now());
      return;
    }
    const next = {...fx,hold:false,pair:null,offset:interceptTime,started:Date.now()};
    this.setData({effects:this.data.effects.map(f=>f.key===fx.key?next:f)});
    this.finishFx(next,()=>!!this.page && this.data.effects.some(v=>v.key===fx.key));
  },
  resetHit(fx) {
    const from = fx.pair!=null && !fx.hold && rebounds.includes(fx.p.id);
    this.page?.setData({["propHits."+(from?fx.sender:fx.seat)]:""});
  },
  finishFx(fx,current) {
    const {full,p,seat,sender,haptics,offset=0} = fx;
    const pair = fx.pair!=null ? P.recipes[fx.pair] : null;
    const rebound = pair && rebounds.includes(p.id);
    const target = rebound?sender:seat;
    const ms = pair ? rebound ? p.id==="rod"?1690:1661 : 960 : fx.flight || impacts[p.id] || 655;
    if (this.incoming?.has(fx.id)) this.later(()=>this.incoming?.delete(fx.id),full?Math.max(0,ms-offset):0);
    const extra = fx.flight ? fx.flight-impacts[p.id] : 0;
    const duration = full?(pair?pairMs:trialMs)+extra-offset:900;
    if (pair ? pair.id>=8 : p.art>=60) {
      const caption = text => {
        if (current() && this.data.effects[this.data.effects.length-1]?.key===fx.key) this.setData({caption:{key:fx.key,text}});
      };
      if (pair && full) caption(pair.name);
      this.later(()=>caption(pair ? pair.name+" · "+pair.line : p.line),full?Math.max(0,(pair?960:655)-offset):0);
      this.later(()=>{if(this.data.caption?.key===fx.key)this.setData({caption:null});},duration);
    }
    if (full) {
      const sound = pair ? pairSounds[pair.id] : P.soundFor(p);
      if (!offset && ["slipper","fish","egg","tomato"].includes(p.id)) this.audio.play("throw",()=>this.gain());
      const soundAt = pair?.id>=8 ? 960 : p.art>=60 && !pair ? 655 : ms;
      this.later(()=>{if(current())this.audio.play(sound,()=>this.gain());},Math.max(0,soundAt-offset));
      this.later(()=>{
        if (!current()) return;
        if (fx.cards && !pair && this.data.effects.length>1) {
          const effects = this.data.effects.filter(v=>v.seat!==seat || v.key>=fx.key || (v.flight && Date.now()<v.started+v.flight));
          if (effects.length!==this.data.effects.length) this.setData({effects});
        }
        if (!pair || rebound) {
          const hit = rebound && p.id==="rod" ? "fish" : p.id==="wind" && fx.to.x<fx.from.x ? "wind-left" : p.id;
          const reset = {buoy:1760,wind:1590,chili:1150}[p.id] || 500;
          this.page.setData({["propHits."+target]:hit});
          this.later(()=>{if (current()) this.page?.setData({["propHits."+target]:""});},reset);
        }
        if (p.id==="bomb" && target===this.game.me && haptics) wx.vibrateShort?.({type:"light"});
      },Math.max(0,ms-offset));
    }
    this.later(()=>{
      if (current()) this.setData({effects:this.data.effects.filter(v=>v.key!==fx.key)});
    },duration);
  },
};
