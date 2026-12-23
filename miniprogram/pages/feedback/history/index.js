const { navigateTo } = require("../../../utils/page-entry");
const { getAccessToken } = require("../../../utils/auth");
const { motionClass } = require("../../../utils/ui-motion");
const { getFeedbackErrorMessage } = require("../../../utils/feedback-api");
const { createRuntime, initial } = require("../../../utils/template-runtime");
const { buildRecord, redirectToFeedbackLogin } = require("../records");

const PAGE_SIZE = 20;
const HISTORY_PATH = "/pages/feedback/history/index";
const EMPTY_PAGE = { items: [], unreadCount: 0, page: 1, totalPages: 1, loading: false, errorMessage: "" };

Page({
  data: { ...initial, ...EMPTY_PAGE, motionClass: "" },

  onShow() {
    this.setData({ motionClass: motionClass() });
    return this.retryTemplate();
  },
  retryTemplate() {
    const token = getAccessToken();
    if (token !== this.sessionToken) this.requestedPage = 1;
    this.sessionToken = token;
    if (!this.runtime) this.runtime = createRuntime(this, "feedback.history", "profile", {
      reset: () => EMPTY_PAGE,
      load: () => this.loadPage(this.requestedPage || 1),
      expired: () => this.redirectToLogin(),
    });
    return this.runtime.show();
  },
  onPullDownRefresh() {
    return Promise.resolve(this.retryTemplate()).finally(() => wx.stopPullDownRefresh());
  },
  onHide() { if (this.runtime) this.runtime.hide(); },
  onUnload() { this.onHide(); },
  redirectToLogin() {
    this.onHide();
    this.setData(EMPTY_PAGE);
    redirectToFeedbackLogin(this, HISTORY_PATH);
  },
  async loadPage(page) {
    if (!this.runtime.live() || this.data.loading) return;
    this.requestedPage = page;
    this.setData({ loading: true, errorMessage: "" });
    try {
      const result = await this.runtime.items("&limit=" + PAGE_SIZE + "&offset=" + (page - 1) * PAGE_SIZE);
      if (!result || !this.runtime.live()) return;
      const totalPages = Math.max(1, Math.ceil((Number(result.total) || 0) / PAGE_SIZE));
      if (page > totalPages) {
        this.setData({ loading: false });
        return this.loadPage(totalPages);
      }
      const items = (result.items || []).map(buildRecord).filter(Boolean)
        .map(({ id, title, status, statusLabel, submittedAt, unread }) => ({ id, title, status, statusLabel, submittedAt, unread }));
      this.setData({ items, unreadCount: Number(result.unreadCount) || 0, page, totalPages, loading: false });
    } catch (error) {
      if (this.runtime.live()) this.setData({ errorMessage: getFeedbackErrorMessage(error), loading: false });
    }
  },
  retryLoad() { return this.loadPage(this.requestedPage || this.data.page); },
  previousPage(event) {
    if (event.currentTarget.dataset.action === "page.prev" && this.data.page > 1) return this.loadPage(this.data.page - 1);
  },
  nextPage(event) {
    if (event.currentTarget.dataset.action === "page.next" && this.data.page < this.data.totalPages) return this.loadPage(this.data.page + 1);
  },
  openFeedback(event) {
    const { id, action } = event.currentTarget.dataset;
    if (!this.runtime.live() || action !== "feedback.openDetail" || !this.data.items.some(row => row.id === id)) return;
    navigateTo(wx, { url: `/pages/feedback/detail/index?id=${encodeURIComponent(id)}` });
  },
});
