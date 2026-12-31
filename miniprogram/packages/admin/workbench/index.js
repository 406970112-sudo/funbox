const { navigateTo } = require("../../../utils/page-entry");
const { getStoredUser } = require("../../../utils/auth");
const { profileAvatar, handleAvatarError, initialOf } = require("../../../utils/profile-avatar");
const { THEME_LABELS, normalizeTheme } = require("../../../utils/theme");
const { configRequest, selectedVersion, versionOptions, versionFields } = require("../utils/feature-version");
const { adminPage, hasPermission, openPage, copy } = require("../utils/admin");

const OPERATIONS = "日常运营";
const SETTINGS = "界面配置";
const PAYMENTS = "交易设置";
const MODULES = [
  { id: "features", group: SETTINGS, title: "入口管理", description: "控制功能展示、人群与维护状态", permission: "features.manage" },
  { id: "theme", group: SETTINGS, title: "主题外观", description: "设置小程序面向用户的默认主题", permission: "features.manage" },
  { id: "templates", group: SETTINGS, title: "页面模板", description: "编辑、预览、发布和恢复历史版本", permission: ["templates.edit", "templates.publish"] },
  { id: "feedback", group: OPERATIONS, title: "反馈处理", description: "查看用户反馈、截图并回复", permission: "feedback.manage" },
  { id: "users", group: OPERATIONS, title: "用户管理", description: "查找账号", permission: "users.read" },
  { id: "props", group: OPERATIONS, title: "互动道具", description: "配置道具上下架、解锁与消耗积分", permission: "props.manage" },
  { id: "themes", group: OPERATIONS, title: "主题管理", description: "配置权益商城主题上下架、积分价格和展示顺序", permission: "themes.manage" },
  { id: "xpay", group: PAYMENTS, title: "微信虚拟支付", description: "配置支付凭据、消息推送和主题收款", permission: "payments.manage" },
];

// The summary service reads each count independently. An omitted count is unknown.
function feedbackTask({ pendingFeedback: pending, processingFeedback: processing }) {
  if (pending > 0) return { state: "pending", amount: pending, label: "条反馈待处理", action: "去处理" };
  if (processing > 0) return { state: "processing", amount: processing, label: "条反馈处理中", action: "继续跟进" };
  if (pending === 0 && processing === 0) return { state: "all", amount: "", label: "反馈已全部处理", action: "查看记录" };
  return null;
}

function buildModuleBadge(id, summary, task) {
  if (id === "props" && typeof summary.propsEnabledCount === "number" && typeof summary.propsTotalCount === "number") {
    return { badge: summary.propsEnabledCount + "/" + summary.propsTotalCount + " 已上架", badgeTone: "muted" };
  }
  if (id === "themes" && typeof summary.themesEnabledCount === "number" && typeof summary.themesTotalCount === "number") {
    return { badge: summary.themesEnabledCount + "/" + summary.themesTotalCount + " 已上架", badgeTone: "muted" };
  }
  if (id === "xpay" && summary.paymentState) {
    if (summary.paymentState === "active") {
      return { badge: summary.activeProducts + " 款收款中", badgeTone: "success" };
    }
    const labels = { setup: "待配置", verify: "待验证", paused: "未开放", unavailable: "暂不可用" };
    return { badge: labels[summary.paymentState] || "", badgeTone: summary.paymentState === "paused" ? "muted" : "pending" };
  }
  if (id === "feedback" && task) {
    if (task.state === "pending") return { badge: task.amount + " 条待处理", badgeTone: "danger" };
    if (task.state === "processing") return { badge: task.amount + " 条处理中", badgeTone: "processing" };
    return { badge: "暂无待办", badgeTone: "muted" };
  }
  if (id === "features" && typeof summary.featuresTotal === "number") {
    return { badge: summary.featuresTotal + " 个入口", badgeTone: "muted" };
  }
  if (id === "theme" && summary.defaultTheme) {
    return { badge: THEME_LABELS[normalizeTheme(summary.defaultTheme)], badgeTone: "muted" };
  }
  if (id === "users" && typeof summary.usersTotal === "number") {
    return { badge: String(summary.usersTotal).replace(/\B(?=(\d{3})+(?!\d))/g, ",") + " 人", badgeTone: "muted" };
  }
  return { badge: "", badgeTone: "" };
}

function buildQuickStats(allowed, summary, versionLabel) {
  const stats = [];
  function add(id, state, label, value, accent) {
    if (allowed.has(id) && typeof value === "number") {
      stats.push({ id, state, label, value, accent: value ? accent : "zero" });
    }
  }
  add("feedback", "processing", "反馈处理中", summary.processingFeedback, "processing");
  add("features", "maintenance", versionLabel + "维护中", summary.featuresMaintenance, "pending");
  add("features", "closed", versionLabel + "已关闭", summary.featuresDisabled, "normal");
  return stats;
}

adminPage({
  templateKey: "admin.workbench",
  rememberView: true,
  data: {
    modules: [], groups: [], task: null, quickStats: [], configVersion: "", versionLabel: "",
    owner: false, userId: "", displayName: "", initial: "", roleName: "",
    avatarUrl: "", avatarFallbackUrl: "", avatarPresetKey: "", identityOpen: false,
  },
  async load({ api, active, session }) {
    const allowed = MODULES.filter(module => hasPermission(session, module.permission));
    const { entries } = require("../../../utils/feature-entries").getFeatureEntriesSnapshot("workbench");
    if (hasPermission(session, "users.points") && [entries.pointsStats, entries.pointsAtelier].every(value => ["visible", "maintenance"].includes(value))) {
      allowed.push({ id: "atelier", group: OPERATIONS, title: "积分运营统计",
        description: "查看积分发放、消耗和兑换排行", permission: "users.points" });
    }
    const ids = new Set(allowed.map(module => module.id));
    const configVersion = ids.has("features") ? selectedVersion(session.userId) : "release";
    const { versionLabel } = versionFields(configVersion);
    if (this.data.configVersion !== configVersion) {
      this.setData({
        configVersion, versionLabel,
        modules: this.data.modules.map(item => item.id === "features" ? { ...item, badge: "" } : item),
        quickStats: this.data.quickStats.filter(item => item.id !== "features"),
      });
    }
    const summaryResponse = await configRequest(api, configVersion, "/summary").catch(error => {
      if (error.statusCode === 401 || error.statusCode === 403) throw error;
      return null;
    });
    if (!active()) return;
    const summary = summaryResponse?.summary;
    // A failed refresh may reuse only this account's still-authorized data.
    const previous = this.data.userId === session.userId ? this.data : null;
    const task = ids.has("feedback") ? (summary ? feedbackTask(summary) : previous?.task || null) : null;
    const modules = allowed.map((module) => ({
      ...module,
      ...(summary ? buildModuleBadge(module.id, summary, task) : previous?.modules.find(item => item.id === module.id)),
    }));
    const users = modules.find(module => module.id === "users");
    if (users) {
      users.description = session.owner ? "账号、会员、积分与管理员授权"
        : ["查找账号", hasPermission(session, "users.role") && "调整会员身份",
          hasPermission(session, "users.points") && "积分管理"].filter(Boolean).join("、");
    }
    const stored = getStoredUser();
    const user = session.userId && stored?.id === session.userId ? stored : null;
    const roleName = session.owner ? "负责人" : "运营人员";
    const displayName = session.displayName || user?.displayName || roleName;
    const view = {
      modules,
      groups: [OPERATIONS, SETTINGS, PAYMENTS].filter(group => modules.some(item => item.group === group)),
      task,
      quickStats: summary ? buildQuickStats(ids, summary, versionLabel)
        : (previous?.quickStats || []).filter(({ id }) => ids.has(id)),
      owner: session.owner,
      userId: session.userId,
      roleName, displayName, initial: initialOf(displayName),
      ...profileAvatar(user),
      identityOpen: false,
    };
    if (Object.keys(view).some(key => JSON.stringify(this.data[key]) !== JSON.stringify(view[key]))) this.setData(view);
  },
  openModule({ currentTarget: { dataset: { id, state } } }) {
    if (!this.data.ready || !this.data.modules.some(item => item.id === id)) return;
    if (id === "feedback" && ["pending", "processing", "all"].includes(state)) {
      return openPage(id, { status: state });
    }
    if (id === "atelier") {
      const { getFeatureEntriesSnapshot, canOpenFeatureEntry } = require("../../../utils/feature-entries");
      const { entries } = getFeatureEntriesSnapshot("workbench");
      if (canOpenFeatureEntry(entries.pointsStats) && canOpenFeatureEntry(entries.pointsAtelier)) {
        navigateTo(wx, { url: "/packages/atelier/index?view=stats&from=workbench" });
      }
      return;
    }
    if (id === "features") {
      const params = ["maintenance", "closed"].includes(state) ? { state } : {};
      return openPage(id, versionOptions(this.data.configVersion, params));
    }
    openPage(id);
  },
  handleAvatarError,
  showIdentity() {
    if (this.data.ready) this.setData({ identityOpen: true });
  },
  closeIdentity() {
    if (this.data.identityOpen) this.setData({ identityOpen: false });
  },
  onHide() {
    this.closeIdentity();
  },
  stopPropagation() {},
  copyMyId() {
    if (!this.data.ready) return;
    this.closeIdentity();
    if (this.data.userId) copy(this.data.userId, "已复制我的账号 ID");
    else this.openProfileSettings();
  },
  openProfileSettings() {
    if (this.data.ready) navigateTo(wx, { url: "/pages/profile-settings/index" });
  },
});
