const { compile, print } = require("./template-compiler");
const { validate, diff, pages, usesSections } = require("../../../utils/template-contract");

function pagesFor(session) {
  return pages.filter(page => session.owner || !page.ownerOnly);
}

const labels = {
  body: "权益馆内容", heading: "顶部标题",
  shareCard: "首页分享卡片", rulesHeader: "规则弹窗标题", inviteSuccess: "邀请成功条件",
  rewardRates: "积分奖励表", rewardNotes: "计分说明", shareAction: "分享按钮",
  member: "已登录", steps: "添加步骤", daily: "每日签到", store: "权益商城",
  identity: "个人信息", portrait: "头像", nickname: "昵称", account: "账号", footer: "页尾",
  appearance: "主题", motion: "动效", options: "偏好", example: "示例", summary: "概览", ranges: "时段",
  matches: "牌局", paging: "分页", welcome: "欢迎语", signIn: "登录", guest: "访客", brand: "品牌",
  documentTitle: "标题", chapters: "协议正文", intro: "介绍", form: "表单", status: "状态", submission: "提交内容",
  reply: "回复", entry: "入口", roomInfo: "房间信息", network: "同步状态", table: "牌桌", invite: "邀请",
  accept: "确认接手", round: "轮次", seats: "座位", play: "对局", roster: "格斗家选人", controls: "操作", filter: "筛选",
  records: "明细", direction: "收送类型", amount: "金额", fields: "填写信息", tip: "提示", timeline: "时间线",
  contact: "联系人", reason: "事由", date: "日期", memo: "备注", search: "搜索", create: "新建", directory: "目录",
  reasons: "事由列表", organizer: "发起人", attendance: "报名", category: "分类", message: "留言", help: "说明",
  operator: "管理员", modules: "管理模块", selector: "选择页面", sourceCode: "模板源码", preview: "预览",
  changes: "变更", history: "历史记录", filters: "筛选", results: "结果", membership: "会员", settings: "设置",
  current: "当前状态", choices: "选项", grant: "授权", tabsMenu: "分类栏", navigation: "导航", sources: "来源",
  recent: "最近使用", gallery: "图库", photo: "图片", background: "背景", details: "详情", tips: "提示",
  related: "相关内容", credits: "署名", stage: "编辑区", result: "生成结果", header: "页首", notebooks: "笔记列表",
  toolbar: "工具栏", warning: "提醒", content: "内容", format: "格式", context: "摘要", article: "正文", scope: "范围",
  browse: "浏览", privacy: "隐私", books: "笔记本", tools: "工具", adjustments: "调休", spotlight: "推荐",
  featured: "置顶日子", types: "日子类型", reminders: "提醒设置", extra: "其他设置", actions: "页面操作",
  calendar: "日历", holidays: "节假日", modes: "模式", activities: "活动",
  tabs: "标签栏", sound: "音乐与音效", market: "幕间商店",
};

// Never invoke live controls or load personal records from the editor.
function sectionPreview(block) {
  // Show the fixed amounts alongside the editable copy in both editors.
  if (block.type === "shareCard") return {
    label: labels.shareCard, texts: [block.title + " 2,100 " + block.unit, block.label], flags: "",
  };
  if (block.type === "rewardRates") return {
    label: labels.rewardRates,
    texts: [
      [block.friend, block.gain, block.limit].join(" · "),
      block.newUser + "（" + block.newDetail + "） · +100 分 / 人 · 2,000 分",
      block.oldUser + "（" + block.oldDetail + "） · +10 分 / 人 · 100 分",
    ],
    flags: "发分数值和上限由服务端控制",
  };
  const texts = [], flags = [];
  for (const [key, value] of Object.entries(block)) {
    if (["type", "density", "tone", "showBlock", "onTap"].includes(key)) continue;
    if (typeof value === "boolean") flags.push(key + (value ? " ✓" : " ×"));
    else texts.push(value);
  }
  const label = block.type === "table" && block.turn ? "棋局"
    : block.type === "result" && block.again ? "游戏结算" : labels[block.type] || block.type;
  return { label, texts, flags: flags.join(" · ") };
}

async function open(api, key, revision, history) {
  const { revisions, releases } = history || await api("/templates/" + key + "/revisions");
  const selected = revision ? revisions.find(r => r.revision === revision) : revisions[0];
  const live = revisions.find(r => r.revision === releases[0].revision);
  const image = selected.cover ? (await api("/template-assets/" + key + "/" + selected.cover)).data : "";
  return { key, revisions, releases, live, selected, image, source: print(selected.spec), cover: selected.cover, note: "" };
}

function inspect(view) {
  const { selected, source, cover, live, key } = view;
  const old = view.revisions[0].revision !== selected.revision;
  const dirty = print(selected.spec) !== source || cover !== selected.cover;
  try {
    const { spec, actions, contract } = validate(key, compile(source, key), !!cover);
    const compare = view.revisions.find(r => r.revision === view.compareId) || live;
    const changes = diff(compare, { spec, cover });
    return { dirty, old, spec, changes, actions, contract, error: "",
      canSave: !old && !!diff(selected, { spec, cover }).length,
      canPublish: compare.revision === live.revision && !old && !dirty && selected.revision !== live.revision };
  } catch (err) {
    return { dirty, old, error: err.message, changes: [], actions: [], canSave: false, canPublish: false };
  }
}

async function submit(api, view, operation) {
  const check = inspect(view);
  const { key, selected, note, cover } = view;
  const baseRevision = view.revisions[0].revision;
  const path = "/templates/" + key;
  if (operation === "save" && check.canSave) {
    return api(path + "/draft", { method: "PUT", data: { baseRevision, spec: check.spec, cover, note } });
  }
  if (operation === "publish" && check.canPublish) {
    return api("/template-releases", { method: "POST",
      data: { pageKey: key, revision: selected.revision, baseReleaseId: view.releases[0].releaseId } });
  }
  if (operation === "restore" && check.old && !check.dirty) {
    return api(path + "/restore", { method: "POST",
      data: { baseRevision, sourceRevision: selected.revision, reason: note || "恢复 V" + selected.revision } });
  }
  throw Error("请先检查版本和未保存的改动");
}

async function upload(api, key, image) {
  const result = await api("/template-assets/" + key + "/versions", { method: "POST", data: { data: image } });
  return { cover: result.digest, image };
}
module.exports = { pages, pagesFor, usesSections, sectionPreview, open, inspect, submit, upload };
