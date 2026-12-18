const { parseYuanToCents } = require("./score-format");
const { handleAvatarError } = require("./profile-avatar");

const roomName = { label: "房间名称", hint: "输入本局使用的房间名称", type: "text", length: 40 };
const nickname = { label: "我的昵称", hint: "仅用于本次房间", type: "text", length: 48 };
const password = { label: "房间密码", hint: "请输入 4～6 位数字", type: "number", length: 6 };
const points = { type: "number", unit: "分", length: 7, min: 0, max: 1000000 };
const fields = {
  roomName, hostNickname: nickname, roomPassword: password,
  title: { ...roomName, length: 12 },
  name: { ...nickname, length: 32 },
  password,
  cap: { ...points, label: "自定义单次封顶", hint: "请输入 2～999 的整数", length: 3, min: 2, max: 999 },
  rate: { label: "每分金额", hint: "建房后固定，最多保留两位小数", type: "digit", unit: "元", length: 8 },
  antePoints: { ...points, label: "底注", hint: "不能高于单注封顶", min: 1 },
  maxBetPoints: { ...points, label: "单注封顶", hint: "不能低于底注", min: 1 },
  compareThreshold: { label: "剩余可比牌人数", hint: "剩余人数不超过设定值时即可比牌", type: "number", unit: "人", length: 16, min: 2 },
  baoziBonusPoints: { ...points, label: "豹子喜钱", hint: "每人支付的分数，可设为 0" },
  shunjinBonusPoints: { ...points, label: "顺金喜钱", hint: "每人支付的分数，可设为 0" },
};

function validate(field, value, data) {
  const spec = fields[field];
  if (!value) return "请填写" + spec.label;
  if (spec === password && !/^\d{4,6}$/.test(value)) return password.hint;
  if (field === "rate" && !parseYuanToCents(value)) return "金额需在 0.01～10000 元之间，最多两位小数";
  if (spec.min !== undefined) {
    const n = Number(value);
    if (!/^\d+$/.test(value) || !Number.isSafeInteger(n) || n < spec.min || n > spec.max) {
      return spec.max ? `请输入 ${spec.min}～${spec.max} 的整数` : "请输入至少 2 人的整数";
    }
    if (field === "antePoints" && n > Number(data.maxBetPoints)) return "底注不能高于单注封顶";
    if (field === "maxBetPoints" && n < Number(data.antePoints)) return "单注封顶不能低于底注";
  }
  return "";
}

// The sheet owns a draft. Cancelling never writes back into the room or a preset.
const roomCreateMethods = {
  handleAvatarError,
  beginInlineEdit(event) {
    const { field, key } = event.currentTarget.dataset;
    const id = field || key;
    const values = this.data.draft || this.data;
    if (this.data.creating || this.data.busy || !fields[id] || values[id] == null) return;
    this.setData({
      editingField: id,
      roomEditor: { ...fields[id], value: String(values[id]), keyboard: 0, error: "" },
    });
  },
  moveCreateEditor(event) {
    if (this.data.editingField) this.setData({ "roomEditor.keyboard": event.detail.height || 0 });
  },
  editCreateValue(event) {
    if (!this.data.editingField) return;
    this.setData({ "roomEditor.value": event.detail.value, "roomEditor.error": "" });
  },
  endInlineEdit(event) {
    const { field, key } = event.currentTarget.dataset;
    if ((field || key) && (field || key) !== this.data.editingField) return;
    this.setData({ editingField: "", roomEditor: null });
  },
  saveCreateValue(event) {
    const { editingField: field, roomEditor, creating, busy } = this.data;
    if (!field || !roomEditor || creating || busy) return;
    const value = (event.detail?.value ?? roomEditor.value).trim();
    const error = validate(field, value, this.data);
    if (error) return this.setData({ "roomEditor.error": error });
    const normalized = field === "rate" ? (parseYuanToCents(value) / 100).toFixed(2)
      : fields[field].min !== undefined ? Number(value) : value;
    this.setCreateField(field, normalized);
    this.setData({ editingField: "", roomEditor: null });
  },
};

module.exports = { roomCreateMethods };
