const { getInteractionPreferences } = require("../../utils/ui-motion");

Component({
  properties: {
    text: { type: String, value: "" },
    tone: { type: String, value: "success" },
    nonce: { type: Number, value: 0 },
    duration: { type: Number, value: 1800 },
  },

  data: {
    visible: false,
    displayText: "",
    displayTone: "success",
    reduced: false,
  },

  observers: {
    "nonce": function (val) {
      if (!val || !this.properties.text) return;
      this.show(this.properties.text, this.properties.tone, this.properties.duration);
    },
  },

  lifetimes: {
    detached() {
      if (this._timer) clearTimeout(this._timer);
      this._timer = null;
    },
  },

  methods: {
    show(text, tone = "success", duration = 1800) {
      const { motion } = getInteractionPreferences();
      const clean = String(text || "").trim();
      if (!clean) return;
      if (this._timer) clearTimeout(this._timer);
      this.setData({
        visible: true,
        displayText: clean,
        displayTone: tone || "success",
        reduced: motion !== "full",
        silent: motion === "off",
      });
      this._timer = setTimeout(() => {
        this._timer = null;
        this.setData({ visible: false });
      }, Number(duration) || 1800);
    },
  },
});
