const P = require("../../utils/table-props");
const { impacts } = require("./film/scene");
const { interceptTime } = require("./film/combos");
const dataID = e => e.currentTarget.dataset.id;
const soundFor = p => p.sticker ? ["chicken","cappuccino","cheers","rose"][p.n-8] : p.id;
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
      this.setData({previewFx:null, review:null, anchor:""});
    }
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
    const start = rects=>{
      if (task!==this.previewTask || !this.validTarget() || !this.available()) return;
      const top = rects?.[0]?.top || wx.getWindowInfo().windowHeight*.3;
      const people = this.people(this.game.me,this.target.seat);
      const previewFx = {p, hold, offset:resume?interceptTime:0, people:pair?people.reverse():people, started:Date.now(),
        title:pair?.name || p.name, pair:pair?.id ?? null, trial:true, full:fullMotion()};
      this.setData({previewFx, sampleHeight:Math.max(1,top)});
      if (!hold) this.previewTimer = setTimeout(next || (()=>this.stopPreview()),pair?pairMs-previewFx.offset:trialMs);
    };
    if (!this.createSelectorQuery) return start();
    const q = this.createSelectorQuery();
    q.select(this.data.mode==="all"?".sheet":".tray").boundingClientRect();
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
    if (!this.board || !this.validTarget() || !this.available() || this.data.busy) return;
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
    if (!this.board || !r || !this.validTarget() || !this.available() || this.data.busy) return;
    this.display("reply",{reply:{trial:true,pair:r,line:"试看 · "+this.data.name+" 发来"+r.first.name}});
    clearTimeout(this.idle);
    const task = this.previewTask = {};
    this.setData({delay:0},()=>{
      if (this.previewTask!==task) return;
      this.showSample(r.first,r,null,true);
    });
  },
  startPair(e) {
    if (this.data.mode!=="all" || this.data.tab!=="组合技") return;
    const r = this.data.pairs.find(r=>r.id===+dataID(e));
    if (r && this.validTarget() && this.available() && !this.data.busy) {
      this.counter = null;
      if (!this.board) return this.sendCard(r.first);
      this.all(r.first);
    }
  },
  counterPick() {
    const r = this.data.reply;
    if (!r?.pair || this.data.busy || !this.available() || !this.validTarget()) return;
    if (r.trial) return this.showPair([r.pair],0,false,true);
    if (!this.board) return this.sendCard(this.data.list.find(p=>p.id===r.pair.to),r);
    this.counter = { ...r.pair, reference:r.reference, until:r.until };
    this.display("all",{chosen:r.pair.counter,tab:"全部",anchor:"prop-"+r.pair.to,feedback:""});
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
    const paired = m.propReplyTo && P.recipes.find(r=>r.to===id);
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
    if (this.status.mine || this.status.urgent) {
      // 双人对局里，对手发来时通常正轮到我。操作结束再展示，不能抢占走棋。
      if (!delayed && (seat===g.me || paired)) this.deferred = {m,at:Date.now()-age,member:g.members[m.seat].id};
      return;
    }
    const {mode,chosen,busy} = this.data;
    const canReply = !this.pressed && !this.data.reply?.trial &&
      (!mode || (["reply","quick"].includes(mode) && !chosen && this.target?.seat===m.seat));
    const offer = !paired && this.data.pairs.find(r=>r.from===id);
    // 补播不延长回敬时限。只允许最后一条仍在有效期内的互动弹出面板。
    if (!paired && seat===g.me && !this.peekQueue?.length && age<9500 && this.available() && !busy && canReply) {
      const action = this.data.list.find(p=>p.id===id);
      if (action && !g.members[m.seat].leaving && !g.scheduled?.includes(g.members[m.seat].id)) {
        this.target = {seat:m.seat,id:g.members[m.seat].id,name,epoch:this.epoch};
        this.page.setData({propTarget:m.seat});
        this.display("reply",{...this.recipient(m.seat),chosen:null,receipt:null,reply:{id,line:name+" "+P.caption(id,"你"),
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
      if (!points[sender] || !points[target] || this.status.mine || this.status.urgent || this.status.peeking) {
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
    const from = fx.pair!=null && !fx.hold && ["bomb","slipper"].includes(fx.p.id);
    this.page?.setData({["propHits."+(from?fx.sender:fx.seat)]:""});
  },
  finishFx(fx,current) {
    const {full,p,seat,sender,haptics,offset=0} = fx;
    const pair = fx.pair!=null ? P.recipes[fx.pair] : null;
    const rebound = pair && ["bomb","slipper"].includes(p.id);
    const target = rebound?sender:seat;
    const ms = pair ? rebound?1661:955 : fx.flight || impacts[p.id] || 650;
    if (this.incoming?.has(fx.id)) this.later(()=>this.incoming?.delete(fx.id),full?Math.max(0,ms-offset):0);
    const extra = fx.flight ? fx.flight-impacts[p.id] : 0;
    if (full) {
      const sound = pair ? ["egg","bomb","rose","cheers","chicken","throw","splash","splash"][pair.id] : soundFor(p);
      if (!offset && ["slipper","fish","egg","tomato"].includes(p.id)) this.audio.play("throw",()=>this.gain());
      this.later(()=>{
        if (!current()) return;
        if (fx.cards && !pair && this.data.effects.length>1) {
          const effects = this.data.effects.filter(v=>v.seat!==seat || v.key>=fx.key || (v.flight && Date.now()<v.started+v.flight));
          if (effects.length!==this.data.effects.length) this.setData({effects});
        }
        if (!pair || rebound) this.page.setData({["propHits."+target]:p.id});
        this.later(()=>{if (current()) this.page?.setData({["propHits."+target]:""});},500);
        if (p.id==="bomb" && target===this.game.me && haptics) wx.vibrateShort?.({type:"light"});
        this.audio.play(sound,()=>this.gain());
      },Math.max(0,ms-offset));
    }
    this.later(()=>{
      if (current()) this.setData({effects:this.data.effects.filter(v=>v.key!==fx.key)});
    },full?(pair?pairMs:trialMs)+extra-offset:900);
  },
};
