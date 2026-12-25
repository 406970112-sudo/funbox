const { loadAsset, subscribeAssets } = require("../../../utils/online-assets");
const { TableAudio } = require("./audio");
const { actions, drawAction } = require("./effects.draw");

Component({
  properties: {
    back: { type: String, value: "jade", observer() { this.loadSprites(); } },
    reduceMotion: { type: Boolean, observer() { this.loadSprites(); } },
  },
  data: { label: "" },
  lifetimes: {
    attached() {
      this.sound = new TableAudio();
      this.unsubscribe = subscribeAssets(() => this.loadSprites());
    },
    ready() {
      this.createSelectorQuery().select(".sc-animation").fields({ node: true, size: true }).exec(results => {
        const { node, width } = results?.[0] || {};
        if (!this.unsubscribe || !node) return;
        try {
          const dpr = wx.getWindowInfo?.().pixelRatio || 2;
          node.width = Math.min(2048, Math.max(1000, Math.round(width * dpr)));
          node.height = Math.round(node.width / 2);
          this.context = node.getContext("2d");
          this.canvas = node;
          this.loadSprites();
        } catch { this.canvas = null; }
      });
      this.sound.preload();
    },
    detached() {
      this.unsubscribe?.();
      this.unsubscribe = null;
      this.stop();
      this.context = this.canvas = this.images = null;
    },
  },
  pageLifetimes: {
    hide() { this.hidden = true; this.stop(); },
    show() {
      if (!this.hidden) return;
      this.hidden = false;
      this.loadSprites();
      this.sound.preload();
    },
  },
  methods: {
    configure(options) { this.sound.configure(options); },

    // Canvas nodes need their own decoded images. Use exactly the same verified
    // files as fb-asset on the rack, with the same fallback when a layer fails.
    loadSprites() {
      if (!this.canvas || this.hidden || this.data.reduceMotion) return;
      const tint = this.data.back === "gold" ? 2 : this.data.back === "ice" ? 1 : 0;
      const files = { rack: "rack" + tint, rackInk: "rack-ink", cap: "cap" + tint, turn: "turn" + tint, turnInk: "turn-ink" };
      const images = this.images = this.tint === tint ? { ...this.images } : {};
      this.tint = tint;
      for (const [name, id] of Object.entries(files)) {
        loadAsset("sichuan/" + id + ".png").then(path => {
          if (!path || this.images !== images || this.hidden) return;
          const image = this.canvas.createImage();
          image.onload = () => { if (this.images === images) images[name] = image; };
          image.src = path;
        }).catch(() => {});
      }
    },

    clearAction() {
      this.currentAction = null;
      if (this.frame != null) this.canvas?.cancelAnimationFrame?.(this.frame);
      this.frame = null;
      clearTimeout(this.endTimer);
      if (this.context) this.context.clearRect(0, 0, 1000, 500);
      if (this.data.label && this.unsubscribe) this.setData({ label: "" });
    },

    stop() {
      this.clearAction();
      this.sound.stop();
    },

    // seat is the source of the discard, or the drawing seat for a self draw.
    play(kind, n, seat = 0, subtitle = "") {
      if (this.hidden || !this.unsubscribe) return;
      this.sound.play(kind, n, seat);
      const info = actions[kind];
      if (!info?.duration) return;
      this.clearAction();
      const { context, canvas } = this;
      const start = Date.now();
      const action = this.currentAction = {};
      const fallback = () => {
        this.setData({ label: [info.title, info.subtitle].filter(Boolean).join(" · ") });
        this.endTimer = setTimeout(() => this.clearAction(), info.duration);
      };
      if (!context || !canvas?.requestAnimationFrame || this.data.reduceMotion) return fallback();
      const origin = [0, 1, 2, 3].includes(seat) ? seat : 0;
      const render = () => {
        if (action !== this.currentAction) return;
        const t = (Date.now() - start) / info.duration;
        if (this.hidden || !this.unsubscribe || t >= 1) return this.clearAction();
        try {
          context.setTransform(canvas.width / 1000, 0, 0, canvas.height / 500, 0, 0);
          context.clearRect(0, 0, 1000, 500);
          drawAction(context, kind, t, n, origin, this.images, subtitle);
          this.frame = canvas.requestAnimationFrame(render);
        } catch {
          // An unsupported drawing primitive should never stall the round.
          this.context = null;
          canvas.width = canvas.width;
          fallback();
        }
      };
      render();
    },
  },
});
