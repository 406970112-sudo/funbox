const { drawEffects, palettes } = require("./draw");

// Some WeChat renderers composite a native canvas over opaque views. Reserve
// text and entry artwork in the same scrolling coordinate system as the layer.
const panelZones = {
  home: ".account-pill,.resume-card,.resume-error,.mahjong-card,.bento-top,.scene-tag,.bento-art,.discover-head-actions,.home-name,.home-lines,.home-caption,.home-action,.home-art,.holiday-mini-cal,.holiday-banner-right,.home-share",
  discover: ".search-line,.category-seg,.hint-pop,.recent-section,.group-title,.group-note,.discover-title,.discover-copy,.discover-desc,.discover-entry-art,.holiday-entry,.discover-empty,.discover-footer",
  profile: ".account-card,.quick-item,.view-all,.service-row-title,.service-value,.chevron,.profile-footer",
};
const clearOf = {
  sky: ".showcase,.series-scroll,.gallery,.dock,.pref-heading,.pref-copy,.pref-hint,.pref-footer,.theme-link,.fb-spring-seg,.pref-row",
  hero: ".mahjong-card .scene-tag,.mahjong-card .scene-title,.mahjong-card .scene-desc,.calendar-count,.calendar-range,.calendar-label",
  profile: ".identity-edit-chip,.guest-cta",
  picker: ".look,.caption,.theme-name",
};
const seeds = { home: 11, discover: 64, profile: 117 };

function localZones(rects, box, scale) {
  const zones = [];
  for (const rect of rects || []) {
    if (!rect.width || !rect.height) continue;
    const x = (rect.left - box.left) * scale;
    const y = (rect.top - box.top) * scale;
    zones.push([x - 2, y - 2, x + rect.width * scale + 2, y + rect.height * scale + 2]);
  }
  return zones;
}

Component({
  properties: {
    kind: String,
    motion: String,
    mode: { type: String, value: "sky" },
    panel: String,
    layout: String,
  },
  observers: {
    "kind, motion, mode, panel, layout"() { this.sync(); },
  },
  lifetimes: {
    ready() {
      this.mounted = true;
      this.sync();
    },
    detached() {
      this.mounted = false;
      this.stop();
    },
  },
  pageLifetimes: {
    hide() { this.hidden = true; this.stop(); },
    show() { this.hidden = false; this.sync(); },
    resize() { this.sync(); },
  },
  methods: {
    stop() {
      const run = this.run;
      this.run = null;
      if (!run) return;
      if (run.frame != null) run.canvas.cancelAnimationFrame?.(run.frame);
      run.observer?.disconnect();
      if (run.ctx && this.mounted) run.ctx.clearRect(0, 0, run.W, run.H);
    },
    sync() {
      if (!this.mounted) return;
      this.stop();
      const { kind, mode, motion, panel } = this.data;
      if (this.hidden || !palettes[kind] || motion === "off") return;
      const run = this.run = {
        key: kind, mode, light: motion === "light", seed: mode === "picker" ? 223 : seeds[panel] || 11,
        W: mode === "sky" ? 375 : 343, zones: [], last: -Infinity,
      };
      wx.nextTick(() => {
        if (this.run !== run) return;
        this.createSelectorQuery().select("#effects").fields({ node: true, size: true, rect: true })
          .exec(([box]) => {
            if (this.run !== run) return;
            if (!box?.node || !box.width || !box.height) return this.stop();
            const owner = this.selectOwnerComponent?.() || wx;
            const selector = mode === "sky" && panelZones[panel]
              ? ".brand-group,.role-mark,.section-title,.section-note,.entry-unavailable," + panelZones[panel]
              : clearOf[mode];
            if (owner.createSelectorQuery && selector) {
              owner.createSelectorQuery().selectAll(selector).boundingClientRect()
                .exec(([rects]) => this.prepare(run, box, rects));
            } else this.prepare(run, box, []);
          });
      });
    },
    prepare(run, box, rects) {
      if (this.run !== run) return;
      const { node: canvas, width, height } = box;
      try {
        // Bound the backing store on tablets and tall lists. Never read or
        // paint the portrait into this transparent canvas.
        const scale = Math.min(wx.getWindowInfo?.().pixelRatio || 2, 2,
          2560 / Math.max(width, height), Math.sqrt(1500000 / (width * height)));
        canvas.width = Math.ceil(width * scale);
        canvas.height = Math.ceil(height * scale);
        run.canvas = canvas;
        run.H = height * run.W / width;
        run.zones = localZones(rects, box, run.W / width);
        run.ctx = canvas.getContext("2d");
        run.ctx.scale(canvas.width / run.W, canvas.height / run.H);
        run.started = Date.now();
        this.tick(run);
        if (this.run !== run || run.mode === "sky" || !this.createIntersectionObserver) return;
        run.observer = this.createIntersectionObserver().relativeToViewport();
        run.observer.observe("#effects", ({ intersectionRatio }) => {
          if (this.run !== run) return;
          if (!intersectionRatio && run.frame != null) {
            canvas.cancelAnimationFrame(run.frame);
            run.frame = null;
          } else if (intersectionRatio && run.frame == null) this.tick(run);
        });
      } catch {
        // Older renderers can still use the static theme and native controls.
        this.stop();
      }
    },
    tick(run) {
      if (this.run !== run) return;
      try {
        const now = Date.now();
        if (now - run.last >= (run.light ? 49 : 30)) {
          drawEffects(run, now);
          run.last = now;
        }
        run.frame = run.canvas.requestAnimationFrame(() => this.tick(run));
      } catch {
        this.stop();
      }
    },
  },
});
