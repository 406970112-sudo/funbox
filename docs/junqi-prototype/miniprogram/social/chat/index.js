// 使用棋桌原有的快捷语、表情翻页、长按固定和按住看棋交互。消息只保存在组件内。
const { stickers, details } = require("./stickers");
const words = [
  ["好棋！",6], ["让我想想",12], ["小心地雷",9], ["军旗在哪？",8],
  ["工兵立功了",16], ["守得漂亮",2], ["大胆进攻！",4], ["护好司令",22],
  ["别急，慢慢下",7], ["能悔一步吗",22], ["等我一下",24], ["再来一局",1],
];
const greetings = [
  ["可以开啦",6], ["等我一下",24], ["开局后开麦",9], ["我准备好了",4],
  ["收到",6], ["马上回来",22], ["来啦",1], ["欢迎加入",7], ["等你开局",24],
];
const faces = [1,7,21,2,19,9,14,10,17,4,11,12,13,16,23,22,6,20,8,24].map((sticker,index) =>
  ({sticker,index,key:"s"+sticker,short:stickers[sticker-1].slice(0,3),text:stickers[sticker-1],detail:details[sticker-1]}));
const closed = {chatOpen:false, chatQuickOpen:false, chatGlance:false, chatKeyboard:0,
  chatFocus:false, chatPeek:null, chatAway:false, chatDetail:0, voicePanel:false, holding:false};
const keys = e => e.currentTarget.dataset;
const getY = e => e.changedTouches?.[0]?.clientY || e.touches?.[0]?.clientY || 0;
function voice(joined=false, mic=false, all=false, volume=100, holding=false) {
  return {
    joined, mic, all, volume, count:joined ? 2 : 0,
    micButton:{label: mic ? "开麦" : "只听", action: mic ? "闭麦" : "开麦", icon:mic?4:3, statusIcon:mic?7:9},
    list:[{seat:0,speaking:holding,mic}, {seat:1,muted:all}],
  };
}
Component({
  properties: {
    players:Array, seats:{type:Number,value:2}, lobby:Boolean, blocked:Boolean,
    mine:Boolean, left:{type:null,value:null}, step:Number, progress:Number, motion:String,
  },
  data: {
    ...closed, mode:"table", talkGame:"junqi", partner:"棋友", me:0, members:[], count:2, voice:voice(),
    chatPulse:{},chatRows:[],chatMeta:{},chatRecentTwo:[],chatPreview:null,chatUnread:0,chatLast:0,
    chatDraft:"",chatCanSend:false,chatAutoClose:false,chatLength:0,chatTab:"quick",chatCategory:"",
    chatStickers:stickers,chatStickerDetails:details,chatMentions:[],chatReplyChips:[],chatPages:[],
  },
  observers: {
    "lobby,players,seats,mine,step"() {
      if (!this.readyForChat) return;
      this.updateContext();
    },
    blocked(value) { if (value && this.readyForChat) this.close(); },
  },
  lifetimes: {
    attached() {
      this.readyForChat = true;
      this.updateContext();
      try { this.pin = wx.getStorageSync("junqi.sample.pin." + this.data.mode); } catch (_) {}
      this.setData({chatAutoClose:this.data.lobby});
      this.pickList("quick");
    },
    detached() { clearTimeout(this.response); this.readyForChat = false; },
  },
  pageLifetimes: {
    hide() { this.close(); },
    resize() { if (this.data.chatQuickOpen) this.placeDock(); },
  },
  methods: {
    noop() {},
    updateContext() {
      const {lobby,players,seats,mine,step} = this.data;
      const members = (players || []).slice(0,seats);
      const name = members[1]?.name || "棋友";
      this.setData({
        members, count:seats, mode:lobby?"lobby":"table",
        chatPulse:{lobby,myTurn:!lobby&&mine,handNumber:step,unit:"手",statusText:lobby ?
          seats<2?"等待好友加入":"双方已入座" : mine?"轮到你走棋":name+" 思考中"},
        chatReplyChips:lobby?["等我一下","我准备好了","可以开啦"]:["好棋！","让我想想","再来一局"],
        chatMentions:members.length===2?[{seat:1,name}]:[],
      });
    },
    close() {
      if (this.data.chatKeyboard) wx.hideKeyboard?.();
      if (this.data.holding) this.abortHold();
      this.setData(closed);
    },
    pickList(tab,category) {
      if (!tab) return this.setData({chatTab:"",chatPeek:null});
      const lobby = this.data.lobby;
      const phrases = (lobby?greetings:words).map(([text,sticker],index) =>
        ({text,sticker,index,key:"q"+index,phraseId:index+1}));
      const rank = list => list.map(p => p.key === this.pin ? {...p,pinned:true} : p)
        .sort((a,b) => Number(!!b.pinned) - Number(!!a.pinned));
      this.choices = {quick:rank(phrases),stickers:rank(faces)};
      const quick = tab === "quick";
      const cats = quick ? ["推荐",lobby?"开局前":"军棋专属","全部"] : ["热门","情绪","全部"];
      const cat = cats.includes(category) ? category : cats[0];
      let list = this.choices[tab];
      const size = quick ? 6 : 10;
      if (cat === cats[0]) list = list.slice(0,size);
      else if (cat === cats[1]) list = quick ? list.filter(p=>p.index>=2&&p.index<8) :
        list.filter(p=>[1,2,4,6,8,9,11,14,17,20,21,23,24].includes(p.sticker));
      const pages = [];
      for (let i=0; i<list.length; i+=size) pages.push({key:cat+i,items:list.slice(i,i+size)});
      this.lastTab = tab;
      this.setData({
        chatTab:tab,chatCategory:cat,chatCategories:cats,chatPage:0,chatPages:pages,
        chatOneRow:list.length<=size/2,chatPeek:null,chatPin:phrases.concat(faces).find(p=>p.key===this.pin)?.text||"",
        chatDockPhrases:this.choices.quick.slice(0,3),chatDockStickers:this.choices.stickers.slice(0,4),
      });
    },
    openTableChat(e) {
      if (this.data.blocked) return;
      this.pickList(this.lastTab||"quick",this.data.chatCategory);
      this.setData({...closed,chatOpen:true,chatUnread:0,chatFocus:!!keys(e).compose},()=>{
        this.measureFeed();
        this.chatLatest();
      });
    },
    dismissTableChat() { this.close(); },
    chatBackdrop() { if (this.data.chatKeyboard) this.hideKeyboard(); else this.close(); },
    chatHistoryTap() { if (this.data.chatKeyboard) this.hideKeyboard(); },
    chatDrag(e) { this.dragY=getY(e); },
    chatDrop(e) { if (getY(e)-this.dragY>36) this.close(); },
    glanceTable() { this.setData({chatGlance:true}); },
    endGlanceTable() { this.setData({chatGlance:false}); },
    cancelChatTouch() { this.endGlanceTable(); },
    toggleChatAutoClose() { this.setData({chatAutoClose:!this.data.chatAutoClose}); },
    changeChatTab(e) {
      const tab=keys(e).tab;
      this.pickList(tab || (this.data.chatTab?"":this.lastTab||"quick"));
      this.measureFeed();
    },
    changeChatPage(e) { this.setData({chatPage:Number(keys(e).page??e.detail.current)}); },
    changeChatCategory(e) { this.pickList(this.data.chatTab,keys(e).category); },
    toggleChatDetail(e) { this.setData({chatDetail:keys(e).id===this.data.chatDetail?0:keys(e).id}); },
    openChatQuickDock() {
      if (this.data.blocked) return;
      if (this.data.chatQuickOpen) return this.close();
      this.setData({...closed,chatQuickOpen:true},()=>this.placeDock());
    },
    placeDock() {
      const q=this.createSelectorQuery();
      q.select(this.data.lobby?".lobby-chat-speed":".chat-quick-trigger").boundingClientRect();
      q.select(".chat-quick-dock").boundingClientRect();
      q.exec(([button,dock])=>{
        if (!button||!dock||!this.readyForChat||!this.data.chatQuickOpen) return;
        const {windowWidth:w,windowHeight:h} = wx.getWindowInfo();
        const x=button.left+button.width/2;
        const left=Math.max(10,Math.min(w-dock.width-10,x-dock.width/2));
        const down=button.top<dock.height+12;
        const top=down?Math.min(h-dock.height-10,button.bottom+9):button.top-dock.height-5;
        this.setData({dockBelow:down,quickStyle:"left:"+left+"px;top:"+top+"px;--tip:"+(x-left)+"px"});
      });
    },
    dismissChatQuickDock() { this.close(); },
    peekChatItem(e) {
      const {type,index}=keys(e);
      const chatPeek=this.choices[type].find(p=>p.index===Number(index));
      if(chatPeek) this.setData({chatPeek});
    },
    clearChatPeek() { this.setData({chatPeek:null}); },
    toggleChatPin() {
      const item=this.data.chatPeek;
      if(!item) return;
      this.pin=item.pinned?"":item.key;
      try { wx.setStorageSync("junqi.sample.pin."+this.data.mode,this.pin); } catch (_) {}
      this.pickList(this.data.chatTab||"quick",this.data.chatCategory);
    },
    pickChatItem(e) {
      const {type,index}=keys(e);
      const p=this.choices[type].find(p=>p.index===Number(index));
      if(!p || this.data.chatPeek) return;
      this.send(type==="quick"?{text:p.text,quickSticker:p.sticker}:{sticker:p.sticker});
    },
    echoChatMessage(e) {
      const m=this.data.chatRows.find(p=>p.id===Number(keys(e).id));
      if(m) this.send({text:m.text,sticker:m.sticker,quickSticker:m.quickSticker},true);
    },
    sendChatText(e) {
      const text=(e.detail?.value??this.data.chatDraft).trim();
      if(!text) return;
      this.send({text});
      this.clearChatDraft();
    },
    send(body,echo=false) {
      this.post(body,0);
      if (this.data.chatAutoClose || this.data.chatQuickOpen) this.close();
      clearTimeout(this.response);
      if (echo || this.data.seats<2) return;
      this.response=setTimeout(()=>{
        if(!this.readyForChat||this.data.seats<2) return;
        const reply=this.data.lobby ? {text:"我准备好了",quickSticker:4} :
          body.sticker ? {sticker:6} : body.text==="好棋！" ? {text:"过奖啦",quickSticker:7} :
          this.data.mine ? {text:"别急，慢慢下",quickSticker:7} : {text:"让我想想",quickSticker:12};
        this.post(reply,1);
      },1050);
    },
    post(body,seat) {
      const d=this.data, id=d.chatLast+1;
      const row={id,seat,text:body.text||"",sticker:body.sticker||0,quickSticker:body.quickSticker||0};
      const rows=d.chatRows.concat(row).slice(-60);
      const chatMeta={};
      for(const message of rows) chatMeta[message.id]={canEcho:message.seat===1};
      this.setData({
        chatRows:rows,chatMeta,chatLast:id,chatPreview:{...row,seats:[seat],canEcho:seat===1},
        chatRecentTwo:rows.slice(-2).map(r=>({id:r.id,name:r.seat?d.members[1]?.name||"棋友":"我",text:r.text||stickers[r.sticker-1]})),
        chatUnread:d.chatUnread+(!d.chatOpen&&seat===1?1:0),
      },()=>{ if(d.chatOpen&&(!d.chatAway||!seat)) this.chatLatest(); });
    },
    chatLatest() {
      this.setData({chatAway:false,chatAnchor:this.data.chatLast?"tail-"+this.data.chatLast:""});
    },
    measureFeed() {
      if(!this.createSelectorQuery) return;
      this.createSelectorQuery().select(".chat-feed").boundingClientRect().exec(([rect])=>{
        if(rect) this.feedHeight=rect.height;
      });
    },
    chatScroll(e) {
      const {scrollHeight,scrollTop}=e.detail;
      const away=scrollHeight-scrollTop>(this.feedHeight||160)+50;
      if(away!==this.data.chatAway) this.setData({chatAway:away});
    },
    hideKeyboard() { wx.hideKeyboard?.();this.setData({chatKeyboard:0,chatFocus:false}); },
    toggleChatKeyboard() { if(this.data.chatKeyboard) this.hideKeyboard(); else this.setData({chatFocus:true}); },
    chatKeyboardChange(e) {
      this.setData({chatKeyboard:e.type==="blur"?0:e.detail.height||0,chatFocus:e.type!=="blur"});
    },
    setDraft(text) {
      const chatDraft=Array.from(text).slice(0,80).join("");
      this.setData({chatDraft,chatCanSend:!!chatDraft.trim(),chatLength:Array.from(chatDraft).length});
    },
    editChat(e) { this.setDraft(e.detail.value); },
    clearChatDraft() { this.setDraft(""); },
    insertChatChip(e) { this.setDraft(this.data.chatDraft+keys(e).text); },
    // 语音只演示本机状态和按住反馈，完全不访问麦克风。
    voiceMain() {
      if(this.data.blocked) return;
      if(!this.data.voice.joined) this.voiceManage(); else this.voiceMic();
    },
    voiceManage() {
      this.setData({...closed,voicePanel:true,voice:this.data.voice.joined?this.data.voice:voice(true)});
    },
    voiceDismiss() { this.close(); },
    voiceDrag(e) { this.dragY=getY(e); },
    voiceDrop(e) { if (getY(e)-this.dragY>36) this.close(); },
    voiceVolume(e) { this.setData({"voice.volume":e.detail.value}); },
    voiceMic() {
      const v=this.data.voice;
      this.setData({voice:voice(true,!v.mic,v.all,v.volume)});
    },
    voiceAll() {
      const v=this.data.voice;
      this.setData({voice:voice(true,v.mic,!v.all,v.volume)});
    },
    voiceSeat(e) { if(Number(keys(e).seat)===1) this.voiceAll(); },
    voiceExit() { this.close(); this.setData({voice:voice()}); },
    setHolding(holding) {
      const v=this.data.voice;
      this.setData({holding,voice:voice(true,v.mic,v.all,v.volume,holding)});
      this.triggerEvent("speaking",{talkSpeaking:holding?{0:true}:{}});
    },
    startHold() { this.setHolding(true); },
    endHold() { this.setHolding(false); },
    abortHold() { this.setHolding(false); },
  },
});
