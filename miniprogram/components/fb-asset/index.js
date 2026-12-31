const { assetUrl, cachedAsset, loadAsset, subscribeAssets } = require("../../utils/online-assets");

Component({
  properties: {
    src: { type: String, observer() { if (this.unsubscribe) this.refresh(); } },
    lazy: Boolean,
    fallback: { type: String, value: "" },
    mode: { type: String, value: "aspectFit" },
  },
  data: { path: "", ready: false },
  lifetimes: {
    attached() {
      this.deferred = this.data.lazy && !!this.createIntersectionObserver;
      this.unsubscribe = subscribeAssets(() => { if (!this.deferred) this.refresh(); });
      if (!this.deferred) this.refresh();
    },
    ready() {
      if (!this.deferred) return;
      const load = () => {
        if (!this.unsubscribe || !this.deferred) return;
        this.deferred = false;
        this.tracker?.disconnect();
        this.tracker = null;
        this.refresh();
      };
      try {
        this.tracker = this.createIntersectionObserver();
        this.tracker.relativeToViewport({ top: 180, bottom: 180 }).observe(".watch", entry => {
          if (entry.intersectionRatio > 0) load();
        });
      } catch { load(); }
    },
    detached() {
      this.tracker?.disconnect();
      this.tracker = null;
      this.unsubscribe();
      this.unsubscribe = null;
    },
  },
  methods: {
    showPath(path) {
      if (path !== this.data.path) this.setData({ path, ready: false });
    },
    async refresh() {
      if (this.deferred) return;
      const key = this.data.src;
      const url = assetUrl(key);
      const cached = cachedAsset(key);
      if (this.key !== key || cached) this.showPath(cached);
      this.key = key;
      const path = await loadAsset(key);
      if (!this.unsubscribe || key !== this.data.src || url !== assetUrl(key)) return;
      // Direct display also works when wx.downloadFile is unavailable.
      this.showPath(path || url);
    },
    onLoad(event) {
      if (this.unsubscribe && event.currentTarget.dataset.path === this.data.path) {
        this.setData({ ready: true });
      }
    },
    onError(event) {
      if (!this.unsubscribe || (event && event.currentTarget.dataset.path !== this.data.path)) return;
      // An avatar may fall back to a preset key or the account's uploaded photo.
      const { fallback, src, path } = this.data;
      const next = fallback && fallback !== src
        ? cachedAsset(fallback) || assetUrl(fallback) || (/^https:\/\//.test(fallback) ? fallback : "")
        : "";
      this.showPath(next === path ? "" : next);
    },
  },
});
