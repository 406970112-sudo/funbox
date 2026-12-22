const { toast } = require("../utils/admin");
const { move, numberValue } = require("./catalog");

module.exports = {
  startSort() {
    this.clearUndo();
    this.beforeSort = { search: this.data.search, scrollTarget: this.scrollY || 0 };
    this.paint({ mode: "sort", sortItems: this.data.items.slice(), drag: null }, true);
    this.title();
  },

  finishSort(apply = true) {
    const { items, sortItems } = this.data;
    this.cancelDrag();
    const changed = apply && items.some((p, i) => p.id !== sortItems[i].id);
    const patch = { ...this.beforeSort, mode: "browse", anchor: "", sortItems: [] };
    if (changed) {
      patch.items = sortItems.map((p, i) => ({ ...p, sortOrder: i + 1 }));
      this.commit(patch, "已调整道具顺序");
    } else this.paint(patch);
    this.title();
  },

  shift(id, step) {
    const { sortItems } = this.data;
    this.paint({ sortItems: move(sortItems, id, sortItems.findIndex(p => p.id === id) + step) });
  },

  openMove(id) {
    const { sortItems } = this.data;
    const index = sortItems.findIndex(p => p.id === id);
    if (index >= 0) this.setData({ sheet: "move", moving: sortItems[index], target: index + 1, warning: "" });
  },

  typeTarget({ detail }) {
    this.setData({ target: detail.value, warning: "" });
  },

  place() {
    const { moving, sortItems, target, search } = this.data;
    if (!moving || !this.canAct()) return;
    const position = numberValue({ min: 1, max: sortItems.length }, target);
    if (position === null) return this.setData({ warning: "请填写 1 至 " + sortItems.length + " 的整数" });
    this.paint({ sheet: "", keyboard: 0, warning: "", moving: null, sortItems: move(sortItems, moving.id, position - 1) });
    if (!search.trim()) this.jumpTo("position-" + position);
    toast("已移至第 " + position + " 位");
  },

  recordScroll({ detail }) {
    this.scrollY = detail.scrollTop;
  },

  dragStart({ currentTarget, touches }) {
    if (!this.canAct() || this.data.search.trim() || this.data.mode !== "sort") return;
    const { id, index } = currentTarget.dataset;
    const gesture = { id, index, y: touches[0].clientY };
    this.gesture = gesture;
    const query = wx.createSelectorQuery().in(this);
    query.select(".directory").boundingClientRect();
    query.select(".sort-row").boundingClientRect();
    query.exec(([box, row]) => {
      if (this.gesture !== gesture || !box || !row || !row.height) return;
      Object.assign(gesture, { box, height: row.height, origin: this.scrollY || 0 });
      this.setData({ drag: { id, to: index, offset: 0 } });
    });
  },

  dragMove({ touches }) {
    const g = this.gesture;
    if (!g || !g.height) return;
    const y = touches[0].clientY;
    const delta = y - g.y + (this.scrollY || 0) - g.origin;
    const to = Math.min(this.data.sortItems.length - 1, Math.max(0, g.index + Math.round(delta / g.height)));
    if (this.data.drag?.to !== to || Math.abs(delta - this.data.drag.offset) > 2) {
      this.setData({ drag: { id: g.id, to, offset: Math.round(delta) } });
    }
    const step = y < g.box.top + g.height ? -1 : y > g.box.bottom - 24 ? 1 : 0;
    if (step && !g.scrolling) {
      g.scrolling = true;
      this.setData({ anchor: "", scrollTarget: Math.max(0, (this.scrollY || 0) + step * 16) }, () => {
        g.scrolling = false;
      });
    }
  },

  dragEnd() {
    const { sortItems, drag } = this.data;
    this.gesture = null;
    if (drag) this.paint({ sortItems: move(sortItems, drag.id, drag.to), drag: null });
  },

  cancelDrag() {
    this.gesture = null;
    if (this.data.drag) this.setData({ drag: null });
  },

  onHide() {
    this.cancelDrag();
  },
};
