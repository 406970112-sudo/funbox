const { getThemeState, watchTheme } = require("../utils/theme");
const haptics = require("../utils/haptics");

const TAB_LIST = [
  {
    pagePath: "/pages/index/index",
    text: "首页",
    iconPath: "/assets/icons/tab-home.png",
    selectedIconPath: "/assets/icons/tab-home-active.png",
  },
  {
    pagePath: "/pages/discover/index",
    text: "发现",
    iconPath: "/assets/icons/tab-discover.png",
    selectedIconPath: "/assets/icons/tab-discover-active.png",
  },
  {
    pagePath: "/pages/profile/index",
    text: "我的",
    iconPath: "/assets/icons/tab-profile.png",
    selectedIconPath: "/assets/icons/tab-profile-active.png",
  },
];

function resolveCurrentTabIndex() {
  if (typeof getCurrentPages !== "function") return -1;
  const pages = getCurrentPages();
  const current = pages && pages.length ? pages[pages.length - 1] : null;
  const route = current && current.route ? `/${String(current.route).replace(/^\//, "")}` : "";
  if (!route) return -1;
  return TAB_LIST.findIndex((item) => item.pagePath === route);
}

function buildInitialData() {
  const theme = typeof getThemeState === "function" ? getThemeState() : { isWinter: false, themeClass: "" };
  const routeIndex = resolveCurrentTabIndex();
  return {
    selected: routeIndex >= 0 ? routeIndex : 0,
    isWinter: Boolean(theme.isWinter),
    themeClass: theme.themeClass || "",
    hidden: false,
    paused: false,
    list: TAB_LIST,
  };
}

Component({
  data: buildInitialData(),

  lifetimes: {
    attached() {
      const routeIndex = resolveCurrentTabIndex();
      let initialSync = true;
      this._stopTheme = watchTheme((state) => {
        const next = {};
        if (initialSync && routeIndex >= 0 && routeIndex !== this.data.selected) {
          next.selected = routeIndex;
        }
        initialSync = false;
        if (this.data.isWinter !== state.isWinter) next.isWinter = state.isWinter;
        if (this.data.themeClass !== state.themeClass) next.themeClass = state.themeClass;
        if (Object.keys(next).length) this.setData(next);
      }, { refresh: false });
    },

    detached() {
      if (this._stopTheme) this._stopTheme();
      this._stopTheme = null;
    },
  },

  pageLifetimes: {
    show() {
      const next = {};
      const routeIndex = resolveCurrentTabIndex();
      if (routeIndex >= 0 && routeIndex !== this.data.selected) next.selected = routeIndex;
      if (this.data.paused) next.paused = false;
      if (Object.keys(next).length) this.setData(next);
    },

    hide() {
      if (this.data.isWinter && !this.data.paused) {
        this.setData({ paused: true });
      }
    },
  },

  methods: {
    syncRoute() {
      const routeIndex = resolveCurrentTabIndex();
      if (routeIndex >= 0 && routeIndex !== this.data.selected) {
        this.setData({ selected: routeIndex });
      }
    },

    syncState(patch = {}) {
      const next = {};
      if (typeof patch.selected === "number" && patch.selected !== this.data.selected) {
        next.selected = patch.selected;
      }
      if (typeof patch.isWinter === "boolean" && patch.isWinter !== this.data.isWinter) {
        next.isWinter = patch.isWinter;
      }
      if (typeof patch.themeClass === "string" && patch.themeClass !== this.data.themeClass) {
        next.themeClass = patch.themeClass;
      }
      if (typeof patch.hidden === "boolean" && patch.hidden !== this.data.hidden) {
        next.hidden = patch.hidden;
      }
      if (Object.keys(next).length) this.setData(next);
    },

    switchTab(event) {
      const { index, path } = event.currentTarget.dataset;
      if (!path) return;
      const targetIndex = typeof index === "number" ? index : Number(index);
      if (Number.isInteger(targetIndex) && targetIndex === this.data.selected) return;
      if (haptics && haptics.tapLight) haptics.tapLight();
      wx.switchTab({ url: path });
    },
  },
});
