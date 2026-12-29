Component({
  properties: {
    name: String,
    // 支持 16px、32rpx 或跟随容器字号的 1em。
    size: { type: String, value: "32rpx" },
  },
  data: {
    // 复用对局设置、底栏和复盘的图形。配色或局部差异交给样式处理。
    board: {
      book: "book", home: "home", list: "list", more: "more", fast: "fast",
      volume: "volume", mute: "mute", play: "play", pause: "pause",
      edit: "edit", "edit-white": "edit", search: "zoom",
      prev: "prev", next: "next", "next-white": "next",
      "restart-white": "restart", clock: "timer", "clock-muted": "timer", timer: "timer",
    },
    variants: {
      "play-blue": "play-white", "pause-blue": "pause-white", backward: "forward",
      "copy-amber": "copy", "copy-white": "copy", "expand-amber": "expand",
      "send-amber": "send", "send-white": "send", "send-gold": "send",
      "play-gold": "play-white", "plus-amber": "plus", "plus-white": "plus",
      "export-red": "export", "share-white": "share", sort: "swap",
    },
  },
});
