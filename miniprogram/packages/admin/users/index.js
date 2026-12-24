const { adminPage, query, openPage, userSummary, PAGE_SIZE, ROLE_LABELS, hasPermission, formatDate } = require("../utils/admin");

const filters = [{ id: "", label: "全部" }, ...Object.entries(ROLE_LABELS).map(([id, label]) => ({ id, label }))];

adminPage({
  templateKey: "admin.users",
  required: "users.read",
  data: { search: "", submitted: "", role: "", filters, items: [], offset: 0, total: 0, canManageGrants: false },
  async load(context) {
    const { batch } = this.pageOptions;
    const points = hasPermission(context.session, "users.points");
    if (batch) {
      if (!points) throw { statusCode: 403 };
      if (!/^[1-9]\d*$/.test(batch)) throw { code: "points_batch_missing" };
      const record = await context.api("/points-batches/" + batch);
      if (!context.active()) return;
      this.setData({ record: { ...record, date: formatDate(record.createdAt) } });
      wx.setNavigationBarTitle?.({ title: "到账用户" });
    }
    this.setData({ canManageGrants: !batch && context.session.owner, canBatch: !batch && points });
    return this.loadItems(context, true);
  },
  async loadItems({ api, active }, reset) {
    const offset = reset ? 0 : this.data.offset;
    const path = this.pageOptions.batch ? "/points-batches/" + this.pageOptions.batch + "/users" : "/users";
    const response = await api(query(path, { q: this.data.submitted, role: this.data.role, limit: PAGE_SIZE, offset }));
    if (!active()) return;
    const current = reset ? [] : this.data.items;
    const existing = new Set(current.map(({ id }) => id));
    this.setData({
      items: current.concat(response.users.filter(({ id }) => !existing.has(id)).map(userSummary)),
      total: response.total,
      offset: offset + response.users.length,
    });
  },
  editSearch({ detail }) {
    this.setData({ search: detail.value });
  },
  searchUsers() {
    this.setData({ submitted: this.data.search.trim() });
    return this.reload();
  },
  clearSearch() {
    this.setData({ search: "", submitted: "" });
    return this.reload();
  },
  chooseRole(event) {
    const role = event.currentTarget.dataset.role || "";
    if (this.data.role === role) return;
    this.setData({ role });
    return this.reload();
  },
  handleReachBottom() {
    this.loadMore();
  },
  loadMore() {
    if (this.data.offset < this.data.total) return this.action((context) => this.loadItems(context, false));
  },
  openUser(event) {
    const id = event.currentTarget.dataset.id;
    openPage("user", this.data.record ? { id, panel: "ledger" } : id);
  },
  openBatch() {
    if (this.data.ready && this.data.canBatch && !this.data.refreshing) {
      openPage("points-batch", this.data.submitted || this.data.role ? { filtered: 1 } : null);
    }
  },
  openGrants() {
    if (this.data.ready && this.session?.owner) openPage("grants");
  },
});
