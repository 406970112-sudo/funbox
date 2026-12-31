const { navigateTo } = require("../../../utils/page-entry");
const { returnToTab } = require("../../../utils/tab-navigation");
const { API_BASE_URL } = require("../../../config/index");
const { getAccessToken } = require("../../../utils/auth");
const { request } = require("../../../utils/request");
const { trackTask, cancelTasks, resetView } = require("../../../utils/page-access");
const haptics = require("../../../utils/haptics");

const { motionClass } = require("../../../utils/ui-motion");

const PREFIX = "/mini-admin";
const API_ORIGIN = API_BASE_URL.replace(/\/api\/v1\/?$/, "");
const PERMISSIONS = [
  { id: "themes.manage", label: "主题管理", hint: "管理权益商城的主题上下架、积分价格和展示顺序，查看发布记录" },
  { id: "props.manage", label: "管理互动道具", hint: "配置游戏互动道具的上下架状态、解锁与消耗积分及限频参数" },
  { id: "payments.manage", label: "支付管理", hint: "可更换支付凭据、验证消息推送并开放收款，仅授权给可信管理员" },
  { id: "templates.edit", label: "编辑模板", hint: "预览、保存草稿和恢复历史版本" },
  { id: "templates.publish", label: "发布模板", hint: "复核并发布最新草稿" },
  { id: "users.read", label: "查看用户", hint: "检索账号与查看身份变更记录" },
  { id: "users.role", label: "调整会员", hint: "修改普通/VIP/SVIP 身份（自动包含查看用户）" },
  { id: "users.points", label: "积分管理", hint: "可向全体用户批量给分，查看其他账号的积分流水、充值或扣除积分（自动包含查看用户）" },
  { id: "feedback.manage", label: "处理反馈", hint: "查看反馈详情、截图并回复用户" },
  { id: "features.manage", label: "管理功能入口", hint: "控制入口、人群与维护开关，配置广告奖励，发布默认主题" },
];
const PAGE_SIZE = 20;
const ROLE_LABELS = { normal: "普通用户", vip: "VIP", svip: "SVIP", admin: "网页管理员" };
const ROLE_TONES = { normal: "muted", vip: "primary", svip: "svip", admin: "pending" };
const STATUS_LABELS = { pending: "待处理", processing: "处理中", resolved: "已处理" };
const PLACEMENT_LABELS = { home: "首页", discover: "发现", profile: "我的", recent: "最近使用", score: "记分页", points: "积分中心", "three-card": "好友牌桌", workbench: "管理工作台" };
const AUDIENCES = [
  { id: "all", label: "所有人" },
  { id: "signed_in", label: "已登录用户" },
  { id: "vip", label: "VIP 与 SVIP" },
  { id: "svip", label: "仅 SVIP" },
];
const AUDIENCE_LABELS = AUDIENCES.reduce((acc, item) => ({ ...acc, [item.id]: item.label }), {});
AUDIENCE_LABELS.mini_admin = "仅小程序管理员";
const ERRORS = {
  template_conflict: "有新版本或发布记录，请复制修改后重新加载。",
  template_invalid: "请检查模板或封面图片是否满足要求。",
  unauthorized: "登录状态已失效，请返回「我的」重新登录。",
  mini_admin_required: "当前账号没有此项管理权限。",
  admin_required: "当前账号没有此项管理权限。",
  user_not_found: "未找到这个账号，请核对完整的账号 ID。",
  feedback_not_found: "这条反馈已不存在。",
  feature_not_found: "这个功能入口已不存在。",
  revision_conflict: "入口设置已变更，请刷新后重新编辑。",
  feature_revision_conflict: "入口设置已变更，请刷新后重新编辑。",
  feature_changed: "入口设置已变更，请刷新后重新编辑。",
  theme_changed: "默认主题已变更，请刷新后重新保存。",
  theme_config_changed: "其他管理员已发布新版本，请刷新后重新编辑。",
  theme_config_invalid: "请检查主题目录、分组和积分价格。",
  points_topup_invalid: "请核对积分数量和备注，扣除时需填写原因。",
  points_topup_self: "不能管理自己的积分。",
  points_topup_conflict: "这笔调整的内容已变更，请核对积分流水。",
  points_batch_changed: "人数或日期已变化，请重新核对发放信息。",
  points_batch_repeated: "已有相同分值的发放记录，请核对后再决定是否发放。",
  points_batch_missing: "找不到这笔发放记录。",
  points_insufficient: "积分不足，请下拉刷新核对余额。",
  points_balance_changed: "余额已变化，请下拉刷新后重新确认。",
  role_changed: "该用户的身份已更新，请刷新后重试。",
  protected_admin_role: "该角色由网页后台管理。",
  owner_grant_protected: "负责人权限由服务器维护。",
  feedback_reply_invalid: "回复需填写 10～1000 个字符。",
  feedback_status_invalid: "反馈状态已变化，请刷新后重试。",
};

function query(path, fields) {
  const parts = Object.entries(fields)
    .filter(([, value]) => value !== "" && value != null)
    .map(([key, value]) => encodeURIComponent(key) + "=" + encodeURIComponent(value));
  return parts.length ? path + "?" + parts.join("&") : path;
}

function resource(path, id) {
  return path + "/" + encodeURIComponent(id);
}

function hasPermission(session, permission) {
  return Boolean(session && (session.owner || (Array.isArray(permission) ? permission.some(id => session.permissions.includes(id)) : session.permissions.includes(permission))));
}

function openPage(name, params) {
  const url = "/packages/admin/" + name + "/index";
  if (!params) {
    navigateTo(wx, { url });
    return;
  }
  const fields = typeof params === "string" ? { id: params } : params;
  navigateTo(wx, { url: query(url, fields) });
}

function confirm(title, content, confirmText = "确认", confirmColor = "#2d5bff") {
  return new Promise((resolve) => {
    wx.showModal({
      title,
      content,
      confirmText,
      confirmColor,
      success: ({ confirm: accepted }) => resolve(accepted),
      fail: () => resolve(false),
    });
  });
}

function toast(title, icon = "none") {
  if (typeof wx.showToast === "function") wx.showToast({ title, icon });
}

function copy(text, tip = "已复制") {
  if (!text) return;
  wx.setClipboardData({
    data: text,
    success: () => {
      if (haptics && haptics.tapLight) haptics.tapLight();
      if (tip) toast(tip);
    },
  });
}

function formatDate(input) {
  const date = new Date(input || "");
  if (Number.isNaN(date.getTime())) return "";
  const pad = (part) => String(part).padStart(2, "0");
  return date.getFullYear() + "-" + pad(date.getMonth() + 1) + "-" + pad(date.getDate())
    + " " + pad(date.getHours()) + ":" + pad(date.getMinutes());
}

function userSummary(user) {
  const name = user.displayName || "未命名用户";
  return {
    ...user,
    displayName: name,
    avatar: user.avatarUrl && (user.avatarUrl.startsWith("/") && !user.avatarUrl.startsWith("//")
      ? API_ORIGIN + user.avatarUrl : user.avatarUrl),
    avatarMark: Array.from(name)[0],
    accountLabel: user.accountType === "wechat" ? "微信注册" : user.wechatBound ? "已绑定微信" : "手机号注册",
    roleLabel: ROLE_LABELS[user.role] || user.role || "",
    roleTone: ROLE_TONES[user.role] || "muted",
    registration: formatDate(user.createdAt),
  };
}

function errorText(error) {
  if (error.code === "xpay_config" && error.response?.data?.detail) return error.response.data.detail;
  if (error.statusCode === 403) return "当前账号没有此项管理权限。";
  if (error.statusCode === 401) return ERRORS.unauthorized;
  if (error.isNetworkError) return "网络请求失败，请稍后重试。";
  if (error.statusCode === 409) return ERRORS[error.code] || "记录已变更，请刷新后重试。";
  return ERRORS[error.code] || error.displayMessage || "操作失败，请稍后重试。";
}

function isFeedbackImagePath(path) {
  return /^\/api\/v1\/mini-admin\/feedback\/[^/?#]+\/images\/[^/?#]+$/.test(path || "");
}

function downloadImage(path, token, onTask) {
  if (!isFeedbackImagePath(path)) {
    return Promise.reject({ displayMessage: "截图地址无效。" });
  }
  return new Promise((resolve, reject) => {
    const task = wx.downloadFile({
      url: API_ORIGIN + path,
      header: { Authorization: "Bearer " + token },
      success(result) {
        if (result.statusCode === 200 && result.tempFilePath) resolve(result.tempFilePath);
        else reject({ statusCode: result.statusCode, displayMessage: "截图下载失败，请稍后重试。" });
      },
      fail: () => reject({ displayMessage: "截图下载失败，请稍后重试。" }),
    });
    onTask?.(task);
  });
}

const { withTemplate } = require("../../../utils/template-host");

function sameGrants(previous, next) {
  return previous && previous.userId === (next.userId || "") &&
    previous.owner === Boolean(next.owner) &&
    previous.permissions.length === (next.permissions || []).length &&
    previous.permissions.every(permission => next.permissions.includes(permission));
}

function adminPage({ templateKey, required, ownerOnly, load, data, rememberView, ...page }) {
  const initial = { ready: false, denied: false, loading: true, refreshing: false, busy: false, error: "", ...data };
  let previousView;
  Page(withTemplate(templateKey, {
    ...page,
    data: initial,
    onLoad(options) {
      this.pageOptions = options || {};
      if (!previousView) return;
      const token = getAccessToken();
      if (token !== previousView.token || (this._entrySession && !sameGrants(previousView.session, this._entrySession))) {
        previousView = undefined;
        return;
      }
      this.token = token;
      this.session = previousView.session;
      this.setData({ ...previousView.data, ready: true, loading: false });
    },
    onShow() {
      const session = this._entrySession;
      this._entrySession = null;
      if (session && this.session && !sameGrants(this.session, session)) this.onAccessRevoked();
      const motion = motionClass();
      if (motion !== this.data.motionClass) this.setData({ motionClass: motion });
      return this.refresh({ silent: Boolean(this.data.ready), session });
    },
    onPullDownRefresh() {
      return this.refresh({ silent: Boolean(this.data.ready) }).finally(() => {
        if (typeof wx.stopPullDownRefresh === "function") wx.stopPullDownRefresh();
      });
    },
    onReachBottom() {
      if (this.data.ready && !this.data.busy && !this.data.refreshing && typeof this.handleReachBottom === "function") {
        this.handleReachBottom();
      }
    },
    onAccessRevoked(status) {
      this.revision = (this.revision || 0) + 1;
      cancelTasks(this);
      // A failed check always clears the visible data. A controller may keep
      // its own edits in memory until the same session is authorized again.
      if (status === "rechecking" && this.token && this.token === getAccessToken()) return;
      page.beforeAccessReset?.call(this, status, getAccessToken());
      previousView = undefined;
      this.token = "";
      this.session = this._imageCache = this.pendingAdjustment = this.history = null;
      this.base = this.audit = this.undo = null;
      this.draft = {};
      this._prefilled = false;
      resetView(this, initial);
    },
    onHide() {
      this.revision = (this.revision || 0) + 1;
      cancelTasks(this);
      if (this.data.busy) this.setData({ busy: false });
      if (page.onHide) page.onHide.call(this);
    },
    onUnload() {
      this.revision = (this.revision || 0) + 1;
      cancelTasks(this);
    },
    context(token) {
      const revision = this.revision;
      const active = () => revision === this.revision && token === getAccessToken() &&
        (!this._tplRuntime || this._tplRuntime.live());
      return {
        token, active,
        api: (path, options = {}) => {
          if (!active()) return Promise.reject(new Error("当前管理操作已失效"));
          return trackTask(this, onTask => request({ ...options, path: PREFIX + path, auth: true, bearerToken: token, onTask }));
        },
      };
    },
    block(error) {
      this.onAccessRevoked();
      this.setData({ denied: true, loading: false, refreshing: false, error });
    },
    async refresh(options = {}) {
      const token = getAccessToken();
      // A silent refresh must not invalidate a pending action before it releases busy.
      if (options.silent && token && this.token === token && this.data.busy) return;
      this.revision = (this.revision || 0) + 1;
      if (!token) {
        this.block(ERRORS.unauthorized);
        return;
      }
      const sameAccount = this.token === token;
      const keepVisible = Boolean(options.silent && sameAccount && this.data.ready);
      if (!sameAccount) {
        previousView = undefined;
        if (this.token) this.onAccessRevoked();
        else this.setData(initial);
      }
      this.token = token;
      if (keepVisible) {
        this.setData({ denied: false, refreshing: true, error: "" });
      } else {
        this.setData({ ready: false, denied: false, loading: true, refreshing: false, busy: false, error: "" });
      }
      const context = this.context(token);
      try {
        const response = options.session || await context.api("/session");
        if (!context.active()) return;
        const session = {
          owner: Boolean(response.owner),
          permissions: Array.isArray(response.permissions) ? response.permissions : [],
          userId: response.userId || "",
          displayName: response.displayName || "",
        };
        if ((!session.owner && !session.permissions.length) || (ownerOnly && !session.owner)
          || (required && !hasPermission(session, required))) {
          this.block("当前账号没有此项管理权限。");
          return;
        }
        this.session = session;
        await load.call(this, { ...context, session });
        if (context.active()) {
          this.setData({ ready: true, loading: false, refreshing: false });
          if (rememberView) {
            const view = Object.fromEntries(Object.keys(data).map(key => [key, this.data[key]]));
            previousView = { token, session, data: view };
          }
        }
      } catch (error) {
        if (!context.active()) return;
        if (error.statusCode === 401 || error.statusCode === 403) {
          this.block(errorText(error));
        } else {
          const message = errorText(error);
          this.setData({ error: message, loading: false, refreshing: false });
          if (keepVisible) toast(message);
        }
      }
    },
    async reload() {
      if (!this.data.ready || !this.session) return this.refresh();
      const token = getAccessToken();
      if (!token || token !== this.token) {
        this.block(ERRORS.unauthorized);
        return;
      }
      this.revision = (this.revision || 0) + 1;
      const context = this.context(token);
      this.setData({ refreshing: true, error: "" });
      try {
        await load.call(this, { ...context, session: this.session });
        if (context.active()) this.setData({ refreshing: false });
      } catch (error) {
        if (!context.active()) return;
        if (error.statusCode === 401 || error.statusCode === 403) {
          this.block(errorText(error));
        } else {
          const message = errorText(error);
          this.setData({ error: message, refreshing: false });
          toast(message);
        }
      }
    },
    async action(task) {
      if (!this.data.ready || this.data.busy) return;
      if (this._tplRuntime && !this._tplRuntime.live()) return;
      if (!this.token || this.token !== getAccessToken()) {
        this.block(ERRORS.unauthorized);
        return;
      }
      const context = this.context(this.token);
      this.setData({ busy: true, error: "" });
      try {
        await task(context);
      } catch (error) {
        if (!context.active()) return;
        if (error.statusCode === 401 || error.statusCode === 403) {
          this.block(errorText(error));
        } else {
          const message = errorText(error);
          if (haptics && haptics.notifyWarn) haptics.notifyWarn();
          this.setData({ error: message });
          toast(message);
        }
      } finally {
        if (context.active()) this.setData({ busy: false });
        else if (this.token === context.token && context.token !== getAccessToken()) this.block(ERRORS.unauthorized);
      }
    },
    backToProfile() {
      returnToTab("/pages/profile/index");
    },
  }));
}

module.exports = {
  adminPage, hasPermission, query, resource, openPage, confirm, toast, copy, formatDate,
  userSummary, downloadImage, isFeedbackImagePath, PAGE_SIZE, PERMISSIONS,
  ROLE_LABELS, ROLE_TONES, STATUS_LABELS, PLACEMENT_LABELS, AUDIENCES, AUDIENCE_LABELS,
};
