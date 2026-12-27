const { withTemplate } = require("../../utils/template-host");
const D = require("./dates");
const M = require("./model");
const datePicker = require("./date-picker");
const reminderActions = require("./reminders");
const { withPlacement } = require("../../utils/template-share");
const { daysPage, toast, root } = require("./page");

const placeholders = { love: "例如，结婚纪念日", up: "例如，我们在一起", trip: "例如，去大理旅行", bill: "例如，视频会员", id: "例如，护照到期", life: "例如，眼药水" };
const relations = ["不填写", ...M.relations];
function choices(f) {
  if (M.personal(f)) return ["year", "once"];
  return f.type === "bill" ? ["month","quarter","half","year","once"] : ["once","year","month","quarter","half"];
}
function validDate(d) {
  return /^\d{4}-\d{2}-\d{2}$/.test(d) && d >= "1901-01-01" && d <= "2100-12-31" && D.shift(d,0) === d;
}
function invalidPeriod(f) {
  return f.type === "life" && (!Number.isInteger(+f.period) || f.period < 1 || f.period > (f.unit === "month" ? 120 : 3650));
}
const name = f => f.type === "birthday" ? f.title.replace(/的?生日$/, "") || f.title : f.title;

Page(withTemplate("days.editor", daysPage("editor", {
  ...reminderActions,
  ...datePicker,
  data: { types: M.types, relations, units: ["天","个月"] },
  init(params) {
    this.original = params.id ? this.record() : null;
    this.editRevision = this.days.state.revision;
    this.dirty = false;
    this.setData({ editing: !!params.id, missing: !!params.id && !this.original });
    if (this.data.missing) return;
    this.seed = validDate(params.date) ? params.date : "";
    this.draft = this.original ? { ...this.original, title: name(this.original) } : M.create("birthday", this.seed);
    if (params.id) wx.setNavigationBarTitle?.({ title: "编辑日子" });
  },
  paint() {
    if (!this.draft) return;
    const f = this.draft, birth = f.type === "birthday", up = f.type === "up";
    const invalid = invalidPeriod(f);
    f.date = invalid ? f.base : M.due(f, this.original);
    const shown = !M.personal(f) && f.repeat !== "once" ? f.date : f.base;
    const n = D.diff(f.date), parts = D.read(f.base, f.lunar);
    const title = invalid ? "请填写 1 到 " + (f.unit === "month" ? "120 个月" : "3650 天") :
      up ? "从开始日算起" : f.type === "life" ? "到期日" : M.annual(f) ? "下次" + (M.personal(f) ? M.types[f.type] : "日期") : "目标日期";
    const age = M.ageText(f);
    const counter = invalid ? "" : up ? "已过 " + M.elapsed(f) + " 天" :
      (!n ? "今天" : n < 0 ? "已过 " + -n + " 天" : "还有 " + n + " 天") + (age ? " · " + age : "");
    const repeats = choices(f);
    const strip = ["birthday","love","trip","up"];
    if (!strip.includes(f.type)) strip[3] = f.type;
    this.setData({
      f: { ...f, history: [] }, birth, up, personal: M.personal(f), yearly: M.annual(f), strip,
      label: M.labels[f.type], placeholder: placeholders[f.type] || "", today: D.today(),
      shown, baseText: birth ? parts.text : f.lunar ? parts.year + "年" + parts.text : D.full(shown) + " " + D.week(shown),
      year: parts.year, repeatLabels: repeats.map(v => birth && v === "once" ? "仅下一次" : M.repeats[v]),
      repeatIndex: repeats.indexOf(f.repeat), repeatTitle: birth && f.repeat === "once" ? "仅下一次" : M.ruleTitle(f),
      relationIndex: Math.max(0,relations.indexOf(f.relation)), summary: M.reminder(f),
      estimate: { title, counter, date: invalid ? "" : D.full(f.date) + " " + D.week(f.date), hint: M.annual(f) ? D.rule(f) : "" },
      canSave: !!f.title.trim() && !invalid && (!up || f.base <= D.today()),
    });
  },
  markDirty() {
    if (!this.dirty) wx.enableAlertBeforeUnload?.({ message: "日子还没保存，确定离开吗？" });
    this.dirty = true;
  },
  change(patch) {
    this.markDirty();
    Object.assign(this.draft, patch);
    const same = M.sameRule(this.draft, this.original);
    this.draft.history = same ? this.original.history : [];
    this.draft.done = same && this.original.done;
    this.paint();
  },
  input({ currentTarget, detail }) {
    const field = currentTarget.dataset.field;
    if (field === "period") return this.change({ period: detail.value });
    this.markDirty();
    this.draft[field] = detail.value;
    if (field === "title") this.setData({ canSave: !!detail.value.trim() && !invalidPeriod(this.draft) });
  },
  more() { this.setData({ sheet: "types" }); },
  category({currentTarget}) {
    this.closeSheet();
    const type = currentTarget.dataset.type;
    const { id, title, note, pinned } = this.draft;
    if (type === this.draft.type) return;
    this.savedOffsets = null;
    const seed = type === "up" && this.seed > D.today() ? D.today() : this.seed;
    this.change({ ...M.create(type,seed), id, title, note, pinned });
  },
  basis({currentTarget}) {
    const lunar = !!currentTarget.dataset.lunar;
    if (lunar === this.draft.lunar) return;
    M.switchCalendar(this.draft,lunar);
    this.change({});
  },
  simpleDate({detail}) {
    if (detail.value !== this.data.shown) this.change({ base:detail.value });
  },
  durationUnit({detail}) { this.change({ unit: +detail.value ? "month" : "day" }); },
  repeat({detail}) {
    const repeat = choices(this.draft)[+detail.value];
    if (repeat !== this.draft.repeat) this.change({ repeat, base: this.data.shown });
  },
  relation({detail}) { this.change({ relation: +detail.value ? relations[+detail.value] : "" }); },
  pin({detail}) { this.change({ pinned:detail.value }); },
  time({detail}) { this.change({ time:detail.value }); },
  enable({detail}) {
    if (this.draft.offsets.length) this.savedOffsets = this.draft.offsets;
    this.change({ offsets:detail.value ? this.savedOffsets || [0] : [] });
  },
  save() {
    if (!this.data.canSave || this.data.busy) return;
    if (!this.original && this.days.state.records.length >= 500) return toast("最多可记录 500 个日子");
    const f = this.draft;
    const record = { ...f, title:f.title.trim(), period:+f.period, note:f.note.trim(), date:M.due(f,this.original) };
    if (f.type === "birthday" && !record.title.endsWith("生日")) record.title += "生日";
    M.remember(record);
    return this.saveChange({ record }, () => {
      this.dirty = false;
      wx.disableAlertBeforeUnload?.({});
      const stack = getCurrentPages();
      const parent = stack[stack.length-2];
      if (parent?._tplKey === "days.calendar") parent.selected = this.record(record.id).date;
      if (this.original || parent?._tplKey === "days.calendar") wx.navigateBack();
      else wx.redirectTo({ url: withPlacement(root + "detail?id=" + record.id, this._tplPlacement) });
    });
  },
})));
