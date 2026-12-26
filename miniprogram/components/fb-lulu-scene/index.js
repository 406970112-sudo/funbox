const { assetUrl, loadAsset, subscribeAssets } = require("../../utils/online-assets");
const { createActors } = require("./actors");
const { newActor, perform } = require("./motion");
const { render } = require("./stage");

const SHEET = "lulu/expressions.png";
const PANELS = { home: 0, discover: 1, profile: 2, picker: 0 };

Component({
  properties: {
    theme: { type: Object, value: null },
    panel: { type: String, value: "home" },
    motion: { type: String, value: "full" },
    active: { type: Boolean, value: true },
  },
  data: { painted: false },
  observers: {
    "theme, panel, motion, active"() { this.sync(); },
  },
  lifetimes: {
    ready() {
      this.unsubscribe = subscribeAssets(() => this.sync());
      this.sync();
    },
    detached() {
      this.unsubscribe?.();
      this.unsubscribe = null;
      this.stop();
    },
  },
  pageLifetimes: {
    hide() { this.hidden = true; this.stop(); },
    show() { this.hidden = false; this.sync(); },
    resize() { this.stop(); this.sync(); },
  },
  methods: {
    stop() {
      const run = this.run;
      this.run = null;
      if (run?.frame != null) run.canvas.cancelAnimationFrame?.(run.frame);
      if (this.unsubscribe && this.data.painted) this.setData({ painted: false });
    },
    sync() {
      const { active, theme, panel, motion } = this.data;
      if (!this.unsubscribe || !active || !theme || this.hidden || motion === "off") return this.stop();
      const url = assetUrl(SHEET);
      const key = [theme.scene, panel, motion, url].join("/");
      if (this.run?.key === key) return;
      this.stop();
      if (!url) return;
      // Each asynchronous step belongs to this particular mount & theme.
      // Switching tabs or themes also invalidates pending downloads and decodes.
      const run = {
        key, skin: theme.scene, solo: theme.solo, panel: PANELS[panel], light: motion === "light",
        lulu: newActor(), lumei: newActor(),
      };
      this.run = run;
      wx.nextTick(() => {
        if (run !== this.run) return;
        this.createSelectorQuery().select("#actors").fields({ node: true, size: true })
          .exec(([box]) => this.prepare(run, box));
      });
    },
    async prepare(run, box) {
      if (run !== this.run) return;
      if (!box?.node || !box.width || !box.height) return this.stop();
      try {
        const path = await loadAsset(SHEET);
        if (run !== this.run) return;
        if (!path) return this.stop();
        const canvas = run.canvas = box.node;
        const dpr = Math.min(3, wx.getWindowInfo?.().pixelRatio || 2);
        canvas.width = Math.round(box.width * dpr);
        canvas.height = Math.round(box.height * dpr);
        run.ctx = canvas.getContext("2d");
        const image = canvas.createImage();
        image.onerror = () => { if (run === this.run) this.stop(); };
        image.onload = () => {
          if (run !== this.run) return;
          if (image.width !== 1774 || image.height !== 887) return this.stop();
          run.actors = createActors(image, run.ctx);
          run.start = Date.now();
          run.last = -Infinity;
          this.tick(run);
        };
        image.src = path;
      } catch {
        if (run === this.run) this.stop();
      }
    },
    tick(run) {
      if (run !== this.run) return;
      try {
        const elapsed = Date.now() - run.start;
        if (elapsed - run.last >= (run.light ? 64 : 32)) {
          render(run.canvas, run.ctx, run, elapsed);
          run.last = elapsed;
          if (!this.data.painted) this.setData({ painted: true });
        }
        run.frame = run.canvas.requestAnimationFrame(() => this.tick(run));
      } catch {
        this.stop();
      }
    },
    perform(event) {
      const run = this.run;
      const actor = event.currentTarget.dataset.actor;
      if (!run?.actors || (actor !== "lulu" && actor !== "lumei")) return;
      perform(run[actor], actor, Date.now() - run.start);
    },
  },
});
