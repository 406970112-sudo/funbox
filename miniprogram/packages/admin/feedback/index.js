const { adminPage, query, openPage, formatDate, PAGE_SIZE, STATUS_LABELS } = require("../utils/admin");

const filters = [
  { id: "pending", label: "待处理" },
  { id: "processing", label: "处理中" },
  { id: "resolved", label: "已处理" },
  { id: "", label: "全部" },
];
const emptyResults = { items: [], offset: 0, total: 0, countLabel: "" };

function feedbackView(item) {
  const headline = item.title || item.description || "用户反馈";
  const desc = String(item.description || "").replace(/\s+/g, " ").trim();
  const excerpt = desc && desc !== headline ? desc : "";
  return {
    ...item,
    statusLabel: STATUS_LABELS[item.status] || item.status,
    headline,
    excerpt,
    imageCount: Array.isArray(item.images) ? item.images.length : 0,
    author: item.user && item.user.displayName ? item.user.displayName : "用户",
    timestamp: formatDate(item.createdAt),
  };
}

adminPage({
  templateKey: "admin.feedback",
  required: "feedback.manage",
  data: { ...emptyResults, status: "pending", search: "", submitted: "", filters },
  load(context) {
    if (!this.data.ready) {
      const initial = filters.find(({ id }) => (id || "all") === this.pageOptions?.status);
      if (initial) this.setData({ status: initial.id });
    }
    return this.loadItems(context, true);
  },
  async loadItems({ api, active }, reset) {
    const offset = reset ? 0 : this.data.offset;
    const { items, total } = await api(query("/feedback", {
      status: this.data.status,
      q: this.data.submitted,
      limit: PAGE_SIZE,
      offset,
    }));
    if (!active()) return;
    const current = reset ? [] : this.data.items;
    const existing = new Set(current.map(({ id }) => id));
    this.setData({
      items: current.concat(items.filter(({ id }) => !existing.has(id)).map(feedbackView)),
      total,
      countLabel: this.data.submitted ? "搜索结果" : STATUS_LABELS[this.data.status] || "全部",
      offset: offset + items.length,
    });
  },
  editSearch({ detail }) {
    this.setData({ search: detail.value });
  },
  applyQuery({ status = this.data.status, submitted = this.data.submitted, search = this.data.search }) {
    // Keep the last valid list on retry only if it belongs to the same query.
    const changed = status !== this.data.status || submitted !== this.data.submitted;
    this.setData({ status, submitted, search, ...(changed ? emptyResults : {}) });
    return this.reload();
  },
  searchFeedback() {
    return this.applyQuery({ submitted: this.data.search.trim() });
  },
  clearSearch() {
    return this.applyQuery({ search: "", submitted: "" });
  },
  chooseStatus(event) {
    const status = event.currentTarget.dataset.status || "";
    if (this.data.status === status && !this.data.error) return;
    return this.applyQuery({ status });
  },
  handleReachBottom() {
    this.loadMore();
  },
  loadMore() {
    if (this.data.offset < this.data.total) return this.action((context) => this.loadItems(context, false));
  },
  openFeedback(event) {
    openPage("feedback-detail", event.currentTarget.dataset.id);
  },
});
