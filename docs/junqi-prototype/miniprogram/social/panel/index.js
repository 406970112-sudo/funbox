// 与象棋共用道具图集、画布场景和面板布局。收发、回敬及设置均在样稿本地完成。
const { ids, item, combinations, caption, soundFor, PropAudio } = require("../props");
const { impacts } = require("./film/scene");
const { interceptTime } = require("./film/combos");
const { panelSize, railOffset } = require("./layout");
const key = "junqi.sample.quick";
const presets = [
  {name:"军棋专属", ids:["salute","guard","bomb","fan","seal","gongfu"]},
  {name:"友好互动", ids:["clap","rose","boba","hug","koi","cheers"]},
  {name:"趣味互怼", ids:["slipper","pan","storm","egg","tomato","glove"]},
];
const catalog = ids.map(item).filter(p=>!p.sticker).sort((a,b) =>
  Number(b.tag==="棋局")-Number(a.tag==="棋局") || Number(b.art>=60)-Number(a.art>=60));
const byId = new Map(catalog.map(p=>[p.id,p]));
const pairs = combinations(catalog,true,"junqi");
const tabs = ["全部","棋局","搞怪","友好","牌桌","麻将","新品"];
const list = tab => tab==="全部" ? catalog : catalog.filter(p=>tab==="新品" ? p.art>=60 : p.tag===tab);
const id = e => e.currentTarget.dataset.id;
const pick = order => Array.from(new Set(order)).map(k=>byId.get(k)).filter(Boolean).slice(0,6);
const quick = () => {
  let saved=[];
  try { const order=wx.getStorageSync(key); if(Array.isArray(order)) saved=pick(order); } catch (_) {}
  return saved.length?saved:pick(presets[0].ids);
};
const cleared = {previewFx:null,counterPair:null,reviewing:false,anchor:""};
Component({
  properties: {
    players:Array, mine:Boolean, left:{type:null,value:null}, progress:Number, step:Number, motion:String,
    blocked:Boolean, sound:Boolean, receive:Boolean, fast:Boolean,
  },
  data: {
    mode:"", ...cleared, effects:[], quick:[], tab:"全部", tabs:[...tabs,"组合技"], editTabs:tabs, pairs,
    chosen:null, library:[], slots:[], scrollTop:0, reviewIndex:0, presets, picked:-1, pending:null,
  },
  observers: {
    blocked(blocked) { if(blocked && this.audio) this.close(true); },
    sound(value) { if (!value) this.audio?.stop(); },
    receive(value) { if(value===false && this.audio) this.close(true); },
    mine() { if(this.data?.mode) this.resize(); },
  },
  lifetimes: {
    attached() {
      this.audio=new PropAudio();
      this.setData({quick:quick()});
    },
    detached() { this.cancelTimers();this.audio.destroy(); },
  },
  pageLifetimes:{
    hide() { this.close(true); },
    resize() { if(this.data.mode) this.resize(); },
  },
  methods:{
    noop() {},
    emit(detail) { this.triggerEvent("social",detail); },
    relay(e) { this.emit(e.detail); },
    speed(e) { this.emit({fast:e.detail.value}); },
    cancelTimers() {
      clearTimeout(this.previewTimer);clearTimeout(this.hitTimer);clearTimeout(this.finishTimer);
    },
    resize() {
      const d=this.data;
      this.setData(panelSize(d));
    },
    open(points,edit=false) {
      if(this.data.blocked) return;
      this.close(true);
      this.points=points;
      this.emit({propTarget:1,propTray:true});
      if(edit) this.edit();
      else this.display("quick");
    },
    close(reset) {
      this.stopPreview();
      this.setData({mode:"",chosen:null});
      this.emit({propTarget:null,propTray:false});
      if(reset===true) {
        this.cancelTimers();
        this.selectComponent("#chat")?.close();
        this.audio.stop();
        this.setData({effects:[],caption:""});
        this.emit({propHits:{},talkSpeaking:{}});
      }
    },
    display(mode,tab=this.data.tab,chosen=null) {
      this.stopPreview();
      const saved = p => this.data.quick.some(q=>q.id===p.id);
      const library = mode==="all" ? list(tab).map(p=>({...p,saved:saved(p)})) : [];
      const patch = {mode,tab,library,scrollTop:0,chosen:chosen?{...chosen,saved:saved(chosen)}:null};
      const layout=panelSize({...this.data,...patch});
      this.setData({...patch,...layout,anchor:chosen?"prop-"+chosen.id:""});
    },
    shrink() { if(this.data.mode==="all") this.display("quick"); else this.close(); },
    dragGrip(e) { this.y=e.touches[0].clientY; },
    dropGrip(e) { if(e.changedTouches[0].clientY>this.y+28) this.shrink(); },
    expand() { this.display("all"); },
    category(e) { this.display("all",id(e)); },
    scroll(e) {
      const rail=this.data.rail;
      if(rail) this.setData({railTop:railOffset(rail,e.detail.scrollTop)});
    },
    choose(e) {
      const p=byId.get(id(e));
      if(!p||this.data.mode==="edit") return;
      if(this.data.fast) return this.launch(p);
      if(this.data.mode==="quick") return this.display("all","全部",p);
      this.stopPreview();
      this.setData({chosen:this.data.chosen?.id===p.id?null:this.data.library.find(q=>q.id===p.id)});
    },
    edit() {
      this.backTo=this.data.mode;
      this.stopPreview();
      this.steps=[];
      this.setData({mode:"edit",editTab:"全部"});
      this.updateSlots(this.data.quick.slice(),false);
    },
    updateSlots(slots,push=true,picked=-1) {
      if(push) this.steps.push(this.data.slots);
      const shelf=list(this.data.editTab).filter(p=>!slots.some(q=>p.id===q.id));
      const presetIndex=presets.findIndex(p=>p.ids.join()===slots.map(q=>q.id).join());
      this.setData({slots,shelf,canUndo:this.steps.length>0,picked,pending:null,presetIndex,blanks:[1,2,3,4,5,6].slice(slots.length)});
    },
    editCategory(e) { this.setData({editTab:id(e)}); this.updateSlots(this.data.slots,false,this.data.picked); },
    preset(e) { this.updateSlots(pick(presets[id(e)].ids)); },
    undo() { if(this.steps.length) this.updateSlots(this.steps.pop(),false); },
    move(e) {
      const {slots,picked}=this.data, target=picked+Number(id(e));
      if(target<0||target>=slots.length) return;
      const order=slots.slice();
      order.splice(target,0,...order.splice(picked,1));
      this.updateSlots(order,true,target);
    },
    clearSelection() { this.setData({picked:-1,pending:null}); },
    slot(e) {
      const i=Number(id(e)), {slots,pending,picked}=this.data;
      if(pending) return this.updateSlots(slots.map((p,n)=>n===i?pending:p));
      this.setData({picked:i===picked?-1:i});
    },
    remove(e) { this.updateSlots(this.data.slots.filter((_,i)=>i!==Number(id(e)))); },
    add(e) {
      const p=byId.get(id(e)), {slots,pending,picked}=this.data;
      if(!p||slots.some(q=>q.id===p.id)) return;
      if(picked>=0) return this.updateSlots(slots.map((q,i)=>i===picked?p:q));
      if(slots.length<6) return this.updateSlots(slots.concat(p));
      this.setData({pending:pending?.id===p.id?null:p});
    },
    pin(e) {
      const p=byId.get(id(e))||this.data.chosen;
      if(!p||this.data.quick.some(q=>q.id===p.id)) return;
      this.edit();
      this.add({currentTarget:{dataset:{id:p.id}}});
    },
    cancel() { if(this.backTo) this.display(this.backTo); else this.close(); },
    save() {
      const slots=this.data.slots;
      if(!slots.length) return wx.showToast({title:"请至少保留一个常用道具",icon:"none"});
      try { wx.setStorageSync(key,slots.map(p=>p.id)); } catch (_) { wx.showToast({title:"仅本次有效",icon:"none"}); }
      this.setData({quick:slots});
      this.cancel();
    },
    send() { this.launch(this.data.chosen); },
    sendPair(e) {
      const pair=pairs.find(p=>p.id===Number(id(e)));
      if(pair) this.launch(pair.first,pair);
    },
    scene(p,pair) {
      const people=this.data.players.map((person,i)=>({name:i?person.name:"我",presetKey:person.presetKey||""}));
      return {p,pair:pair?.id??null,title:pair?.name||p.name,full:!/light|reduced|off/.test(this.data.motion),started:Date.now(),people};
    },
    launch(p,pair) {
      if(!p||this.data.blocked) return;
      const scene=this.scene(p,pair);
      this.close(true);
      this.emit({history:"我"+caption(p.id,this.data.players[1].name)+(pair?" · "+pair.name:"")});
      if(this.data.receive===false) return wx.showToast({title:"已发送演示 · 特效已关闭",icon:"none"});
      if(!this.points?.[0]||!this.points?.[1]) return wx.showToast({title:p.line,icon:"none"});
      const duration=scene.full?(pair?2670:2310):950;
      this.setData({effects:[{...scene,key:scene.started,from:this.points[0],to:this.points[1]}]});
      this.hitTimer=setTimeout(()=>{
        if(scene.full) {
          this.emit({propHits:{1:p.id}});
          this.audio.play(soundFor(p),()=>this.data.sound ? 0.55 : 0);
        }
        if(pair?pair.id>=8:p.art>=60) this.setData({caption:pair?.line||p.line});
      },scene.full?(pair?960:impacts[p.id]||655):0);
      this.finishTimer=setTimeout(()=>{
        this.emit({propHits:{}});
        this.setData({effects:[],caption:""});
      },duration);
    },
    preview() { this.sample(this.data.chosen); },
    previewPair(e) {
      const pair=pairs.find(p=>p.id===Number(id(e)));
      if(pair) this.sample(pair.first,pair);
    },
    rehearse(e) {
      const pair=pairs.find(p=>p.id===Number(id(e)));
      if(pair) this.sample(pair.first,pair,{hold:true});
    },
    counter() {
      const pair=this.data.counterPair;
      if(pair) this.sample(pair.first,pair,{offset:interceptTime});
    },
    sample(p,pair,{hold=false,offset=0,index=-1}={}) {
      if(!p||this.data.mode!=="all") return;
      clearTimeout(this.previewTimer);
      const scene=this.scene(p,pair),reviewing=index>=0;
      const {windowHeight}=wx.getWindowInfo();
      const sampleHeight=Math.max(72,windowHeight-this.data.sheetHeight-(this.data.mine?56:0));
      this.setData({previewFx:{...scene,trial:true,hold,offset},sampleHeight,counterPair:hold?pair:null,reviewing,reviewIndex:index});
      if(!hold) this.previewTimer=setTimeout(()=>reviewing?this.next():this.stopPreview(),(pair?2670:2310)-offset);
    },
    stopPreview() {
      clearTimeout(this.previewTimer);
      this.setData(cleared);
    },
    review() {
      this.reel=this.data.tab==="组合技"?pairs:this.data.library;
      this.setData({reviewTotal:this.reel.length,chosen:null});
      this.showReview(0);
    },
    showReview(index) {
      const p=this.reel[index];
      if(!p) return this.stopPreview();
      this.sample(p.first||p,p.first?p:null,{index});
    },
    prev() { this.showReview(this.data.reviewIndex-1); },
    next() { this.showReview(this.data.reviewIndex+1); },
  },
});
