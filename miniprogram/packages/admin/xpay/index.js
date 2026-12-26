const { adminPage, confirm, copy, toast, formatDate } = require("../utils/admin");
const { getAccessToken } = require("../../../utils/auth");
const callback = "https://www.xwhub.cn/api/v1/miniprogram/points/pay/notify";

adminPage({
  templateKey: "admin.xpay",
  required: "payments.manage",
  data: {
    callback, status: null, editing: false, generated: false, offerId: "",
    items: [], count: 0, dirty: false, verified: "", activeCount: 0,
  },
  async load({ api, active }) {
    const status = await api("/xpay");
    if (active()) this.applyStatus(status);
  },
  applyStatus(status) {
    this.draft = {};
    const count = status.products.filter(p => p.active).length;
    this.setData({
      status, offerId: status.offerId, editing: !status.configured, generated: false,
      items: status.products.map(p => ({ ...p, selected: p.active })),
      count, activeCount: status.products.filter(p => p.active && p.listed !== false && p.price !== 0).length, dirty: false,
      verified: status.verifiedAt ? formatDate(status.verifiedAt * 1000) : "",
    });
  },
  onHide() {
    this.draft = {};
    this.revision++;
    this.setData({ ready: false, busy: false, generated: false });
  },
  edit() { this.setData({ editing: true }); },
  cancel() { this.applyStatus(this.data.status); },
  input(e) {
    if (!this.data.ready || !this.data.editing || this.data.busy || this.token !== getAccessToken()) return;
    const key = e.currentTarget.dataset.field;
    if (key === "offerId") this.setData({ offerId: e.detail.value });
    else if (["appKey", "token", "encodingAESKey"].includes(key)) this.draft[key] = e.detail.value;
  },
  generate() {
    return this.action(async ({ api,active }) => {
      if ((this.draft.token || this.draft.encodingAESKey) &&
          !await confirm("重新生成", "将替换尚未保存的推送参数。")) return;
      if (!active()) return;
      const pair = await api("/xpay/generate", { method: "POST", data: {} });
      if (!active()) return;
      this.draft.token = pair.token;
      this.draft.encodingAESKey = pair.encodingAESKey;
      this.setData({ generated: true });
      toast("请复制到微信推送表单");
    });
  },
  copyField(e) {
    if (getAccessToken() !== this.token || !this.data.ready) return;
    const key = e.currentTarget.dataset.field;
    if (key === "callback") copy(callback);
    else if (["token","encodingAESKey"].includes(key) && this.draft[key]) copy(this.draft[key]);
  },
  toggle(e) {
    if (this.data.busy || !this.data.verified || this.data.editing) return;
    const id = e.currentTarget.dataset.id;
    const items = this.data.items.map(p => ({...p, selected: id === "all"
      ? !this.data.count : p.theme === id ? !p.selected : p.selected }));
    this.setData({ items, count: items.filter(p => p.selected).length,
      dirty: items.some(p => p.active !== p.selected) });
  },
  save() {
    return this.action(async ({api,active}) => {
      const { status, editing, items, offerId } = this.data;
      const enabled = editing ? [] : items.filter(p => p.selected).map(p => p.theme);
      if (editing && !status.configured && (!this.draft.appKey || !this.draft.token || !this.draft.encodingAESKey)) {
        toast("请填完凭据和推送参数"); return;
      }
      const text = editing ? "请先将推送参数复制到微信表单。保存后密钥不可查看，所有新收款将关闭。"
        : enabled.length ? "确认所选 " + enabled.length + " 款道具已在微信线上版本发布，每款 ¥0.10？仅上架且非免费的主题可收款。"
        : "暂停全部新收款？积分兑换和已有订单不受影响。";
      if (!await confirm("确认保存", text) || !active()) return;
      const updated = await api("/xpay", { method:"PUT", data:{
        revision:status.revision, offerId, enabled, confirmPublished: enabled.length>0,
        ...(editing ? this.draft : {}),
      }});
      if (!active()) return;
      this.applyStatus(updated);
      if (typeof wx.pageScrollTo === "function") wx.pageScrollTo({ scrollTop: 0, duration: 150 });
      toast("已保存", "success");
    });
  },
});
