const { withTemplate } = require("../../utils/template-host");
const D = require("./dates");
const M = require("./model");
const reminderActions = require("./reminders");
const { daysPage, open, toast, confirm } = require("./page");
const { shouldCelebrate } = require("../../utils/ui-motion");
const { makePoster } = require("./poster");
const wishes = require("./wishes");

function fields(e) {
  const birth = e.type === "birthday", life = e.type === "life";
  const d = D.read(e.base, e.lunar);
  const date = M.personal(e) ? (e.lunar ? "农历" : "公历") + (birth && !e.known ? "" : d.year + "年") + d.text : D.full(e.date);
  const list = [
    { title: "类型", text: M.types[e.type] + (birth && e.relation ? " · " + e.relation : ""), icon: e.type },
    { title: life ? "到期日期" : M.labels[e.type], text: date },
  ];
  if (e.title.length > 6) list.unshift({ title: "名称", text: e.title });
  if (birth && M.age(e)) list.push({ title: D.diff(e.date) ? "下次生日满" : "今天满", text: M.age(e) + " 岁" });
  if (life) list.push({ title: "开封日期", text: D.full(e.base) },
    { title: "有效期", text: e.period + (e.unit === "day" ? " 天" : " 个月") });
  return list;
}

function nextHint(e) {
  if (e.done) return "";
  const first = M.plans(e)[0];
  if (first) {
    const label = e.type === "up" ? first.label : "下次提醒";
    return label + " · " + D.full(first.times[0]) + " " + e.time;
  }
  if (e.type === "up") return "设置下一个纪念日";
  if (M.annual(e)) return "日期每年自动更新 · 设置提醒";
  return "";
}

Page(withTemplate("days.detail", daysPage("detail", {
  ...reminderActions,
  data: { relations: M.relations },
  paint() {
    const e = this.record();
    if (!e) return this.setData({ missing: true });
    const card = M.hero(e);
    const auto = M.annual(e) && e.type !== "bill", wish = e.type === "birthday" && !e.done;
    const action = wish ? "写生日祝福" : e.type === "up" ? "纪念日提醒" : auto ? "每年提醒" :
      e.done ? "撤销完成" : e.type === "bill" ? "确认续费" : e.repeat !== "once" ? "完成本次" : "标记完成";
    const motion = card.party && shouldCelebrate();
    const colors = ["#f77389","#ad99ff","#ffbe4a","#45c9bb"];
    const ribbons = motion ? Array.from({ length: 18 },(_,i) => "left:" + (i*37%100) +
      "%;background:" + colors[i%4] + ";animation-delay:" + (i*83%790) + "ms") : [];
    this.setData({
      missing: false, e, fields: fields(e), card, auto, wish, action, motion, ribbons,
      repeat: M.ruleTitle(e), next: nextHint(e), yearly: M.annual(e),
      reminder: M.reminder(e) + (e.offsets.length || M.milestone(e) ? " · " + e.time : ""),
      canUndo: !e.done && e.history[0]?.to === e.date,
    });
  },
  showRecord() {},
  edit() { open("editor?id=" + this.record().id); },
  pin({ detail }) {
    this.setData({ e: { ...this.record(), pinned: detail.value } });
    return this.saveChange({ record: { ...this.record(), pinned: detail.value } })
      .finally(() => { if (this.authorized() && this.record()) this.setData({ "e.pinned": this.record().pinned }); });
  },
  action(event) {
    if (this.data.wish) return this.wish();
    if (this.data.auto || this.record().type === "up") return this.openReminder(event);
    return this.finish();
  },
  undo() {
    const e = this.record();
    if (e.history.length) return this.saveChange({ record: M.finish(e,true) });
  },
  async finish() {
    const e = this.record();
    if (e.done) return this.undo();
    const valid = this.currentAction();
    const next = M.following(e);
    const title = e.type === "bill" ? "确认续费" : next ? "完成本次" : "标记完成";
    const msg = next ? "下一次日期是 " + D.full(next) + "。" + (this.data.auto ? "即使不标记，日期过后也会自动更新。" : "") :
      "完成后可以在「已完成」中查看或撤销。";
    if (await confirm(title, msg, "确认") && valid() && e === this.record()) return this.saveChange({ record: M.finish(e,false) });
  },
  async remove() {
    const e = this.record(), valid = this.currentAction();
    if (await confirm("删除日子", "删除「" + e.title + "」及其提醒和处理记录？删除后无法恢复。", "删除") && valid() && e === this.record()) {
      return this.saveChange({ deleteId:e.id }, () => wx.navigateBack());
    }
  },
  wish() {
    const e = this.record();
    const relation = M.relations.includes(e.relation) ? e.relation : "其他";
    const name = e.title.replace(/的?生日$/, "").trim() || "你";
    const date = D.md(e.date) + (e.lunar ? " · 农历" + D.read(e.date).text : " · " + D.week(e.date));
    this.setData({ sheet:"wish", showAge:false, relation, wishIndex:0, message:wishes[relation][0], name, date, age:M.ageText(e) });
  },
  switchWish({ currentTarget }) {
    const relation = currentTarget.dataset.relation || this.data.relation;
    const wishIndex = currentTarget.dataset.relation ? 0 : (this.data.wishIndex + 1) % wishes[relation].length;
    this.setData({ relation, wishIndex, message:wishes[relation][wishIndex] });
  },
  write({ detail }) { this.setData({ message:detail.value }); },
  toggleAge({ detail }) { this.setData({ showAge:detail.value }); },
  copy() {
    const data = this.data.message.trim();
    if (data) wx.setClipboardData({ data });
    else toast("请先写下祝福");
  },
  async poster() {
    const { message, name, date, age, showAge } = this.data;
    const text = message.trim();
    if (!text) return toast("请先写下祝福");
    const valid = this.currentAction();
    this.setData({ busy:true });
    try {
      const file = await makePoster({ name, text, date, age: showAge ? age : "" }, this);
      if (valid()) wx.previewImage({ urls:[file], current:file, fail: () => toast("未能预览贺卡") });
    } catch {
      if (valid()) toast("无法生成贺卡，请重试或复制祝福");
    } finally { if (valid()) this.setData({ busy:false }); }
  },
})));
