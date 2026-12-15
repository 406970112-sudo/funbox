const { assetUrl, cachedAsset, loadAsset, subscribeAssets } = require("../../utils/online-assets");

Component({
  properties: {
    src: { type: String, observer() { if (this.unsubscribe) this.refresh(); } },
    fallback: { type: String, value: "/assets/icons/funbox-logo.png" },
    mode: { type: String, value: "aspectFit" },
  },
  data: { path: "" },
  lifetimes: {
    attached() {
      this.unsubscribe = subscribeAssets(() => this.refresh());
      this.refresh();
    },
    detached() {
      this.unsubscribe();
      this.unsubscribe = null;
    },
  },
  methods: {
    async refresh() {
      const key = this.data.src;
      const url = assetUrl(key);
      const cached = cachedAsset(key);
      if ((this.key !== key || cached) && cached !== this.data.path) this.setData({ path: cached });
      this.key = key;
      const path = await loadAsset(key);
      if (!this.unsubscribe || key !== this.data.src || url !== assetUrl(key)) return;
      // Direct display also works when wx.downloadFile is unavailable.
      const next = path || url;
      if (next !== this.data.path) this.setData({ path: next });
    },
    onError() {
      // Sprites are cropped by the parent. Avoid showing a cropped logo there.
      const key = this.data.src;
      const fallback = key.endsWith("-atlas.png") ? "" : this.data.fallback;
      if (this.data.path !== fallback) this.setData({ path: fallback });
    },
  },
});
