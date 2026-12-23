const { withPlacement } = require("../../../utils/template-share");
const { withTemplate } = require("../../../utils/template-host");
const { shareCover } = require("../../../utils/online-assets");
const { getHolidayView, watchHolidayCalendar } = require("../../../utils/holiday-calendar");
const haptics = require("../../../utils/haptics");

const { reduceMotionEnabled, motionClass } = require("../../../utils/ui-motion");

function applyHolidayFilter(holidays, filter) {
  if (filter === "upcoming") return holidays.filter(item => !item.past);
  if (filter === "clean") return holidays.filter(item => !item.hasMakeup);
  if (filter === "makeup") return holidays.filter(item => item.hasMakeup);
  return holidays;
}

Page(withTemplate("tools.holidays", {
  data: {
    status: "loading",
    years: [],
    yearLabels: [],
    yearIndex: 0,
    selectedYear: 0,
    holidays: [],
    filteredHolidays: [],
    activeFilter: "all",
    expandedId: "",
    highlight: null,
    awaitingNotice: false,
    isMakeupDay: false,
    todayLabel: "",
    todayFullLabel: "",
    weekend: null,
    yearStats: null,
    source: null,
    copiedSource: false,
    copiedHighlight: false,
    copiedHolidayId: "",
    reduceMotion: false,
    displayCount: 0,
    toastText: "",
    toastTone: "success",
    toastNonce: 0,
  },

  showToast(text, tone = "success") {
    this.setData({ toastText: text, toastTone: tone, toastNonce: (this.data.toastNonce || 0) + 1 });
  },

  animateCountdown(target) {
    if (this._countTimer) clearTimeout(this._countTimer);
    this._countTimer = null;
    const end = Number(target) || 0;
    if (this.data.reduceMotion || end <= 1 || typeof setTimeout !== "function") {
      this.setData({ displayCount: end });
      return;
    }
    const start = Math.max(0, end - Math.min(20, end));
    const began = Date.now();
    const duration = 360;
    const step = () => {
      const t = Math.min(1, (Date.now() - began) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      this.setData({ displayCount: Math.round(start + (end - start) * eased) });
      if (t < 1) {
        this._countTimer = setTimeout(step, 24);
      } else {
        this._countTimer = null;
      }
    };
    this.setData({ displayCount: start });
    this._countTimer = setTimeout(step, 24);
  },

  onShow() {
    this.setData({ motionClass: motionClass(), reduceMotion: reduceMotionEnabled(), copiedSource: false, copiedHighlight: false, copiedHolidayId: "" });
    this.refreshCalendar();
  },

  onHide() {
    this.stopCalendar();
    this.clearTimers();
  },

  onUnload() {
    this.stopCalendar();
    this.clearTimers();
  },

  clearTimers() {
    for (const key of ["_copyTimer", "_highlightCopyTimer", "_itemCopyTimer", "_countTimer"]) {
      if (this[key]) clearTimeout(this[key]);
      this[key] = null;
    }
  },

  stopCalendar() {
    if (this._stopCalendar) this._stopCalendar();
    this._stopCalendar = null;
  },

  refreshCalendar() {
    this.stopCalendar();
    this._stopCalendar = watchHolidayCalendar(({ calendar, now, status }) => {
      this._calendar = calendar;
      if (!calendar) {
        this.setData({ status });
        return;
      }
      this.renderCalendar(now);
    });
  },

  renderCalendar(now = Date.now(), resetFilter = false) {
    const {
      years,
      selectedYear,
      holidays,
      upcoming,
      highlight,
      isMakeupDay,
      todayLabel,
      todayFullLabel,
      weekend,
      yearStats,
      source,
    } = getHolidayView(this._calendar, now, this._selectedYear);
    const activeFilter = resetFilter ? "all" : this.data.activeFilter;
    const filteredHolidays = applyHolidayFilter(holidays, activeFilter);
    const currentItem = holidays.find(item => item.current);
    const keepExpanded = !resetFilter && this.data.expandedId && holidays.some(item => item.id === this.data.expandedId);
    const expandedId = keepExpanded ? this.data.expandedId : (currentItem ? currentItem.id : "");

    this.setData({
      status: "ready",
      years,
      yearLabels: years.map(year => `${year} 年`),
      yearIndex: years.indexOf(selectedYear),
      selectedYear,
      holidays,
      filteredHolidays,
      activeFilter,
      expandedId,
      highlight,
      awaitingNotice: !upcoming && selectedYear === years[0],
      isMakeupDay,
      todayLabel,
      todayFullLabel,
      weekend,
      yearStats,
      source,
      copiedSource: false,
    });
    if (highlight) {
      this.animateCountdown(highlight.state === "holiday" ? highlight.dayNumber : highlight.daysUntil);
    }
  },

  selectYear(event) {
    const year = Number(event.currentTarget.dataset.year);
    if (!year || year === this.data.selectedYear || !this._calendar) return;
    if (haptics && haptics.tapLight) haptics.tapLight();
    this._selectedYear = year;
    this.renderCalendar(Date.now(), true);
  },

  onYearChange(event) {
    const year = this.data.years[Number(event.detail.value)];
    if (!year || !this._calendar) return;
    if (haptics && haptics.tapLight) haptics.tapLight();
    this._selectedYear = year;
    this.renderCalendar(Date.now(), true);
  },

  changeFilter(event) {
    const filter = event.currentTarget.dataset.filter || "all";
    if (filter === this.data.activeFilter) return;
    if (haptics && haptics.tapLight) haptics.tapLight();
    this.setData({
      activeFilter: filter,
      filteredHolidays: applyHolidayFilter(this.data.holidays, filter),
    });
  },

  resetFilter() {
    if (haptics && haptics.tapLight) haptics.tapLight();
    this.setData({
      activeFilter: "all",
      filteredHolidays: this.data.holidays,
    });
  },

  toggleHoliday(event) {
    const id = event.currentTarget.dataset.id;
    if (!id) return;
    if (haptics && haptics.tapLight) haptics.tapLight();
    this.setData({ expandedId: this.data.expandedId === id ? "" : id });
  },

  noop() {},

  copyHighlight() {
    const highlight = this.data.highlight;
    if (!highlight) return;
    const prefix = highlight.state === "holiday"
      ? `${highlight.name}假期进行中（第 ${highlight.dayNumber}/${highlight.duration} 天）`
      : highlight.state === "tomorrow"
        ? `明天就是${highlight.name}放假啦`
        : `距离 ${highlight.year} 年${highlight.name}放假还有 ${highlight.daysUntil} 天`;
    const text = `${prefix}：${highlight.dateLabel}（${highlight.weekdayRange}，共 ${highlight.duration} 天），${highlight.hasMakeup ? `调休上班：${highlight.makeupDetailLabel}` : "无需调休"}`;
    wx.setClipboardData({
      data: text,
      success: () => {
        if (haptics && haptics.tapLight) haptics.tapLight();
        this.showToast("已复制假期安排", "success");
        if (this._highlightCopyTimer) clearTimeout(this._highlightCopyTimer);
        this.setData({ copiedHighlight: true });
        this._highlightCopyTimer = setTimeout(() => {
          this._highlightCopyTimer = null;
          this.setData({ copiedHighlight: false });
        }, 2000);
      },
      fail: () => {
        if (typeof wx.showToast === "function") wx.showToast({ title: "复制失败，请重试", icon: "none" });
      },
    });
  },

  copyHolidayItem(event) {
    const id = event.currentTarget.dataset.id;
    const item = this.data.holidays.find(entry => entry.id === id);
    if (!item) return;
    wx.setClipboardData({
      data: item.copySummary,
      success: () => {
        if (haptics && haptics.tapLight) haptics.tapLight();
        this.showToast("已复制该假期安排", "success");
        if (this._itemCopyTimer) clearTimeout(this._itemCopyTimer);
        this.setData({ copiedHolidayId: id });
        this._itemCopyTimer = setTimeout(() => {
          this._itemCopyTimer = null;
          this.setData({ copiedHolidayId: "" });
        }, 2000);
      },
      fail: () => {
        if (typeof wx.showToast === "function") wx.showToast({ title: "复制失败，请重试", icon: "none" });
      },
    });
  },

  copySource() {
    if (!this.data.source) return;
    wx.setClipboardData({
      data: this.data.source.url,
      success: () => {
        if (haptics && haptics.tapLight) haptics.tapLight();
        this.showToast("已复制公告链接", "success");
        if (this._copyTimer) clearTimeout(this._copyTimer);
        this.setData({ copiedSource: true });
        this._copyTimer = setTimeout(() => {
          this._copyTimer = null;
          this.setData({ copiedSource: false });
        }, 2000);
      },
      fail: () => {
        if (typeof wx.showToast === "function") {
          wx.showToast({ title: "复制失败，请重试", icon: "none" });
        }
      },
    });
  },

  onShareAppMessage() {
    const h = this.data.highlight;
    const title = h
      ? (h.state === "holiday"
        ? `${h.name}假期进行中，共放假 ${h.duration} 天`
        : h.state === "tomorrow"
          ? `明天${h.name}放假啦！查看全年放假与调休`
          : `距离${h.name}放假还有 ${h.daysUntil} 天，查看全年调休安排`)
      : "节假日倒计时 · 查看全年放假与调休";
    return {
      title,
      path: withPlacement("/packages/discover/holidays/index", this._tplPlacement),
      imageUrl: shareCover("tools"),
    };
  },
}));
