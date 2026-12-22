const { loadAsset, subscribeAssets } = require("../../../utils/online-assets");
const { recipes } = require("../../../utils/table-props");
const { pt, clamp, brush } = require("./paint");
const { drawScene, stills, sceneTime } = require("./scene");
const { interceptTime } = require("./combos");

function layout(scene, width, height) {
  const {trial, from, to, people, own} = scene;
  const scale = trial ? Math.min(height / 179, width / 343, 1.13) : 1;
  const w = width / scale, h = height / scale;
  const point = (pos, n) => trial ? pt(w * (n ? .735 : .265), h * .55)
    : pt(clamp(pos.x, 22, w-22), clamp(pos.y, 35, h-34));
  return {trial, scale, w, h, people, own, src:0, dest:1, a:point(from,0), b:point(to,1),
    radius:trial ? 30 : clamp(to.w / 2 || 29, 20, 34)};
}

// 只向视图层传递场景的开始、结束和接招状态。逐帧更新留在同一块画布。
Component({
  properties: {
    scenes: {type:Array, value:[], observer:"redraw"},
    preview: {type:Object, value:null, observer:"redraw"},
  },
  lifetimes:{
    ready() {
      this.unsubscribe = subscribeAssets(()=>{
        this.images?.clear();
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
        if (!box?.node || !box.width || !box.height) return this.fallback();
        try {
          this.node = box.node;
          this.width = box.width;
          this.height = box.height;
          const dpr = clamp(wx.getWindowInfo?.().pixelRatio || 2, 1, 2);
          this.node.width = Math.round(this.width * dpr);
          this.node.height = Math.round(this.height * dpr);
          this.ctx = this.node.getContext("2d");
          this.ctx.scale(dpr,dpr);
          this.ctx.lineCap = this.ctx.lineJoin = "round";
          this.images = new Map();
          this.redraw();
        } catch (_) { this.fallback(); }
      });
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
      if (this.images.has(key)) return this.images.get(key);
      const node = this.node;
      this.images.set(key,null);
      // Canvas 需要已校验的本地缓存路径，不直接请求远程图片。
      loadAsset(key).then(path=>{
        if (!path || !node || this.node !== node) return;
        const img = node.createImage();
        img.onload = ()=>{
          if (this.node !== node) return;
          this.images.set(key,img);
          this.redraw();
        };
        img.onerror = ()=>this.images.delete(key);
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
        const pair = scene.pair != null ? recipes[scene.pair] : null;
        const elapsed = sceneTime(scene, Math.max(0,now-scene.started));
        const limit = scene.hold ? interceptTime : pair ? 2670 : 2310;
        const still = pair ? [1750,1840,1620,1010,1530,1810,1220,1480][pair.id] : stills[scene.p.id] || 1270;
        const time = scene.full ? Math.min(elapsed,limit) : scene.hold ? interceptTime : still;
        const view = layout(scene,this.width,this.height);
        if (scene.full && elapsed < limit) running = true;
        g.save();
        g.scale(view.scale,view.scale);
        if (!scene.trial && !scene.hold && scene.full) g.globalAlpha = clamp((limit-time)/220);
        drawScene(g,view,pair || scene.p.id,time,!scene.full,key=>this.picture(key));
        const {textAt} = brush(g,time);
        const {b,w,h} = view;
        if (scene.combo>1) textAt("×"+scene.combo,pt(clamp(b.x+32,26,w-28),b.y-25),22,"#ffdf74");
        if (!scene.trial && !scene.cards && scene === scenes[scenes.length-1]) {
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
