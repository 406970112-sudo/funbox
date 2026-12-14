const { watchTheme } = require("../utils/theme");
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

Component({
  data: {
    selected: 0,
    isWinter: false,
    themeClass: "",
    hidden: false,
    list: TAB_LIST,
  },

  lifetimes: {
    attached() {
      this._stopTheme = watchTheme((state) => {
        if (this.data.isWinter !== state.isWinter || this.data.themeClass !== state.themeClass) {
          this.setData({ isWinter: state.isWinter, themeClass: state.themeClass });
        }
      }, { refresh: false });
    },

    detached() {
      if (this._stopTheme) this._stopTheme();
      this._stopTheme = null;
    },
  },

  methods: {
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
      if (typeof index === "number" && index !== this.data.selected) {
        if (haptics && haptics.tapLight) haptics.tapLight();
        this.setData({ selected: index });
      }
      wx.switchTab({ url: path });
    },
  },
});
