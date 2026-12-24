const { confirm, toast } = require("../utils/admin");
const { CARDS, serverIds, makeEditor, updateEditor } = require("../../../utils/home-layout");

const layoutData = {
  homeLayout: null, layoutMode: false, layoutEditor: null, layoutDirty: false, layoutConflict: false,
  layoutFocus: null, focusSlot: -1, focusNote: "", layoutNotice: "", showHomeItems: false,
};

function notice(items, features) {
  const hidden = [], restricted = [];
  for (const item of items) {
    if (item.id === "party") continue;
    const feature = features.find(f => f.id === item.featureId);
    const placement = item.id === "giftLedger" ? "discover" : "home";
    if (!feature?.enabled || !feature.visiblePlacements.includes(placement)) hidden.push(item.title);
    else if (feature.audience !== "all" || feature.maintenance) restricted.push(item.title);
  }
  return [
    hidden.length ? hidden.join("、") + "的入口已关闭，需先开放对应位置才会显示。" : "",
    restricted.length ? restricted.join("、") + "仍按开放对象与维护设置展示。" : "",
  ].filter(Boolean).join("\n");
}

function focusState(editor, focus, slot) {
  const current = editor.items.find(item => item.id === focus.id);
  const target = editor.items.find(item => item.slot === slot);
  const blocked = !target && current && editor.count === 1;
  let focusNote = focus.battle ? "只调整首页卡片，输码加入和回桌不受影响。" : "仅调整首页卡片，其他位置保持不变。";
  if (blocked) focusNote = "至少保留一张卡片，可在布局设置中替换。";
  else if (!target && current) focusNote = "移出后按 " + (editor.count - 1) + " 张卡片重新排列。";
  else if (target && target.id !== focus.id) {
    focusNote = (current ? "将与" : "将替换") + target.position + "的「" + target.title + "」" + (current ? "互换位置。" : "。");
  }
  return { focusSlot: slot, focusNote, focusDisabled: !!blocked || slot === (current?.slot ?? -1) };
}

const layoutMethods = {
  loadHomeLayout(homeLayout, features) {
    const layoutMode = this.pageOptions?.layout === "1";
    const { layoutEditor: previous, layoutDirty, homeLayout: old } = this.data;
    const focused = layoutMode && !previous ? CARDS.find(item => item.featureId === this.pageOptions.focus) : this.data.layoutFocus;
    const retain = layoutMode && previous && (layoutDirty || focused);
    const editor = retain ? previous : makeEditor(serverIds(homeLayout));
    const layoutConflict = !!retain && (this.data.layoutConflict || old?.revision !== homeLayout?.revision);
    this.setData({
      layoutMode, homeLayout: homeLayout || null, layoutEditor: editor, layoutConflict,
      layoutFocus: focused || null, layoutNotice: notice(focused ? [focused] : editor.items, features),
      ...(focused && !previous ? focusState(editor, focused, editor.items.find(item => item.id === focused.id)?.slot ?? -1) : {}),
    });
  },

  toggleHomeItems() {
    this.setData({ showHomeItems: !this.data.showHomeItems });
  },

  changeLayout({ currentTarget }) {
    const { layoutEditor, layoutFocus, busy, refreshing, layoutConflict } = this.data;
    if (!layoutEditor || busy || refreshing || layoutConflict) return;
    const { action, value } = currentTarget.dataset;
    if (layoutFocus) {
      this.setData(focusState(layoutEditor, layoutFocus, Number(value)));
      return;
    }
    this.showLayout(updateEditor(layoutEditor, action, value));
  },

  showLayout(editor) {
    this.setData({
      layoutEditor: editor, layoutFocus: null,
      layoutDirty: editor.ids.join() !== serverIds(this.data.homeLayout).join(),
      layoutNotice: notice(editor.items, this.data.features),
    });
  },

  applyHomePosition() {
    const { layoutFocus, layoutEditor, focusSlot, focusDisabled, busy, layoutConflict } = this.data;
    if (!layoutFocus || focusDisabled || busy || layoutConflict) return;
    const current = layoutEditor.items.find(item => item.id === layoutFocus.id);
    const target = updateEditor(layoutEditor, "slot", focusSlot < 0 ? current.slot : focusSlot);
    const next = updateEditor(target, focusSlot < 0 ? "remove" : "pick", layoutFocus.id);
    this.showLayout(updateEditor(next, "slot", next.selected));
    toast("已应用到布局，保存后生效");
  },

  resetHomeLayout() {
    if (this.data.busy) return;
    this.setData({ layoutConflict: false, error: "" });
    this.showLayout(makeEditor(serverIds(this.data.homeLayout)));
  },

  saveHomeLayout() {
    const { layoutEditor, layoutDirty, homeLayout, layoutNotice, layoutConflict, refreshing } = this.data;
    if (!homeLayout || !layoutDirty || layoutConflict || refreshing) return;
    const summary = layoutEditor.items.map(item => item.position + "　" + item.title).join("\n");
    return this.action(async ({ api, active }) => {
      const message = [summary, layoutNotice, "未自定义首页的用户将使用此布局。"].filter(Boolean).join("\n\n");
      if (!await confirm("保存默认布局", message, "确认保存") || !active()) return;
      const data = { ids: layoutEditor.items.map(item => item.featureId), revision: homeLayout.revision };
      try {
        const response = await api("/home-layout", { method: "PUT", data });
        if (!active()) return;
        this.setData({ homeLayout: response.homeLayout, layoutDirty: false });
        toast("默认布局已保存");
      } catch (error) {
        if (error.statusCode !== 409 || !active()) throw error;
        const latest = await api("/features");
        if (active()) this.setData({ homeLayout: latest.homeLayout, features: latest.features, layoutConflict: true });
      }
    });
  },
};

module.exports = { layoutData, layoutMethods };
