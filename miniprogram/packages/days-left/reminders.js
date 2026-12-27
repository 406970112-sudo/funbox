const D = require("./dates");
const M = require("./model");
const { toast } = require("./page");

function optionList(values, picked, unit) {
  return [...new Set([...values, ...picked])].sort((a,b) => a-b).map(value => ({
    value, selected: picked.includes(value),
    label: unit ? value + " 天" : value ? "提前 " + value + " 天" : "当天",
  }));
}
module.exports = {
  openReminder(event) {
    const { id, date } = event.currentTarget.dataset;
    const item = this.draft || this.record(id);
    if (!item || item.done) return;
    const up = item.type === "up";
    const e = { ...item, offsets: [...item.offsets], milestones: [...item.milestones] };
    if (this.draft) e.date = M.due(e, this.original);
    if (date && M.annual(e)) e.date = date;
    if (e.type === "birthday" && !e.title.endsWith("生日")) e.title += "生日";
    this.reminderDraft = e;
    this.reminderRevision = this.days.state.revision;
    const enabled = up || e.offsets.length > 0 || !!this.draft;
    if (!up && !e.offsets.length) e.offsets = [...(this.savedOffsets || [0])];
    this.setData({ sheet: "reminder", enabled, customDays: "", isMile: up, isYear: M.annual(e) });
    this.paintReminder();
  },
  paintReminder() {
    const e = this.reminderDraft;
    const up = e.type === "up", year = M.annual(e);
    const offsets = up ? e.milestones : e.offsets;
    const options = up ? optionList([100,365,520,1000,1314,2000,3000,5000,10000], offsets, true)
      .filter(v => v.value >= M.elapsed(e)) : optionList([0,1,3,7,14,30,...(["id","bill"].includes(e.type) ? [90] : [])], offsets);
    const items = M.plans(e).map(plan => ({
      ...plan, display: D.full(plan.date) + "（" + D.week(plan.date) + "）",
      summary: up ? e.time + " 提醒" : plan.times.map(t => t === plan.date ? "当天" : D.md(t)).join("、") + " 提醒",
    }));
    this.setData({
      reminderTitle: up ? "纪念日提醒" : year ? "每年提醒" : "设置提醒",
      reminderItem: { title: e.title || M.types[e.type], type: e.type, time: e.time,
        rule: up ? D.full(e.base) + " 起 · 已过 " + M.elapsed(e) + " 天" : year ? M.ruleTitle(e) : D.full(e.date) },
      options, count: offsets.length, plans: items, ruleHint: year ? D.rule(e) : "",
    });
  },
  switchReminder({ detail }) {
    this.setData({ enabled: detail.value });
    if (detail.value && !this.reminderDraft.offsets.length) this.reminderDraft.offsets = [0];
    this.paintReminder();
  },
  selectOffset({ currentTarget }) {
    const n = +currentTarget.dataset.value;
    const e = this.reminderDraft, up = this.data.isMile;
    const list = up ? e.milestones : e.offsets;
    if (list.includes(n)) list.splice(list.indexOf(n), 1);
    else if (list.length >= (up ? 32 : 10)) return toast("已达到提醒数量上限");
    else list.push(n);
    list.sort((a,b) => up ? a - b : b - a);
    this.paintReminder();
  },
  inputDays({ detail }) { this.setData({ customDays: detail.value }); },
  addDays() {
    const n = +this.data.customDays, e = this.reminderDraft;
    if (!Number.isInteger(n) || n <= 0 || n > 99999) return toast("请输入 1 到 99999 的整数");
    if (n < M.elapsed(e)) return toast("这个纪念日已经过去了");
    if (e.milestones.includes(n)) return toast("已经选中这一天");
    this.selectOffset({ currentTarget: { dataset: { value:n } } });
    this.setData({ customDays:"" });
  },
  chooseTime({ detail }) { this.reminderDraft.time = detail.value; this.paintReminder(); },
  previewPlan({ currentTarget }) {
    const plan = this.data.plans[currentTarget.dataset.index], e = this.reminderDraft;
    wx.showModal({ title: "提醒预览", showCancel: false,
      content: e.title + " · " + plan.display + "\n" + plan.times.map(t => {
        const n = D.diff(plan.date, t);
        return D.full(t) + " " + e.time + "　" + (n ? "提前 " + n + " 天" : plan.label || "当天");
      }).join("\n") });
  },
  applyReminder() {
    const e = this.reminderDraft;
    if (this.data.enabled && !this.data.isMile && !e.offsets.length) return;
    const patch = { time: e.time, offsets: this.data.enabled ? e.offsets : [], milestones: e.milestones };
    if (this.draft) {
      this.setData({ sheet: "" });
      if (e.offsets.length) this.savedOffsets = e.offsets;
      return this.change(patch);
    }
    // A future calendar preview changes the reminder rule, never the occurrence.
    const record = this.record(e.id);
    if (!record || this.reminderRevision !== this.days.state.revision) {
      this.closeSheet();
      return toast("记录已变化，请重新设置");
    }
    this.saveChange({ record: { ...record, ...patch } });
  },
};
