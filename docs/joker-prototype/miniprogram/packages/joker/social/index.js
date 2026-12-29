// 本机演示。所有消息、手势、牌友回复均只存在当前页面，不接入录音或账户服务。
const words = {
  lobby: [["可以开啦",6],["等我一下",22],["欢迎加入",7],["我准备好啦",4],["再喊一位",21],["没问题",2]],
  stage: [["好牌！",3],["让我想想",12],["稳住啊",4],["四灯全亮",16],["再来一局",1],["太会了",6]],
  common: [["手气不错",16],["给你加油",2],["有点心虚",10],["求好牌",18],["你在演我？",8],["别催嘛",22]],
};
const faces = [
  [1,"笑死了"],[2,"比心"],[7,"递茶"],[6,"漂亮"],[4,"稳了"],[18,"求好牌"],[12,"想想"],[15,"牌烫手"],[16,"拿下"],[22,"等一下"],
  [3,"偷看牌"],[11,"嘘"],[19,"快点呀"],[21,"吃瓜"],[24,"等睡着"],[10,"心虚了"],[14,"哭成河"],[17,"晕了"],[20,"气鼓鼓"],[23,"略略略"],
].map(([n,text]) => ({key:"f"+n,n,text,sticker:true}));

// 坐标沿用 table-props 首批道具和互动贴纸，不加载正式对局的发放、扣费逻辑。
const props = [
  ["rose","献玫瑰",2,"送了一束玫瑰给","收到啦，比心！",2],
  ["cheers","干杯",6,"举杯致意，敬","一起干杯！",4],
  ["tea","递茶",6,"递了一杯茶给","好茶，多谢！",7],
  ["heart","比心",14,"比了个心给","也给你一颗心！",2],
  ["cappuccino","卡布奇诺",1,"请喝咖啡，送给","提神了！",6],
  ["tomato","砸番茄",0,"扔了个番茄给","正好做番茄炒蛋！",1],
  ["egg","扔鸡蛋",3,"扔了个鸡蛋给","接住了！",4],
  ["bomb","小炸弹",5,"扔了颗小炸弹给","吓我一跳！",10],
  ["splash","泼冷水",4,"泼了盆冷水给","瞬间清醒！",17],
  ["chicken","抓小鸡",7,"抓了只小鸡送给","被你看穿了",23],
].map(([id,name,cell,line,reply,n]) => {
  const sticker = id === "tea" || id === "heart";
  const rows = sticker ? 4 : 2, x = cell % 4, y = Math.floor(cell / 4);
  return {
    id,name,brief:name,line,reply,n,src:sticker ? "friends" : "props-icons",
    pos:"left:"+(-100*x)+"%;top:"+(-100*y)+"%;height:"+rows*100+"%;",
    fallback:"left:"+x*25+"%;top:"+(100*y/rows)+"%;height:"+(100/rows)+"%;",
  };
});
function picker(page, tab, group = 0) {
  const lobby = page.data.mode === "room";
  const rows = group ? words.common : lobby ? words.lobby : words.stage;
  const items = tab === "faces" ? faces.slice(group*10, group*10+10) :
    rows.map(([text,n]) => ({key:text,n,text}));
  return {tab,group,items,labels:tab === "faces" ? ["热门","更多表情"] : [lobby ? "开局前" : "巡演","通用"]};
}
function patch(page, fields) {
  const delta = {};
  for (const k of Object.keys(fields)) delta["social."+k] = fields[k];
  page.setData(delta);
}
const closed = {
  open:false, quick:false, peek:null, keyboard:0, glance:false, voice:false,
  hold:false, cancel:false, seconds:0, pop:null, effect:null,
};
function fresh() {
  return {
    ...closed, tab:"words", rows:[], unread:0, last:null, target:1, autoClose:false,
    draft:"", ready:false, pin:null, props, quickFaces:faces.slice(0,4),
  };
}
function dataset(e) {
  return e && e.currentTarget && e.currentTarget.dataset || {};
}
function stopHold(page) {
  clearInterval(page.socialClock);
  page.socialTouch = null;
}
function post(page, seat, content) {
  const s = page.data.social, peer = page.data.players[seat];
  if (!peer) return;
  const name = seat ? peer.name : "我";
  const row = {
    ...content, name, seat, avatar:peer.avatar || "", initial:Array.from(name)[0],
    id:s.last ? s.last.id + 1 : 1,
  };
  patch(page, {
    rows:s.rows.slice(-39).concat(row), last:row,
    unread:s.unread + (seat && !s.open ? 1 : 0), pop:s.open || row.gift ? null : row,
  });
  clearTimeout(page.socialPop);
  if (!s.open) page.socialPop = setTimeout(() => patch(page,{pop:null}),2500);
}
function send(page, content) {
  const s = page.data.social;
  if ((!s.open && !s.quick) || !page.data.players[0]) return;
  if (s.autoClose || s.quick || content.gift) page.socialClose();
  post(page,0,content);
  if (page.sound) page.sound("chat-pop");
  const target = s.target, peer = page.data.players[target];
  if (!peer) return;
  clearTimeout(page.socialReply);
  const gift = content.gift;
  if (gift) {
    if (page.vibrate) page.vibrate();
    clearTimeout(page.socialSpark);
    patch(page,{effect:{gift,name:peer.name}});
    page.socialSpark = setTimeout(() => patch(page,{effect:null}),1500);
  }
  // 连点时仅回应最近一条，不让连续的模拟消息盖住手牌。
  const replies = page.data.mode === "room" ? [["来啦！",1],["可以开啦",6],["准备好了",4]] :
    [["漂亮！",6],["下一手我来追",4],["手气真不错",16]];
  const [text,n] = gift ? [gift.reply,gift.n] : replies[(page.data.social.last.id-1)%replies.length];
  page.socialReply = setTimeout(() => {
    const current = page.data.players[target];
    if (current && current.name === peer.name && current.id === peer.id) post(page,target,{text,n});
  },gift ? 1550 : 1050);
}
const methods = {
  socialReset(clear) {
    stopHold(this);
    clearTimeout(this.socialPop);
    clearTimeout(this.socialSpark);
    clearTimeout(this.socialReply);
    if (clear === true) this.setData({social:fresh()});
    else patch(this,closed);
  },
  socialOpen(e) {
    const target = Number(dataset(e).target);
    const toPeer = target > 0 && this.data.players[target];
    patch(this,{...closed,open:true,target:toPeer ? target : 1,unread:0,...picker(this,toPeer ? "props" : "words")});
  },
  socialQuick() {
    if (this.data.social.quick) return this.socialClose();
    const pin = this.data.social.pin, list = picker(this,"words").items;
    const lead = items => [pin,...items.filter(p => p.key !== pin.key)];
    patch(this,{...closed,quick:true,target:1,
      quickWords:(pin && !pin.sticker ? lead(list) : list).slice(0,3),
      quickFaces:(pin && pin.sticker ? lead(faces) : faces).slice(0,4),
    });
  },
  socialClose() { stopHold(this); patch(this,closed); },
  socialStop() {},
  socialGlance(e) { patch(this,{glance:e.type === "touchstart"}); },
  socialTab(e) {
    const s = this.data.social, {tab,group} = dataset(e);
    const next = tab === s.tab ? "" : tab || s.tab || "words";
    patch(this,picker(this,next,Number(group) || 0));
  },
  socialAuto() { patch(this,{autoClose:!this.data.social.autoClose}); },
  socialInput(e) {
    const draft = (e.detail.value || "").slice(0,80);
    patch(this,{draft,ready:!!draft.trim()});
  },
  socialKeyboard(e) {
    const height = e.type === "blur" ? 0 : Number(e.detail.height) || 0;
    if (this.data.social.open) patch(this,{keyboard:Math.max(0,height)});
  },
  socialSend() {
    const text = this.data.social.draft.trim();
    if (!text) return;
    patch(this,{draft:"",ready:false});
    send(this,{text});
  },
  socialPick(e) {
    const {source,index} = dataset(e), s = this.data.social;
    const choice = (s[source] || [])[index];
    if (!choice || s.peek) return;
    if (e.type === "longpress") patch(this,{peek:choice});
    else send(this,choice);
  },
  socialDismiss() { patch(this,{peek:null}); },
  socialPin() {
    const {pin,peek} = this.data.social;
    patch(this,{peek:null,pin:pin && pin.key === peek.key ? null : peek});
  },
  socialEcho(e) {
    const row = this.data.social.rows.find(r => r.id === Number(dataset(e).id));
    if (row && row.seat) send(this,{text:row.text,n:row.n});
  },
  socialTarget(e) {
    const target = Number(dataset(e).target);
    if (target > 0 && this.data.players[target]) patch(this,{target});
  },
  socialGift(e) {
    const gift = props.find(item => item.id === dataset(e).id);
    const peer = this.data.players[this.data.social.target];
    if (!peer) return this.toast("请先选择在座的牌友");
    if (gift) send(this,{text:gift.line+peer.name,gift});
  },
  socialVoice() { patch(this,{voice:!this.data.social.voice,keyboard:0}); },
  socialStart(e) {
    // 只计算按住时长，不采集录音。
    if (!this.data.social.voice || this.socialTouch) return;
    this.socialTouch = {start:Date.now(),y:e.touches[0].clientY};
    if (this.vibrate) this.vibrate();
    patch(this,{hold:true,cancel:false,seconds:0});
    this.socialClock = setInterval(() => {
      const seconds = Math.floor((Date.now()-this.socialTouch.start)/1000);
      if (seconds >= 15) this.socialEnd();
      else patch(this,{seconds});
    },1000);
  },
  socialMove(e) {
    if (!this.socialTouch || !e.touches.length) return;
    const cancel = this.socialTouch.y - e.touches[0].clientY > 45;
    if (cancel !== this.data.social.cancel) patch(this,{cancel});
  },
  socialEnd(e) {
    if (!this.socialTouch) return;
    const ms = Date.now()-this.socialTouch.start;
    const cancelled = this.data.social.cancel || e && e.type === "touchcancel";
    stopHold(this);
    patch(this,{hold:false,cancel:false});
    if (cancelled) return this.toast("已取消");
    if (ms < 500) return this.toast("按住时间太短");
    send(this,{text:"模拟语音 "+Math.min(15,Math.max(1,Math.round(ms/1000)))+" 秒",voice:true});
  },
};
module.exports = {data:{social:fresh()},methods};
