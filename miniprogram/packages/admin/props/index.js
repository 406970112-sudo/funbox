const { adminPage, confirm, toast, formatDate } = require("../utils/admin");
const { item } = require("../../../utils/table-props");

const limits = [
  { key:"cooldownMs", label:"最小间隔（毫秒）", min:500, max:10000 },
  { key:"burstWindowSec", label:"时间窗（秒）", min:3, max:60 },
  { key:"burstLimit", label:"窗内发送上限", min:1, max:10 },
];
const fields = [
  { key:"unlockPrice", label:"永久解锁", min:0, max:100000 },
  { key:"usePrice", label:"单次消耗", min:0, max:10000 },
  { key:"sortOrder", label:"排序", min:0, max:100000 },
];
function diff(a, b) {
  const rows = [];
  const compare = (old, next, labels, name) => {
    for (const {key, label} of labels) {
      if (old[key] !== next[key]) rows.push(name + label + " " + old[key] + " → " + next[key]);
    }
  };
  compare(a.settings, b.settings, limits, "");
  for (const p of b.items) {
    const old = a.items.find(v=>v.id===p.id);
    if (old.enabled !== p.enabled) rows.push(p.name + (p.enabled ? " 上架" : " 下架"));
    compare(old,p,fields,p.name+" · ");
  }
  return rows;
}
adminPage({
  templateKey:"admin.props", required:"props.manage",
  data:{ limits, fields, prices:[0,1,2,5,10,20], changed:false, field:"usePrice", row:-1 },
  async load({api,active}) {
    const cfg = await api("/props");
    if (active()) this.display(cfg);
  },
  display(cfg) {
    this.base = cfg;
    this.setData({ settings:{...cfg.settings}, revision:cfg.revision, changed:false, row:-1,
      items:cfg.items.map(p=>({...p, icon:item(p.id)})),
      changes:(cfg.changes || []).map(c=>({ operator:c.operatorId, at:formatDate(c.at), lines:diff(c.before,c.after) })) });
  },
  focus(e) { const {row,field} = e.currentTarget.dataset; this.setData({ row:+row, field }); },
  update(e) {
    if (!this.data.ready || this.data.busy) return;
    const {row,field,price} = e.currentTarget.dataset;
    const quick = price != null;
    const index = quick ? this.data.row : Number(row);
    const key = quick ? this.data.field : field;
    const value = quick ? price : e.detail.value;
    const next = value === "" || key === "enabled" ? value : Number(value);
    if (index >= 0) {
      const items = this.data.items.slice();
      items[index] = { ...items[index], [key]:next };
      this.setData({ items });
    } else this.setData({ settings:{...this.data.settings,[key]:next} });
    this.setData({ changed:diff(this.base,this.data).length>0 });
  },
  save() {
    if (!this.data.changed || this.data.busy) return;
    const {settings,items,revision} = this.data;
    for (const {key,label,min,max} of [...limits,...fields]) {
      const subjects = limits.some(x=>x.key===key) ? [settings] : items;
      if (subjects.some(p=>!Number.isInteger(p[key]) || p[key]<min || p[key]>max)) return toast(label+"须为 "+min+" 至 "+max+" 的整数");
    }
    const data = { settings,revision,items:items.map(({id,enabled,unlockPrice,usePrice,sortOrder})=>({id,enabled,unlockPrice,usePrice,sortOrder})) };
    const lines = diff(this.base,this.data);
    return this.action(async ({api,active})=>{
      if (!await confirm("确认发布 "+lines.length+" 项变更",lines.join("\n"),"发布") || !active()) return;
      try {
        const cfg = await api("/props",{method:"PUT",data});
        if (active()) { this.display(cfg); toast("互动道具已更新"); }
      } catch (e) {
        if (e.code !== "prop_config_changed") throw e;
        if (active() && await confirm("配置已被更新","刷新后将放弃本次未保存的修改，请核对新价格后重试。","刷新")) await this.load({api,active});
      }
    });
  },
});
