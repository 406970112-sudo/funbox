const { adminPage, confirm, toast, formatDate } = require("../utils/admin");
const { THEME_LABELS, normalizeTheme, setServerThemeCache } = require("../../../utils/theme");
const haptics = require("../../../utils/haptics");

const THEME_OPTIONS = [
  {
    id: "default",
    title: "默认晴日（现原版）",
    desc: "保持当前清爽原版界面与配色，无飘雪与积雪装饰",
  },
  {
    id: "winter",
    title: "冬日初雪（亮色冰蓝）",
    desc: "冰雾蓝画布、三层轻柔飘雪、全部卡片与底部 TabBar 堆积薄雪",
  },
  {
    id: "new-year",
    title: "喜羊迎春（新年）",
    desc: "朱红暖金、探头小羊、梅花与金箔飘落，页头绽放烟花",
  },
];

adminPage({
  templateKey: "admin.theme",
  required: "features.manage",
  data: {
    theme: { defaultTheme: "default", revision: 0 },
    draft: "default",
    options: THEME_OPTIONS,
    currentLabel: THEME_LABELS.default,
    updatedText: "尚未自定义，当前使用系统初始默认主题",
    changed: false,
  },

  async load({ api, active }) {
    const response = await api("/theme");
    if (!active()) return;
    const theme = response && response.theme ? response.theme : { defaultTheme: "default", revision: 0 };
    if (typeof setServerThemeCache === "function") setServerThemeCache(theme);
    this.applyTheme(theme);
  },

  applyTheme(theme) {
    const normalized = {
      defaultTheme: normalizeTheme(theme && theme.defaultTheme),
      revision: Number.isInteger(theme && theme.revision) ? theme.revision : 0,
      updatedBy: (theme && theme.updatedBy) || "",
      updatedAt: (theme && theme.updatedAt) || "",
    };
    const formattedDate = normalized.updatedAt ? formatDate(normalized.updatedAt) : "";
    this.setData({
      theme: normalized,
      draft: normalized.defaultTheme,
      currentLabel: THEME_LABELS[normalized.defaultTheme] || THEME_LABELS.default,
      updatedText: formattedDate ? `最近更新：${formattedDate}` : "尚未自定义，当前使用系统初始默认主题",
      changed: false,
    });
  },

  selectTheme(event) {
    if (!this.data.ready || this.data.busy) return;
    const id = event.currentTarget.dataset.id;
    if (!THEME_OPTIONS.some(item => item.id === id) || id === this.data.draft) return;
    if (haptics && haptics.tapLight) haptics.tapLight();
    this.setData({
      draft: id,
      changed: id !== this.data.theme.defaultTheme,
    });
  },

  resetDraft() {
    if (!this.data.ready || this.data.busy) return;
    this.setData({
      draft: this.data.theme.defaultTheme,
      changed: false,
      error: "",
    });
    toast("已还原修改");
  },

  publish() {
    if (!this.data.changed) return;
    const { theme, draft } = this.data;
    const nextLabel = THEME_LABELS[draft] || draft;
    return this.action(async ({ api, active }) => {
      const accepted = await confirm(
        "发布默认主题",
        `将小程序默认展示主题切换为「${nextLabel}」。未手动指定主题的用户将自动切换。`,
        "发布"
      );
      if (!accepted || !active()) return;
      const response = await api("/theme", {
        method: "PUT",
        data: { defaultTheme: draft, revision: theme.revision },
      });
      if (!active()) return;
      const saved = response && response.theme ? response.theme : { defaultTheme: draft, revision: theme.revision + 1 };
      if (typeof setServerThemeCache === "function") setServerThemeCache(saved);
      this.applyTheme(saved);
      if (haptics && haptics.notifySuccess) haptics.notifySuccess();
      toast("默认主题已发布");
    });
  },
});
