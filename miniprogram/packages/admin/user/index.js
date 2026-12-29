const {
  adminPage,
  resource,
  query,
  openPage,
  confirm,
  toast,
  copy,
  formatDate,
  userSummary,
  hasPermission,
  PAGE_SIZE,
  ROLE_LABELS,
} = require("../utils/admin");

const { THEME_LABELS } = require("../../../utils/theme");

const roles = ["normal", "vip", "svip"].map((id) => ({ id, label: ROLE_LABELS[id] }));
const QUICK_REASONS = ["活动赠送", "内测体验", "客诉补偿", "到期调整"];

const ledgerFilters = [
  { id: "", label: "全部" }, { id: "income", label: "收入" },
  { id: "expense", label: "支出" }, { id: "admin", label: "管理员调整" },
];
const emptyDraft = { amount: "", amountError: "", pointsReason: "", hasReason: false };

function ledgerEntry(entry) {
  const label = entry.propKind ? require("../../../utils/table-props").ledger(entry) : entry.source === "admin" ? (entry.delta < 0 ? "管理员扣除" : "管理员充值")
    : entry.source === "match-three-card" ? "炸金花积分赛" : entry.source === "match-holdem" ? "德州扑克积分赛"
    : entry.source === "match-sichuan" ? "四川麻将积分赛"
    : entry.source === "match-sangong" ? "比三公积分赛"
    : entry.source === "match-joker" ? "小丑牌积分赛"
    : entry.source === "task" ? entry.taskLabel || "积分任务"
    : entry.source === "share-new" ? "邀请新用户"
    : entry.source === "share-existing" ? "邀请老用户"
    : entry.source === "rewarded-ad" ? "看广告领积分"
    : entry.source === "add-guide" ? "添加到「我的小程序」"
    : entry.theme ? "兑换 · " + (THEME_LABELS[entry.theme] || entry.theme) : "每日签到奖励";
  return { ...entry, label, date: formatDate(entry.createdAt) };
}

function amountError(value, deduct, balance) {
  if (!/^[1-9]\d{0,6}$/.test(value) || Number(value) > 1000000) return "请输入 1～1000000 之间的整数";
  return deduct && Number(value) > balance ? "扣除数量不能超过当前余额" : "";
}

function changeView(change) {
  return {
    ...change,
    transition: (ROLE_LABELS[change.fromRole] || change.fromRole) + " → " + (ROLE_LABELS[change.toRole] || change.toRole),
    date: formatDate(change.createdAt),
  };
}

adminPage({
  templateKey: "admin.user",
  required: "users.read",
  data: {
    user: null,
    canEdit: false,
    canManageGrants: false,
    canManagePoints: false,
    points: null,
    pointsPanel: "",
    deduct: false,
    ...emptyDraft,
    adjusting: false,
    ledgerFilters,
    ledgerFilter: "",
    ledger: null,
    ledgerPages: [0],
    loadingLedger: false,
    roles,
    quickReasons: QUICK_REASONS,
    selectedRole: "",
    reason: "",
    reasonLength: 0,
    reasonError: "",
    changes: [],
    offset: 0,
    total: 0,
  },
  async load({ api, active, session }) {
    if (!this.pageOptions.id) throw { code: "user_not_found" };
    const path = resource("/users", this.pageOptions.id);
    const canManagePoints = hasPermission(session, "users.points") && session.userId !== this.pageOptions.id;
    if (!canManagePoints && this.data.canManagePoints) {
      this.setData({ canManagePoints: false, points: null, ledger: null, ...emptyDraft, pointsPanel: "", deduct: false });
    }
    const [account, history, points] = await Promise.all([
      api(path),
      api(query(path + "/role-changes", { offset: 0, limit: PAGE_SIZE })),
      canManagePoints ? api(path + "/points").catch(error => {
        if (error.statusCode === 401 || error.statusCode === 403) throw error;
        return null;
      }) : null,
    ]);
    if (!active()) return;
    this.applyUser(account.user, session);
    if (points && !this.data.ready && this.pageOptions.panel === "ledger") {
      this.setData({ pointsPanel: "ledger" });
    }
    this.setData({ canManagePoints, points, ledger: null, ledgerPages: [0],
      amountError: this.data.amount && points ? amountError(this.data.amount, this.data.deduct, points.balance) : "",
    });
    this.applyChanges(history, []);
    if (points && this.data.pointsPanel === "ledger") {
      await this.fetchLedger({ api, active }, this.data.ledgerFilter, [0]);
    }
  },
  applyUser(user, session) {
    this.setData({
      user: userSummary(user),
      canEdit: user.role !== "admin" && hasPermission(session, "users.role"),
      canManageGrants: Boolean(session && session.owner),
      selectedRole: user.role,
      reason: "",
      reasonLength: 0,
      reasonError: "",
    });
  },
  applyChanges(response, current, offset = 0) {
    const existing = new Set(current.map(({ id }) => id));
    this.setData({
      changes: current.concat(response.changes.filter(({ id }) => !existing.has(id)).map(changeView)),
      total: response.total,
      offset: offset + response.changes.length,
    });
  },
  handleReachBottom() {
    this.loadMore();
  },
  loadMore() {
    const { user, offset, total, changes } = this.data;
    if (!user || offset >= total) return;
    return this.action(async ({ api, active }) => {
      const response = await api(query(resource("/users", user.id) + "/role-changes", { offset, limit: PAGE_SIZE }));
      if (active()) this.applyChanges(response, changes, offset);
    });
  },
  copyId() {
    copy(this.data.user && this.data.user.id, "已复制账号 ID");
  },
  openGrants() {
    if (this.data.canManageGrants && this.data.user) {
      openPage("grants", { userId: this.data.user.id });
    }
  },
  togglePoints({ currentTarget }) {
    const { canManagePoints, points, pointsPanel, busy, refreshing } = this.data;
    if (!canManagePoints || !points || busy || refreshing) return;
    const panel = currentTarget.dataset.panel;
    const next = panel === pointsPanel ? "" : panel;
    this.setData({ pointsPanel: next, ledger: null, error: "" });
    if (next === "ledger") return this.loadLedger("", [0]);
  },
  filterLedger({ currentTarget }) {
    return this.loadLedger(currentTarget.dataset.filter, [0]);
  },
  turnLedger({ currentTarget }) {
    const { ledger, ledgerPages } = this.data;
    if (!ledger) return;
    if (currentTarget.dataset.step === "prev") {
      if (ledgerPages.length > 1) return this.loadLedger(this.data.ledgerFilter, ledgerPages.slice(0, -1));
    } else if (ledger.hasMore) {
      return this.loadLedger(this.data.ledgerFilter, ledgerPages.concat(ledger.entries[ledger.entries.length - 1].id));
    }
  },
  loadLedger(filter, pages) {
    if (!this.data.canManagePoints || this.data.pointsPanel !== "ledger" || this.data.refreshing) return;
    return this.action(context => this.fetchLedger(context, filter, pages));
  },
  async fetchLedger({ api, active }, filter, pages) {
    const paging = this.data.ledger && this.data.ledgerPages.length !== pages.length && filter === this.data.ledgerFilter;
    this.setData({ loadingLedger: true, ledgerFilter: filter, ledgerPages: pages, ledger: paging ? this.data.ledger : null });
    try {
      const path = resource("/users", this.data.user.id) + "/points/ledger";
      const result = await api(query(path, { filter, before: pages[pages.length - 1], limit: 5 }));
      if (!active()) return;
      const { amount, deduct } = this.data;
      this.setData({
        points: { balance: result.balance },
        amountError: amount ? amountError(amount, deduct, result.balance) : "",
        ledger: { entries: result.entries.map(ledgerEntry), hasMore: result.hasMore },
      }, () => {
        if (paging && active() && typeof wx.pageScrollTo === "function") {
          wx.pageScrollTo({ selector: "#points-panel", duration: 160 });
        }
      });
    } catch (error) {
      if (error.statusCode === 401 || error.statusCode === 403) throw error;
      if (active()) this.setData({ ledger: null });
    } finally {
      if (active()) this.setData({ loadingLedger: false });
    }
  },
  retryLedger() {
    return this.loadLedger(this.data.ledgerFilter, this.data.ledgerPages);
  },
  chooseDirection({ currentTarget }) {
    const deduct = currentTarget.dataset.direction === "deduct";
    if (this.data.busy || this.data.refreshing || deduct === this.data.deduct) return;
    this.setData({ deduct, ...emptyDraft, error: "" });
  },
  editAmount({ detail }) {
    if (!this.data.points) return;
    const amount = String(detail.value).trim();
    this.setData({ amount, amountError: amount ? amountError(amount, this.data.deduct, this.data.points.balance) : "" });
  },
  editPointsReason({ detail }) {
    this.setData({ pointsReason: detail.value, hasReason: !!detail.value.trim() });
  },
  adjustPoints() {
    const { user, canManagePoints, points, amount, pointsReason, refreshing, deduct, pointsPanel } = this.data;
    if (!user || !canManagePoints || !points || refreshing || pointsPanel !== "adjust") return;
    const error = amountError(amount, deduct, points.balance);
    if (error) {
      this.setData({ amountError: error });
      return;
    }
    const reason = pointsReason.trim();
    if (deduct && !reason) return toast("请填写扣除原因");
    if (Array.from(reason).length > 100) return toast("原因或备注最多 100 字");
    return this.action(async ({ api, active }) => {
      const verb = deduct ? "扣除" : "充值";
      const after = points.balance + (deduct ? -Number(amount) : Number(amount));
      const content = "「" + user.displayName + "」" + verb + " " + amount + " 积分\n账号 ID：" + user.id
        + "\n余额：" + points.balance + " → " + after + (deduct ? "\n原因：" + reason : "");
      if (!await confirm("确认" + verb + "积分", content, verb, deduct ? "#c74d38" : undefined) || !active()) return;
      const body = { amount: Number(amount), reason };
      if (deduct) body.operation = "deduct";
      // Retrying after an ambiguous response must not apply the same change twice.
      const key = JSON.stringify([this.session.userId, user.id, body]);
      if (this.pendingAdjustment?.key !== key) {
        this.pendingAdjustment = { key, requestId: Date.now().toString(36) + "-" + Math.random().toString(36).slice(2) };
      }
      if (deduct) body.expectedBalance = points.balance;
      this.setData({ adjusting: true });
      try {
        const result = await api(resource("/users", user.id) + "/points", {
          method: "POST", data: { ...body, requestId: this.pendingAdjustment.requestId },
        });
        if (!active()) return;
        this.pendingAdjustment = null;
        this.setData({ points: result, ...emptyDraft, pointsPanel: "", deduct: false });
        toast("已" + verb + " " + amount + " 积分");
      } finally {
        if (active()) this.setData({ adjusting: false });
      }
    });
  },
  chooseRole(event) {
    const { role } = event.currentTarget.dataset;
    if (this.data.canEdit && !this.data.busy && ROLE_LABELS[role] && role !== "admin") {
      this.setData({ selectedRole: role, reasonError: "" });
    }
  },
  editReason({ detail }) {
    const value = detail.value || "";
    this.setData({ reason: value, reasonLength: Array.from(value.trim()).length, reasonError: "" });
  },
  useQuickReason(event) {
    const text = event.currentTarget.dataset.text || "";
    if (!text || this.data.busy) return;
    this.setData({ reason: text, reasonLength: Array.from(text).length, reasonError: "" });
  },
  saveRole() {
    const { user, canEdit, selectedRole, reason } = this.data;
    if (!canEdit || !user || user.role === selectedRole) return;
    if (Array.from(reason.trim()).length > 100) {
      const msg = "调整原因最多 100 个字符。";
      this.setData({ error: msg, reasonError: msg });
      toast(msg);
      return;
    }
    return this.action(async ({ api, active }) => {
      const content = "将「" + user.displayName + "」从" + user.roleLabel + "调整为" + ROLE_LABELS[selectedRole] + "。";
      if (!await confirm("调整会员身份", content, "调整") || !active()) return;
      const path = resource("/users", user.id);
      const response = await api(path + "/role", {
        method: "PUT", data: { expectedRole: user.role, role: selectedRole, reason: reason.trim() },
      });
      if (!active()) return;
      this.applyUser(response.user, this.session);
      toast("会员身份已更新");
      const history = await api(query(path + "/role-changes", { offset: 0, limit: PAGE_SIZE }));
      if (active()) this.applyChanges(history, []);
    });
  },
});
