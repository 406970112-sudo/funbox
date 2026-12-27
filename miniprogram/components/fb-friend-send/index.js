const { watchFeatureEntries } = require("../../utils/feature-entries");
const { available } = require("../../utils/friends");
const { share, invitation } = require("../../utils/friend-cards");

Component({
  properties: { disabled: Boolean, compact: Boolean, label: { type: String, value: "邀请站内好友或群聊" } },
  data: { visible: false },
  lifetimes: {
    attached() { this.listen(); },
    detached() { this.stop(); },
  },
  pageLifetimes: {
    show() { this.listen(); },
    hide() { this.stop(); },
  },
  methods: {
    stop() { this.unsubscribe?.(); this.unsubscribe = null; },
    listen() {
      if (this.unsubscribe) return;
      this.unsubscribe = watchFeatureEntries("profile", (_, source) => {
        this.setData({ visible: source === "live" && available() });
      }, { useConfirmed: true });
    },
    send() {
      if (!this.data.visible || this.data.disabled || !available()) return;
      const pages = getCurrentPages();
      const page = pages[pages.length - 1];
      if (!page?._tplRuntime?.live()) return;
      const { image, title, topText, bottomText, position, style, fontSize } = page.data;
      if (page._tplKey === "meme.detail" && image) {
        return share(page, { kind: "meme", text: image.title || "表情包", memeId: image.id });
      }
      if (page._tplKey === "meme.caption") {
        const caption = [position !== "bottom" ? topText : "", position !== "top" ? bottomText : ""].join("\n");
        return share(page, { kind: "meme", text: title, memeId: page._tplOptions.id,
          ...(caption.trim() ? { caption, captionSize: fontSize, captionStyle: style } : {}) });
      }
      share(page, invitation(page));
    },
  },
});
