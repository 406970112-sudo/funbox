const { withPlacement } = require("../../../utils/template-share");
const { withTemplate } = require("../../../utils/template-host");
const { shareCover } = require("../../../utils/online-assets");
const { watchHolidayCalendar } = require("../../../utils/holiday-calendar");
const { motionClass } = require("../../../utils/ui-motion");
const { tapLight } = require("../../../utils/haptics");
const { createPlan } = require("./plan");

const ROUTE = "/packages/discover/holidays/index";
const ART = ["new-year", "spring-festival", "qingming", "labour-day", "dragon-boat", "mid-autumn", "national-day"];

function listState(holidays, activeFilter, pastOpen = false) {
  const filtered = holidays.filter(item => {
    if (activeFilter === "upcoming") return !item.past;
    if (activeFilter === "clean") return !item.hasMakeup;
    if (activeFilter === "makeup") return item.hasMakeup;
    return true;
  });
  const past = filtered.filter(item => item.past);
  const upcoming = filtered.filter(item => !item.past);
  const split = past.length > 0 && upcoming.length > 0;
  return {
    activeFilter,
    rows: split ? upcoming : filtered,
    pastRows: split ? past : [],
    pastOpen: split && pastOpen,
    expandedId: "",
    inlinePlan: null,
  };
}

function yearState(plan, view, filter, pastOpen) {
  const { selectedYear, source, highlight, yearStats } = view;
  const holidays = view.holidays.map(({ id, name, past, current, inProgress, daysUntil, makeupCount }) => {
    const key = `${selectedYear}-${id}`;
    const { durationLabel, compactSpan } = plan.getItem(key);
    return {
      key, id, name, past, current, inProgress, daysUntil, durationLabel, compactSpan,
      hasMakeup: makeupCount > 0,
      adjustment: makeupCount ? `补班 ${makeupCount} 天` : "无需调休",
      art: ART.includes(id) ? `holiday-clay/${id}.png` : "",
    };
  });
  const showUpcoming = yearStats.remainingCount > 0 && yearStats.remainingCount < yearStats.totalCount;
  return {
    selectedYear, holidays, highlight, yearStats, showUpcoming,
    source: { ...source, published: source.publishedAt.replace(/-/g, ".") },
    ...listState(holidays, !showUpcoming && filter === "upcoming" ? "all" : filter, pastOpen),
  };
}

Page(withTemplate("tools.holidays", {
  data: {
    status: "loading",
    years: [],
    activeFilter: "all",
    weekdays: ["一", "二", "三", "四", "五", "六", "日"],
    sheet: "",
    copied: "",
    toastNonce: 0,
    toastText: "",
  },

  onLoad(options = {}) {
    this._sharedKey = options.holiday || "";
  },

  onShow() {
    wx.setNavigationBarColor?.({ frontColor: "#000000", backgroundColor: "#ecf4ff" });
    wx.setBackgroundColor?.({ backgroundColor: "#f4f7fc", backgroundColorTop: "#ecf4ff" });
    this.setData({ motionClass: motionClass(), copied: "" });
    this.refreshCalendar();
  },

  onHide() {
    this.stopCalendar();
  },

  onUnload() {
    this.stopCalendar();
  },

  stopCalendar() {
    this._copyToken = null;
    clearTimeout(this._copyTimer);
    if (this._stopCalendar) this._stopCalendar();
    this._stopCalendar = null;
  },

  refreshCalendar() {
    this.stopCalendar();
    this._stopCalendar = watchHolidayCalendar(({ calendar, now, status }) => {
      if (!calendar) {
        this.setData({ status, sheet: "" });
        return;
      }
      const plan = createPlan(calendar, now);
      this._plan = plan;
      // The nearest holiday is independent of the year being reviewed below.
      const { years, upcoming } = plan.getYear();
      const focus = upcoming && plan.getItem(`${upcoming.year}-${upcoming.id}`);
      const view = plan.getYear(this._selectedYear) || plan.getYear();
      const state = yearState(plan, view, this.data.activeFilter, this.data.pastOpen);
      const visible = state.pastOpen ? state.rows.concat(state.pastRows) : state.rows;
      if (visible.some(item => item.key === this.data.expandedId)) {
        state.expandedId = this.data.expandedId;
        state.inlinePlan = plan.detail(state.expandedId);
      }
      const yearOptions = years.map(year => ({ year, ...plan.getYear(year).yearStats }));
      const patch = {
        ...state, status: "ready", years, yearOptions, focus,
        todayLabel: plan.todayLabel, notice: plan.notice, isMakeupDay: view.isMakeupDay,
        progress: focus && focus.inProgress ? Array.from({ length: focus.duration }, (_, i) => i + 1) : [],
      };
      // A cached calendar may predate a newly shared holiday. Let the network
      // refresh resolve the deep link if the first update cannot find it.
      if (this._sharedKey && plan.getItem(this._sharedKey) && !this.data.sheet) {
        patch.sheet = "plan";
        patch.sheetPlan = plan.detail(this._sharedKey);
        this._sharedKey = "";
      } else if (this.data.sheet === "plan") {
        patch.sheetPlan = plan.detail(this.data.sheetPlan.item.key);
        if (!patch.sheetPlan) patch.sheet = "";
      } else if (this.data.sheet === "share") {
        patch.shareItem = plan.getItem(this.data.shareItem.key);
        if (!patch.shareItem) patch.sheet = "";
      }
      this.setData(patch);
    });
  },

  selectYear(event) {
    this.switchYear(Number(event.currentTarget.dataset.year));
  },

  onYearChange(event) {
    this.switchYear(this.data.years[Number(event.detail.value)]);
  },

  switchYear(year) {
    if (!year) return;
    const view = this._plan && this._plan.getYear(year);
    if (!view) return;
    this.closeSheet();
    if (year === this.data.selectedYear) return;
    tapLight();
    this._selectedYear = year;
    this.setData(yearState(this._plan, view, "all", false));
  },

  changeFilter(event) {
    const filter = event.currentTarget.dataset.filter;
    if (filter === this.data.activeFilter || !["all", "upcoming", "clean", "makeup"].includes(filter)) return;
    tapLight();
    this.setData(listState(this.data.holidays, filter));
  },

  resetFilter() {
    this.setData(listState(this.data.holidays, "all"));
  },

  togglePast() {
    tapLight();
    this.setData({ pastOpen: !this.data.pastOpen, expandedId: "", inlinePlan: null });
  },

  toggleHoliday(event) {
    const { key } = event.currentTarget.dataset;
    if (!this._plan || !this._plan.getItem(key)) return;
    tapLight();
    const expandedId = this.data.expandedId === key ? "" : key;
    this.setData({ expandedId, inlinePlan: expandedId ? this._plan.detail(key) : null }, () => {
      if (expandedId && this.data.expandedId === expandedId) this.revealRow();
    });
  },

  revealRow() {
    if (!wx.createSelectorQuery || !wx.pageScrollTo || !wx.getWindowInfo) return;
    const height = wx.getWindowInfo().windowHeight;
    const query = wx.createSelectorQuery();
    query.select(".row.expanded").boundingClientRect();
    query.selectViewport().scrollOffset();
    query.exec(([rect, scroll]) => {
      if (!rect || !scroll || !height) return;
      const delta = rect.top < 0 ? rect.top - 8 : Math.min(rect.bottom + 26 - height, rect.top - 6);
      if (rect.top < 0 || delta > 0) {
        wx.pageScrollTo({ scrollTop: Math.max(0, scroll.scrollTop + delta), duration: this.data.motionClass ? 0 : 220 });
      }
    });
  },

  browseYear() {
    wx.pageScrollTo({ selector: "#annual", duration: this.data.motionClass ? 0 : 220 });
  },

  openYears() {
    this.setData({ sheet: "years" });
  },

  openSource() {
    this.setData({ sheet: "source" });
  },

  openDetails(event) {
    const detail = this._plan.detail(event.currentTarget.dataset.key);
    if (detail) this.setData({ sheet: "plan", sheetPlan: detail });
  },

  previewShare(event) {
    const shareItem = this._plan.getItem(event.currentTarget.dataset.key);
    if (shareItem) this.setData({ sheet: "share", shareItem });
  },

  closeSheet() {
    this.setData({ sheet: "", sheetPlan: null, shareItem: null, copied: "" });
  },

  noop() {},

  copyPlan(event) {
    const { key, area } = event.currentTarget.dataset;
    const item = this._plan.getItem(key);
    if (item) this.copyText(item.copyText, area + key);
  },

  copySource() {
    if (this.data.source) this.copyText(this.data.source.url, "source");
  },

  copyText(data, id) {
    const token = {};
    this._copyToken = token;
    wx.setClipboardData({
      data,
      success: () => {
        if (this._copyToken !== token) return;
        tapLight();
        clearTimeout(this._copyTimer);
        this.setData({ copied: id });
        if (!this.data.sheet) this.toast("已复制假期安排", "success");
        this._copyTimer = setTimeout(() => this.setData({ copied: "" }), 1900);
      },
      fail: () => {
        if (this._copyToken === token) this.toast("复制失败，请重试", "error");
      },
    });
  },

  toast(toastText, toastTone) {
    this.setData({ toastText, toastTone, toastNonce: this.data.toastNonce + 1 });
  },

  onShareAppMessage(event = {}) {
    const key = event.target && event.target.dataset && event.target.dataset.key;
    const item = (key && this._plan && this._plan.getItem(key)) || this.data.focus;
    const path = item ? ROUTE + "?holiday=" + encodeURIComponent(item.key) : ROUTE;
    return {
      title: item ? `${item.shareTitle} · ${item.durationLabel}` : "节假日倒计时 · 查看全年放假与调休",
      path: withPlacement(path, this._tplPlacement),
      imageUrl: shareCover("tools"),
    };
  },
}));
