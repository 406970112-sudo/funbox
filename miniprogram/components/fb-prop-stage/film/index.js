const { loadAsset, subscribeAssets } = require("../../../utils/online-assets");
const { recipes } = require("../../../utils/table-props");
const { pt, clamp, brush } = require("./paint");
const { drawScene, stills, pairStills, sceneTime } = require("./scene");
const { interceptTime } = require("./combos");

function layout(scene, width, height, turnTop) {
  const {trial, from, to, people, own} = scene;
  const scale = trial ? Math.min(height / 179, width / 343, 1.13) : 1;
  const w = width / scale, h = height / scale;
  // 番茄从命中中心向下滴落最多 73px，加水滴半径 6px。鸡蛋也会向下滑落。
  const dripping = scene.p.id==="tomato" || scene.p.id==="egg";
  const space = turnTop && dripping ? 80 : 34;
  const point = (pos, n) => trial ? pt(w * (n ? .735 : .265), h * .55)
    : pt(clamp(pos.x, 22, w-22), clamp(pos.y, 35, h-space));
  const b = point(to,1);
  let bend = 0;
  // 让流下的汁液落在手牌左边与语音键之间。提前确定横坐标，换回合时只随手牌上移。
  if (!trial && dripping && to.hand && scene.pair == null) {
    b.x = clamp(to.x - to.w/2 - 14, Math.min(78,w*.24), w*.25);
    // 同在左侧时沿牌桌内侧抛出，避开头像下方的行动提示。
    if (from.x < w*.3) bend = Math.min(68,w*.18);
  }
  return {trial, scale, w, h, people, own, src:0, dest:1, a:point(from,0), b, bend,
    radius:trial ? 30 : clamp(to.w / 2 || 29, 20, 34)};
}

// 只向视图层传递场景的开始、结束和接招状态。逐帧更新留在同一块画布。
Component({
  properties: {
    scenes: {type:Array, value:[], observer:"redraw"},
    preview: {type:Object, value:null, observer:"redraw"},
    turnTop: {type:Number, value:0, observer:"redraw"},
    viewWidth: {type:Number, value:0},
    viewHeight: {type:Number, value:0},
  },
  observers:{
    "viewWidth, viewHeight"() {
      if (this.node && this.ctx) this.resize();
    },
  },
  lifetimes:{
    ready() {
      this.unsubscribe = subscribeAssets(()=>{
        // 资源清单刷新时，先前在途的解码回调不应写入新缓存。
        this.images = new Map();
        this.redraw();
      });
      this.init();
    },
    detached() {
      this.disposed = true;
      this.unsubscribe?.();
      this.cancelFrame();
      this.images?.clear();
      this.node = this.ctx = null;
    },
  },
  methods:{
    init() {
      this.createSelectorQuery().select("#surface").fields({node:true,size:true}).exec(([box])=>{
        if (this.disposed) return;
        if (!box?.node) return this.fallback();
        this.node = box.node;
        this.measured = {width:box.width,height:box.height};
        this.images = new Map();
        this.resize();
      });
    },
    resize() {
      // 麻将横屏使用旋转前的逻辑坐标，不能直接采用旋转后互换的包围盒宽高。
      const width = this.data.viewWidth || this.measured.width;
      const height = this.data.viewHeight || this.measured.height;
      if (!(width > 0 && height > 0)) return this.fallback();
      if (this.width === width && this.height === height) return;
      try {
        this.width = width;
        this.height = height;
        const dpr = clamp(wx.getWindowInfo?.().pixelRatio || 2, 1, 2);
        this.node.width = Math.round(width * dpr);
        this.node.height = Math.round(height * dpr);
        this.ctx = this.node.getContext("2d");
        this.ctx.scale(dpr,dpr);
        this.ctx.lineCap = this.ctx.lineJoin = "round";
        this.redraw();
      } catch (_) { this.fallback(); }
    },
    cancelFrame() {
      if (this.frame != null && this.node) this.node.cancelAnimationFrame(this.frame);
      this.frame = null;
    },
    fallback() {
      this.cancelFrame();
      this.ctx = null;
      this.setData({failed:true});
    },
    picture(key) {
      const {node,images} = this;
      if (images.has(key)) return images.get(key);
      images.set(key,null);
      // Canvas 需要已校验的本地缓存路径，不直接请求远程图片。
      loadAsset(key).then(path=>{
        if (!path || !node || this.node !== node || this.images !== images) return;
        const img = node.createImage();
        img.onload = ()=>{
          if (this.node !== node || this.images !== images) return;
          images.set(key,img);
          this.redraw();
        };
        // 解码失败保留占位，避免逐帧重新下载。联网刷新或再次打开后重试。
        img.onerror = ()=>{};
        img.src = path;
      }).catch(()=>{});
      return null;
    },
    redraw() {
      if (!this.ctx || this.disposed || this.frame != null) return;
      this.frame = this.node.requestAnimationFrame(()=>{
        this.frame = null;
        if (this.disposed) return;
        try { this.paint(); } catch (_) { this.fallback(); }
      });
    },
    paint() {
      const g = this.ctx, now = Date.now();
      g.clearRect(0,0,this.width,this.height);
      const scenes = this.data.preview?.p ? [this.data.preview] : this.data.scenes;
      let running = false;
      for (const scene of scenes) {
        let pair = scene.pair != null ? recipes[scene.pair] : null;
        // “叩指谢茶”共用配方编号，棋局使用功夫茶，牌局沿用递茶贴纸。
        if (pair?.to==="tap" && (scene.p.id==="gongfu" || (scene.p.id==="tap" && !scene.cards))) {
          pair = {...pair,from:"gongfu"};
        }
        const elapsed = sceneTime(scene, Math.max(0,now-scene.started));
        const limit = scene.hold ? interceptTime : pair ? 2670 : 2310;
        const still = pair ? pairStills[pair.id] : stills[scene.p.id] || 1270;
        const time = scene.full ? Math.min(elapsed,limit) : scene.hold ? interceptTime : still;
        const turnTop = !scene.trial && this.data.turnTop;
        const height = Math.min(this.height,scene.height || this.height,turnTop || this.height);
        const view = layout(scene,this.width,height,turnTop);
        if (scene.full && elapsed < limit) running = true;
        g.save();
        // 原生画布可能盖过 WXSS 层级，在逻辑坐标内裁掉越过提醒栏的飞溅。
        if (turnTop) {
          g.beginPath();
          g.rect(0,0,this.width,turnTop);
          g.clip();
        }
        g.scale(view.scale,view.scale);
        if (!scene.trial && !scene.hold && scene.full) g.globalAlpha = clamp((limit-time)/220);
        drawScene(g,view,pair || scene.p.id,time,!scene.full,key=>this.picture(key));
        const {textAt} = brush(g,time);
        const {b,w,h} = view;
        if (scene.combo>1) textAt("×"+scene.combo,pt(clamp(b.x+32,26,w-28),b.y-25),22,"#ffdf74");
        // 新台词由互动面板统一展示，画布只保留等待提示和旧棋局的播报。
        const stageCaption = pair ? pair.id >= 8 : scene.p.art >= 60;
        if (!scene.trial && !scene.cards && (scene.hold || !stageCaption) && scene === scenes[scenes.length-1]) {
          const label = scene.hold ? "等待回敬" : pair ? pair.name : scene.p.line;
          if (label && (scene.hold || time>720)) {
            // 组合会穿越桌心，提示放在路径以外。
            const y = pair ? 26 : Math.min(h*.66, h-195);
            textAt(label,pt(w/2,Math.max(26,y)),15,"#fff7d4","#163977",4);
          }
        }
        g.restore();
      }
      if (running) this.redraw();
    },
  },
});
