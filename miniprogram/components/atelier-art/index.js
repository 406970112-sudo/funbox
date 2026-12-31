const { loadAsset, subscribeAssets, assetUrl } = require("../../utils/online-assets");
const { getInteractionPreferences } = require("../../utils/ui-motion");
const { painter, back } = require("./render");

// Share verified downloads across instances, but decode on their own canvas.
// A WX canvas image cannot be passed from one canvas node to another on all clients.
async function decode(cv, name) {
  const key = "atelier/" + name + ".png";
  const path = await loadAsset(key);
  if (!path) throw Error("Missing artwork " + name);
  return new Promise((resolve, reject) => {
    const image = cv.createImage();
    image.onload = () => resolve(image);
    image.onerror = () => reject(Error("Unable to decode " + name));
    image.src = path;
  });
}

Component({
  properties: {
    kind: String, code: { type: null }, mode: { type: String, value: "live" }, baseCard: String,
    motion: { type: Boolean, value: true }, phase: String, step: Number, members: Array,
  },
  data: { card: null },
  observers: {
    "kind,code,mode,motion,phase,step,members"() {
      if (this.mounted) this.schedule();
    },
  },
  lifetimes: {
    ready() {
      this.mounted = true;
      this.visible = true;
      if (this.data.kind !== "back" && this.createIntersectionObserver) {
        this.visibility = this.createIntersectionObserver();
        this.visibility.relativeToViewport({ top: 20, bottom: 20 }).observe(".art", entry => {
          const visible = entry.intersectionRatio > 0;
          if (this.visible === visible) return;
          this.visible = visible;
          if (visible) this.resume();
          else this.pause();
        });
      }
      if (this.data.kind !== "back") this.unsubscribe = subscribeAssets(() => {
        if (!this.job || this.job.urls.some(([k,url]) => assetUrl(k) !== url)) this.schedule();
      });
      this.schedule();
    },
    detached() {
      this.mounted = false;
      this.visibility?.disconnect();
      this.unsubscribe?.();
      this.cancel();
      this.decoded = null;
    },
  },
  pageLifetimes: {
    hide() { this.hidden = true; this.pause(); },
    show() { this.hidden = false; this.resume(); },
    resize() { if (this.mounted) this.schedule(); },
  },
  methods: {
    pause() {
      const job = this.job;
      if (job?.raf != null) {
        job.cv.cancelAnimationFrame(job.raf);
        job.raf = null;
        job.pausedAt = Date.now();
      }
    },
    resume() {
      if (!this.mounted || !this.visible || this.hidden) return;
      if (this.job) this.run();
      else if (!this.pending) this.schedule();
    },
    cancel() {
      this.pause();
      clearTimeout(this.retry);
      this.pending = null;
      this.job = null;
    },
    schedule() {
      this.cancel();
      if (this.data.kind === "back") {
        this.decoded = null;
        this.setData({ card: back(this.data.code) });
        return;
      }
      if (!this.visible || this.hidden || !this.data.kind || this.data.code == null) return;
      const task = this.pending = {};
      wx.nextTick(() => this.measure(task, 0));
    },
    measure(task, n) {
      if (task !== this.pending) return;
      this.createSelectorQuery().select("#scene").fields({ node:true, size:true }).exec(results => {
        if (task !== this.pending) return;
        const rect = results?.[0];
        if (rect?.node && rect.width && rect.height) {
          this.mountArt(task,rect).catch(() => {
            if (task !== this.pending) return;
            this.pending = null;
            this.triggerEvent("error", { code: this.data.code });
          });
        } else if (n<4) this.retry = setTimeout(() => this.measure(task,n+1), 60*(n+1));
        else {
          this.pending = null;
          this.triggerEvent("error", { code: this.data.code });
        }
      });
    },
    async mountArt(task, { node:cv, width, height }) {
      const { kind, mode, phase, step, members } = this.data;
      const id=String(this.data.code);
      const prefs=getInteractionPreferences();
      const motion=this.data.motion && mode !== "thumb" && prefs.motion === "full";
      const ratio=Math.min(width<180?3:2,wx.getWindowInfo?.().pixelRatio || 2,1440/height);
      const render=painter(kind,id);
      const files=render.files(kind,id,motion);
      const urls=files.map(name => {
        const key="atelier/"+name+".png";
        return [key, assetUrl(key)];
      });
      // Keep the last frame while remeasuring or changing the action. Resetting
      // the backing store before decoding causes a flash on every deal.
      const last=this.decoded;
      if (last && (last.cv!==cv || last.kind!==kind || last.id!==id)) {
        this.decoded=null;
        if (last.cv===cv) cv.getContext("2d").clearRect(0,0,cv.width,cv.height);
      }
      const images=await Promise.all(files.map((name,i)=>{
        const old=this.decoded?.urls[i];
        return old && old[0]===urls[i][0] && old[1]===urls[i][1] ? this.decoded.images[i] : decode(cv,name);
      }));
      if (task!==this.pending) return;
      this.decoded={cv,kind,id,urls,images};
      const w=Math.max(1,Math.round(width*ratio)), h=Math.max(1,Math.round(height*ratio));
      if (cv.width!==w) cv.width=w;
      if (cv.height!==h) cv.height=h;
      const c=cv.getContext("2d");
      const film=render.create({ cv,c,id,kind,mode,images,motion,phase,step:step||0,members:members||[] });
      this.job={cv,c,film,urls,kind,id,interval:width<150?64:39,raf:null};
      this.pending=null;
      this.run();
    },
    run() {
      const job=this.job;
      if (!job || this.hidden || !this.visible || job.raf!=null || job.ended) return;
      const {cv,c,film,id}=job;
      if (job.pausedAt!=null) {
        job.started+=Date.now()-job.pausedAt;
        job.pausedAt=null;
      }
      const draw=()=>{
        if (this.job!==job || this.hidden || !this.visible) return;
        const now=Date.now();
        job.raf=null;
        if (job.started==null) job.started=now;
        const t=(now-job.started)/1000;
        const ended=film.duration && t>=film.duration;
        if (job.last==null || now-job.last>=job.interval || ended) {
          c.save();
          try {
            c.setTransform(1,0,0,1,0,0);
            c.clearRect(0,0,cv.width,cv.height);
            c.imageSmoothingEnabled=true;
            c.imageSmoothingQuality="high";
            film.draw(c,film.duration ? Math.min(t,film.duration) : t);
          } catch (_) {
            this.job=null;
            this.triggerEvent("error",{code:id});
            return;
          } finally { c.restore(); }
          if (job.last==null) this.triggerEvent("ready",{code:id});
          job.last=now;
        }
        if (this.job!==job || this.hidden || !this.visible) return;
        job.ended=!film.moving || !!ended;
        if (film.moving && ended) this.triggerEvent("ended",{code:id});
        else if (!job.ended) job.raf=cv.requestAnimationFrame(draw);
      };
      draw();
    },
  },
});
