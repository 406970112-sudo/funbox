const { adminPage, openPage, query, formatDate, toast, ROLE_LABELS, PAGE_SIZE } = require("../utils/admin");

const path = "/points-batches";
const number = value => String(value).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
const valid = value => /^[1-9]\d{0,6}$/.test(value) && Number(value) <= 1000000;
const storageKey = uid => "fb:points-batch:" + uid;
const describe = item => ({
  ...item, date: formatDate(item.createdAt), operator: item.operatorName || item.operatorId,
  each: number(item.amount), count: number(item.total), sum: number(item.amount * item.total),
});

function estimate(amount, total) {
  const ok = valid(amount);
  return {
    amount, each: ok ? number(amount) : "", sum: ok ? number(amount * total) : "—",
    amountError: amount && !ok ? "请输入 1～1,000,000 之间的整数" : "",
    canReview: ok && total > 0,
  };
}

// Only persist a recovery handle, never the administrator's note or session.
// A lost response is reconciled by GET, not by an automatic second credit.
function pending(uid) {
  const id = wx.getStorageSync(storageKey(uid));
  return typeof id === "string" && id.startsWith("give-") ? id : "";
}

function clearPending(uid, id) {
  try {
    if (id && pending(uid) === id) wx.removeStorageSync(storageKey(uid));
  } catch {
    // A stale handle will be checked again on the next preview.
  }
}

// 仅展示来源列表的匹配人数，不将筛选条件或人数用于预览、核对和发放。
function listMatches(userId) {
  const pages = typeof getCurrentPages === "function" ? getCurrentPages() : [];
  const source = pages[pages.length - 2];
  if (source?.route !== "packages/admin/users/index" || !userId || source.session?.userId !== userId) return "";
  return source.data.canBatch && source.data.matchedCount || "";
}

adminPage({
  templateKey: "admin.pointsBatch",
  required: "users.points",
  data: {
    view: "form", total: 0, count: "", byRole: [], expanded: false, filtered: false, matchedCount: "",
    ...estimate("100", 0), presets: ["88", "100", "200", "500"], reason: "春节福利",
    notes: ["元旦福利", "春节福利", "中秋福利", "活动奖励"],
    review: null, sending: false, uncertain: false, record: null, items: [], offset: 0,
  },
  async load(context) {
    const { id, view, filtered } = this.pageOptions;
    this.setData({
      review: null, sending: false, filtered: filtered === "1",
      matchedCount: filtered === "1" ? listMatches(context.session.userId) : "",
    });
    if (view === "records") {
      wx.setNavigationBarTitle?.({ title: "发放记录" });
      return this.fetchRecords(context, true);
    }
    if (id) {
      if (!/^[1-9]\d*$/.test(id)) throw { code: "points_batch_missing" };
      const record = await context.api(path + "/" + id);
      if (context.active()) this.showRecord(record, "detail");
      return;
    }
    if (this.data.view === "result") {
      wx.setNavigationBarTitle?.({ title: "发放结果" });
      return;
    }
    return this.preview(context, false);
  },
  async preview({ api, active }, review) {
    const { amount, reason } = this.data;
    const uid = this.session.userId;
    const requestId = pending(uid);
    const info = await api(query(path + "/preview", { amount: review ? amount : "", requestId }));
    if (!active()) return;
    if (!Number.isSafeInteger(info.total) || !info.day || !info.byRole) throw { displayMessage: "发放人数加载失败，请重试。" };
    if (requestId && info.receipt) {
      clearPending(uid, requestId);
      this.showRecord(info.receipt, "result");
      return;
    }
    const byRole = Object.entries(ROLE_LABELS).map(([id, label]) => ({ id, label, count: number(info.byRole[id] || 0) }));
    const summary = { byRole, total: info.total, count: number(info.total), ...estimate(amount, info.total) };
    const canConfirm = review && summary.canReview && amount === this.data.amount && reason === this.data.reason;
    this.setData({
      ...summary, uncertain: !!requestId && !canConfirm,
      review: canConfirm ? {
        amount: Number(amount), reason: reason.trim(), expectedTotal: info.total, expectedDay: info.day,
        previousId: info.previous?.id || 0, previous: info.previous ? describe(info.previous) : null,
        requestId: requestId || "give-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2),
      } : null,
    });
  },
  toggleRange() {
    this.setData({ expanded: !this.data.expanded });
  },
  editAmount(event) {
    if (this.data.busy || this.data.review || this.data.refreshing) return;
    const value = event.currentTarget.dataset.value ?? event.detail.value;
    this.setData(estimate(String(value).trim(), this.data.total));
  },
  editReason(event) {
    if (this.data.busy || this.data.review || this.data.refreshing) return;
    this.setData({ reason: event.currentTarget.dataset.value ?? event.detail.value });
  },
  reviewBatch() {
    const { amount, reason, review, refreshing, total, view } = this.data;
    if (view !== "form" || review || refreshing || !valid(amount) || !total) return;
    if (Array.from(reason.trim()).length > 100) return toast("备注最多 100 字");
    return this.action(context => this.preview(context, true));
  },
  cancelReview() {
    if (!this.data.busy) this.setData({ review: null });
  },
  onHide() {
    this.setData({ review: null, sending: false });
  },
  hold() {},
  sendBatch() {
    const { review, refreshing, view } = this.data;
    if (!review || refreshing || view !== "form") return;
    return this.action(async ({ api, active }) => {
      const { previous, ...data } = review;
      const uid = this.session.userId;
      const prior = pending(uid);
      if (prior && prior !== data.requestId) {
        this.setData({ review: null });
        return this.preview({ api, active }, false);
      }
      try {
        wx.setStorageSync(storageKey(uid), data.requestId);
        if (pending(uid) !== data.requestId) throw Error();
      } catch {
        this.setData({ review: null });
        throw { displayMessage: "无法保存发放标识，请清理存储空间后重试。尚未发放。" };
      }
      this.setData({ review: null, sending: true });
      try {
        const record = await api(path, { method: "POST", data });
        if (!active()) return;
        if (!record?.id || record.amount !== data.amount || record.total !== data.expectedTotal) throw Error();
        clearPending(uid, data.requestId);
        this.showRecord(record, "result");
      } catch (error) {
        if (!active()) return;
        if ([400, 403, 409].includes(error.statusCode)) {
          clearPending(uid, data.requestId);
          if (error.code === "points_batch_changed") await this.preview({ api, active }, false);
          throw error;
        }
        if (error.statusCode === 401) throw error;
        this.setData({ uncertain: true });
        await this.preview({ api, active }, false);
      } finally {
        if (active()) this.setData({ sending: false });
      }
    });
  },
  showRecord(record, view) {
    this.setData({ view, record: describe(record), uncertain: false, review: null, error: "" });
    wx.setNavigationBarTitle?.({ title: view === "result" ? "发放结果" : "发放详情" });
    wx.pageScrollTo?.({ scrollTop: 0, duration: 0 });
  },
  async fetchRecords({ api, active }, reset) {
    const offset = reset ? 0 : this.data.offset;
    const res = await api(query(path, { limit: PAGE_SIZE, offset }));
    if (!active()) return;
    const items = reset ? [] : this.data.items;
    const seen = new Set(items.map(item => item.id));
    this.setData({
      view: "records", total: res.total, offset: offset + res.batches.length,
      items: items.concat(res.batches.filter(b => !seen.has(b.id)).map(describe)),
    });
  },
  handleReachBottom() {
    if (this.data.view === "records" && this.data.offset < this.data.total) {
      return this.action(context => this.fetchRecords(context, false));
    }
  },
  openRecords() {
    if (!this.data.busy) openPage("points-batch", { view: "records" });
  },
  openDetail({ currentTarget }) {
    openPage("points-batch", { id: currentTarget.dataset.id });
  },
  openRecipients() {
    openPage("users", { batch: this.data.record.id });
  },
  back() {
    wx.navigateBack({ delta: 1 });
  },
});
