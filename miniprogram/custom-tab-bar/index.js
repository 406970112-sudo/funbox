const { getThemeState, watchTheme } = require("../utils/theme");
const haptics = require("../utils/haptics");
const { TAB_LIST } = require("../utils/tab-navigation");

function currentPage() {
  if (typeof getCurrentPages !== "function") return null;
  const pages = getCurrentPages();
  return pages && pages.length ? pages[pages.length - 1] : null;
}

function resolveCurrentTabIndex() {
  const current = currentPage();
  if (current && typeof current.selectTab === "function") return current.data.activeTab;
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
    isLulu: !!theme.luluTheme,
    roleStyle: theme.roleTheme ? theme.roleTheme.style : "",
    festivalStyle: theme.festivalStyle || "",
    hidden: false,
    paused: false,
    list: TAB_LIST,
  };
}

Component({
  data: buildInitialData(),

  lifetimes: {
    attached() {
      this.observeFriends();
      const routeIndex = resolveCurrentTabIndex();
      let initialSync = true;
      this._stopTheme = watchTheme((state) => {
        const next = {};
        if (initialSync && routeIndex >= 0 && routeIndex !== this.data.selected) {
          next.selected = routeIndex;
        }
        initialSync = false;
        if (this.data.isWinter !== state.isWinter) next.isWinter = state.isWinter;
        if (this.data.isLulu !== !!state.luluTheme) next.isLulu = !!state.luluTheme;
        const roleStyle = state.roleTheme ? state.roleTheme.style : "";
        if (roleStyle !== this.data.roleStyle) next.roleStyle = roleStyle;
        if (this.data.festivalStyle !== state.festivalStyle) next.festivalStyle = state.festivalStyle || "";
        if (this.data.themeClass !== state.themeClass) next.themeClass = state.themeClass;
        if (Object.keys(next).length) this.setData(next);
      }, { refresh: false });
    },

    detached() {
      this._stopFriends?.();
      if (this._stopTheme) this._stopTheme();
      this._stopTheme = null;
    },
  },

  pageLifetimes: {
    show() {
      this.observeFriends();
      const next = {};
      const routeIndex = resolveCurrentTabIndex();
      if (routeIndex >= 0 && routeIndex !== this.data.selected) next.selected = routeIndex;
      if (this.data.paused) next.paused = false;
      if (Object.keys(next).length) this.setData(next);
    },

    hide() {
      this._stopFriends?.();
      this._stopFriends = null;
      if (this.data.friendDot) this.setData({ friendDot: false });
      if (this.data.isWinter && !this.data.paused) {
        this.setData({ paused: true });
      }
    },
  },

  methods: {
    observeFriends() {
      if (this._stopFriends) return;
      this._stopFriends = require("../utils/friends").watchSummary(stats => {
        const friendDot = !!(stats && (stats.unread || stats.pending));
        if (friendDot !== !!this.data.friendDot) this.setData({ friendDot });
      });
    },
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
      const page = currentPage();
      if (page && typeof page.selectTab === "function") page.selectTab(targetIndex);
      else wx.switchTab({ url: path });
    },
  },
});
