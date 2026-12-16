const { getFestival } = require("../../utils/festivals");
const { createPainter } = require("./painter");

const EMPTY = () => ({ boxes: [], bounds: [], scroll: 0 });
const LEVELS = { full: 0, light: 1, off: 2 };

Component({
  properties: {
    theme: String,
    kind: { type: String, value: "weather" },
    tab: { type: Number, value: -1 },
    motion: { type: String, value: "full" },
  },
  data: { painted: false },
  observers: {
    "theme, tab, motion"() {
      if (this._ready) this.restart();
    },
  },
  lifetimes: {
    ready() {
      this._ready = true;
      this.restart();
    },
    detached() {
      this._ready = false;
      this.stop();
    },
  },
  pageLifetimes: {
    show() {
      if (!this._hidden) return;
      this._hidden = false;
      if (this._ready) this.restart();
    },
    hide() {
      this._hidden = true;
      this.stop();
    },
    resize() {
      if (this._ready) this.restart();
    },
  },
  methods: {
    stop() {
      this._version = (this._version || 0) + 1;
      clearTimeout(this._timer);
      clearTimeout(this._measureTimer);
      this._startTap = null;
    },
    play() {
      if (this.data.motion !== "off") this._startTap = Date.now();
    },
    scrollTo(offset) {
      if (this._layout) this._layout.scroll = offset * this._scale;
    },
    setLayout(root, masks, cards) {
      if (!root || !this._scale) return;
      const scale = this._scale;
      const rect = item => [
        item.left * scale, (item.top - root.top) * scale, item.width * scale, item.height * scale,
      ];
      this._layout = {
        scroll: -root.top * scale,
        boxes: masks.map(rect),
        bounds: cards.map(rect).filter(box => box[2] > 75 && box[3] > 24),
      };
    },
    restart() {
      this.stop();
      const { kind, theme, tab, motion } = this.data;
      const festival = getFestival(theme);
      const level = LEVELS[motion] || 0;
      if (!festival || this._hidden || (kind === "weather" && level === 2)) return;
      const version = this._version;
      const alive = () => version === this._version;
      this._layout = EMPTY();
      if (kind === "scene") this.setData({ painted: false, action: festival.action });
      this.createSelectorQuery().select(".paint").fields({ node: true, size: true }).exec(result => {
        const box = result && result[0];
        if (!alive() || !box || !box.node || !box.width || !box.height) return;
        const canvas = box.node;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        const isScene = kind === "scene";
        const isWeather = kind === "weather";
        // Cap the full-screen buffer on high-DPI devices. Small artwork stays sharp.
        const density = isWeather ? (level ? 1 : 1.5) : 2;
        canvas.width = Math.round(box.width * density);
        canvas.height = Math.round(box.height * density);
        const w = isScene ? [154, 143, 96][tab] : 390;
        this._scale = w / box.width;
        const h = this._scale * box.height;
        ctx.scale(canvas.width / w, canvas.height / h);
        const images = {};
        const paint = createPainter(ctx, festival, images);
        const start = Date.now();
        const frame = () => {
          if (!alive()) return;
          const now = Date.now();
          const progress = this._startTap ? (now - this._startTap) / 2800 : 0;
          paint(kind, tab, w, h, (now - start) / 1000, level, progress > 0 && progress < 1 ? progress : 0, this._layout);
          if (level !== 2) this._timer = setTimeout(frame, level ? 100 : 42);
        };
        if (isWeather && tab >= 0) {
          // Feature entries, search and the signed-in profile can change height
          // after the first paint. Scrolling itself only updates a numeric offset.
          const measure = () => {
            if (!alive()) return;
            this.triggerEvent("measure");
            this._measureTimer = setTimeout(measure, 1800);
          };
          this.triggerEvent("measure");
          this._measureTimer = setTimeout(measure, 350);
        }
        const load = (index, src) => {
          const img = canvas.createImage();
          img.onload = () => {
            if (!alive()) return;
            images[index] = img;
            if (index === festival.index) this.setData({ painted: true });
            if (level === 2) frame();
          };
          img.src = src;
        };
        if (isScene) load(festival.index, festival.src);
        if (festival.index === 0 && !isWeather) load(17, "/assets/festivals/present.png");
        frame();
      });
    },
  },
});
