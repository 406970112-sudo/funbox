// 与小程序工作台的分组、行样式和角标一致。主题计数仅展示已发布的结果。
window.renderBench = function renderBench(root, count, total) {
  const stats = [
    { label: "反馈处理中", value: 2, tone: "processing" },
    { label: "入口维护中", value: 1, tone: "pending" },
    { label: "已关闭入口", value: 4 },
  ];
  const groups = [
    ["日常运营", [
      { title: "反馈处理", icon: "workbench/feedback.png", badge: "3 条待处理", tone: "danger" },
      { title: "用户管理", icon: "workbench/users.png", badge: "1,286 人" },
      { title: "互动道具", icon: "table-props/admin-icon.png", badge: "84/96 已上架", skin: "workbench-props" },
      { title: "主题管理", icon: "points/bags.png", badge: `${count}/${total} 已上架`, skin: "workbench-bags", action: "open-admin" },
    ]],
    ["界面配置", [
      { title: "入口管理", icon: "workbench/features.png", badge: "42 个入口" },
      { title: "主题外观", icon: "workbench/theme.png", badge: "默认晴日", action: "appearance" },
      { title: "页面模板", icon: "workbench/templates.png" },
    ]],
    ["交易设置", [
      { title: "微信虚拟支付", icon: "icons/wechat.png", badge: "待验证", tone: "pending", skin: "workbench-wechat", action: "xpay" },
    ]],
  ];

  const chevron = '<span class="workbench-chevron" aria-hidden="true"></span>';
  function row({ title, icon, badge, tone = "muted", skin = "", action = "outside" }) {
    return `<button type="button" class="workbench-row" data-action="${action}" data-value="${title}">
      ${media(icon, ("workbench-icon " + skin).trim(), title[0])}
      <span class="workbench-content">
        <span class="workbench-row-title">${title}</span>
        ${badge ? `<span class="workbench-hint tone-${tone}">${badge}</span>` : ""}
        ${chevron}
      </span>
    </button>`;
  }

  root.innerHTML = `<div class="workbench">
    <div class="workbench-intro">
      <div class="workbench-heading"><span class="workbench-title">待办与提醒</span></div>
      <button type="button" class="workbench-person" data-action="identity" aria-label="负责人，查看账号 ID">
        ${media("avatars/cat.jpg", "workbench-avatar", "负")}
        负责人<span class="workbench-down" aria-hidden="true"></span>
      </button>
    </div>
    <div class="workbench-priority">
      <button type="button" class="workbench-banner" data-action="outside" data-value="反馈处理">
        <span class="workbench-waves" aria-hidden="true"></span>
        <span class="workbench-headline">
          <span class="workbench-main"><span class="workbench-number">3</span>条反馈待处理</span>
          <span class="workbench-action">去处理<span class="workbench-arrow" aria-hidden="true"></span></span>
        </span>
        <span class="workbench-art" aria-hidden="true">
          ${media("illustrations/feedback-entry.png", "workbench-illustration", "")}
          <span class="workbench-spark">✦</span><span class="workbench-spark workbench-spark--small">✦</span>
        </span>
      </button>
      <div class="workbench-stats">
        ${stats.map(({ label, value, tone = "normal" }) => `<button type="button" class="workbench-stat tone-${tone}" data-action="outside" data-value="${label}">
          <span class="workbench-value">${value}</span>
          <span class="workbench-key">${label}${chevron}</span>
        </button>`).join("")}
      </div>
    </div>
    ${groups.map(([title, items]) => `<div class="workbench-modules">
      <h3 class="workbench-group">${title}</h3>
      <div class="workbench-rows">${items.map(row).join("")}</div>
    </div>`).join("")}
  </div>`;
};
