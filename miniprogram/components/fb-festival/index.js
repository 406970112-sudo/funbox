const { getFestival } = require("../../utils/festivals");
const { buildWeather } = require("./weather");

Component({
  options: { virtualHost: true },
  properties: {
    theme: String,
    kind: { type: String, value: "weather" },
    tab: { type: Number, value: -1 },
    motion: { type: String, value: "full" },
  },
  data: { items: [], title: "", action: "", accent: "", playing: false, paused: false },
  observers: {
    "theme, kind, tab, motion"() {
      if (this._attached) this.refresh();
    },
  },
  lifetimes: {
    attached() {
      this._attached = true;
      this.refresh();
    },
    detached() {
      this._attached = false;
      clearTimeout(this._playTimer);
    },
  },
  pageLifetimes: {
    hide() {
      clearTimeout(this._playTimer);
      this.setData({ paused: true, playing: false });
    },
    show() {
      if (this.data.paused) this.setData({ paused: false });
    },
  },
  methods: {
    refresh() {
      const { kind, theme, tab, motion } = this.data;
      if (kind === "weather") {
        this.setData({ items: buildWeather(theme, tab, motion) });
      } else if (kind === "badge") {
        const festival = getFestival(theme);
        const title = festival && tab === 1 ? festival.title + " · " + festival.name : festival?.title;
        this.setData({ title: title || "" });
      } else if (kind === "scene") {
        clearTimeout(this._playTimer);
        const festival = getFestival(theme);
        const accent = theme === "christmas" ? "/assets/festivals/present.png"
          : "/assets/festivals/weather/" + theme + (theme === "qixi" ? "-0.png" : "-1.png");
        this.setData({ playing: false, action: festival ? festival.action : "", accent });
      }
    },
    play() {
      const { playing, paused, motion } = this.data;
      if (playing || paused || motion === "off") return;
      this.setData({ playing: true });
      this._playTimer = setTimeout(() => this.setData({ playing: false }), 2800);
    },
  },
});
