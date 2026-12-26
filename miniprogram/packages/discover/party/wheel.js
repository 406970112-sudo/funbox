const {
  WHEEL_PRESETS, WHEEL_COLORS, loadCustomWheelItems, spinWheelTarget,
} = require("../utils/party-logic");
const { paintStage } = require("./stage");
const haptics = require("../../../utils/haptics");

const LIBRARY_KEY = "funbox.party.wheels.v2";
const BUILTINS = Object.keys(WHEEL_PRESETS).length;
const LIMIT = BUILTINS + 6;

function makeWheel(name, items) {
  return { name, items: items.slice(), omit: [], angle: 0, hit: -1 };
}

function activeItems(wheel) {
  return wheel.items.filter(item => !wheel.omit.includes(item));
}

function loadLibrary(presets) {
  const wheels = presets.map(({ name, items }) => makeWheel(name, items));
  try {
    const stored = wx.getStorageSync(LIBRARY_KEY);
    if (Array.isArray(stored?.wheels) && stored.wheels.length >= BUILTINS && stored.wheels.length <= LIMIT &&
        stored.wheels.every(w => w && typeof w.name === "string" && w.name.trim() &&
          Array.isArray(w.items) && w.items.length >= 2 && w.items.length <= 12 &&
          new Set(w.items).size === w.items.length && w.items.every(item => typeof item === "string" && item.trim()))) {
      const saved = stored.wheels.map((w, i) => makeWheel(w.defaultTitle && presets[i] ? presets[i].name : w.name, w.items));
      return { wheels: saved, selected: Number.isInteger(stored.selected) && saved[stored.selected] ? stored.selected : 0 };
    }
  } catch { /* Try the single-wheel library used before v2. */ }
  const legacy = [...new Set(loadCustomWheelItems() || [])];
  if (legacy.length >= 2) {
    wheels.push(makeWheel("我的转盘", legacy));
    return { wheels, selected: BUILTINS };
  }
  return { wheels, selected: 0 };
}

// Exclusions and results belong to this round, not the saved option list.
function saveLibrary(page) {
  const wheels = page._wheels.map(({ name, items }, i) => ({
    name, items, defaultTitle: page._presets[i]?.name === name,
  }));
  try {
    wx.setStorageSync(LIBRARY_KEY, { selected: page.data.wheelIndex, wheels });
    return true;
  } catch {
    page.showToast("本次可用，未能保存到本机");
    return false;
  }
}

function fields(items, omitted) {
  let color = 0;
  return items.map((value, index) => {
    const excluded = omitted.includes(value);
    return { index, value, excluded, color: excluded ? "#e2e6ed" : WHEEL_COLORS[color++] };
  });
}

function copyName(name, wheels) {
  let suffix = "·副本";
  let candidate = name.slice(0, 10 - suffix.length) + suffix;
  for (let n = 2; wheels.some(w => w.name === candidate); n++) {
    suffix = "·副本" + n;
    candidate = name.slice(0, 10 - suffix.length) + suffix;
  }
  return candidate;
}

const methods = {
  initWheels() {
    const labels = this.data.tpl?.sections.activities || {};
    this._presets = Object.values(WHEEL_PRESETS).map((preset, i) =>
      makeWheel(labels[["meal", "bill", "game"][i]] || preset.label, preset.items));
    const { wheels, selected } = loadLibrary(this._presets);
    this._wheels = wheels;
    this.useWheel(selected);
  },

  useWheel(index) {
    const wheel = this._wheels[index];
    if (!wheel) return;
    const items = activeItems(wheel);
    this.setData({
      wheelIndex: index, wheelTitle: wheel.name, wheelItems: items, wheelAngle: wheel.angle,
      wheelResult: items[wheel.hit] || "", lastHitIndex: wheel.hit, omitCount: wheel.omit.length,
      wheelSpinning: false, popResult: false,
    });
    if (this.data.activeTab === 1) paintStage(this);
  },

  spinWheel() {
    if (this._hidden || this.data.activeTab !== 1 || this.data.sheet || this.data.wheelSpinning) return;
    const wheel = this._wheels[this.data.wheelIndex];
    const from = wheel.angle;
    const items = activeItems(wheel);
    const target = spinWheelTarget(items, from, Math.random, 4);
    if (!target) return;
    wheel.hit = target.hitIndex;
    wheel.angle = target.nextAngle % 360;
    if (!this.data.reduceMotion) haptics.tapMedium();
    this.animateStage({
      wheelSpinning: true, wheelAngle: target.nextAngle, wheelItems: items,
      wheelResult: "", lastHitIndex: wheel.hit, omitCount: wheel.omit.length,
    }, { wheelSpinning: false, wheelResult: target.hitLabel }, 3060, from, true);
  },

  removeLastHit() {
    const { wheelSpinning, wheelIndex, wheelItems, wheelResult } = this.data;
    if (this._hidden || this.data.activeTab !== 1 || this.data.sheet || wheelSpinning || !wheelResult || wheelItems.length <= 2) return;
    this._wheels[wheelIndex].omit.push(wheelResult);
    this.showToast("已移除「" + wheelResult + "」，再转一次");
    this.spinWheel();
  },

  resetWheel() {
    if (this.data.wheelSpinning) return;
    const index = this.data.wheelIndex;
    const wheel = this._wheels[index];
    this._wheels[index] = makeWheel(wheel.name, wheel.items);
    this.useWheel(index);
    this.showToast("已恢复全部选项");
  },

  showPresets() {
    if (this.data.wheelSpinning) return;
    this.showSheet("presets", "选择转盘", {
      wheels: this._wheels.map(w => ({ name: w.name, count: w.items.length })),
      canAddWheel: this._wheels.length < LIMIT,
    });
  },

  chooseWheel(event) {
    const index = Number(event.currentTarget.dataset.index);
    if (this.data.sheet !== "presets" || !this._wheels[index]) return;
    this.closeSheet();
    this.useWheel(index);
    saveLibrary(this);
  },

  editWheel(event) {
    if (this.data.wheelSpinning) return;
    const creating = event?.currentTarget.dataset.action === "new";
    if (creating && this._wheels.length >= LIMIT) return;
    const wheel = creating ? makeWheel("", ["", ""]) : this._wheels[this.data.wheelIndex];
    this.showSheet("wheel", creating ? "新建转盘" : "编辑选项", {
      creating, draftTitle: wheel.name, draftItems: fields(wheel.items, wheel.omit),
      canAddWheel: this._wheels.length < LIMIT,
    });
  },

  editWheelText(event) {
    const idx = Number(event.currentTarget.dataset.index);
    const key = idx < 0 ? "draftTitle" : "draftItems[" + idx + "].value";
    this.setData({ [key]: event.detail.value, sheetError: "" });
  },

  addField() {
    const list = this.data.draftItems;
    if (list.length >= 12) return;
    const items = list.map(row => row.value).concat("");
    const omit = this.data.creating ? [] : this._wheels[this.data.wheelIndex].omit;
    this.setData({
      draftItems: fields(items, omit), sheetError: "",
      focusField: "field-" + list.length, scrollTarget: "field-" + list.length,
    });
  },

  removeField(event) {
    const idx = Number(event.currentTarget.dataset.index);
    const items = this.data.draftItems.map(row => row.value);
    if (items.length <= 2 || !Number.isInteger(idx) || idx < 0 || idx >= items.length) return;
    items.splice(idx, 1);
    const omit = this.data.creating ? [] : this._wheels[this.data.wheelIndex].omit;
    this.setData({ draftItems: fields(items, omit), sheetError: "", focusField: "" });
  },

  restorePreset() {
    const preset = this._presets[this.data.wheelIndex];
    if (!preset) return;
    this.setData({ draftItems: fields(preset.items, []), draftTitle: preset.name,
      sheetError: "", focusField: "", scrollTarget: "field-title" });
  },

  saveWheel(event) {
    if (this.data.sheet !== "wheel") return;
    const another = event?.currentTarget.dataset.action === "copy";
    const { creating, draftTitle, draftItems, wheelIndex } = this.data;
    const index = creating || another ? this._wheels.length : wheelIndex;
    const error = sheetError => this.setData({ sheetError });
    let name = draftTitle.trim();
    if (!name) return error("先给转盘取个名字");
    const items = draftItems.map(row => row.value.trim());
    if (items.filter(Boolean).length < 2) return error("请至少填入两个选项");
    if (items.includes("")) return error("还有空白选项，请填写或移除");
    if (new Set(items).size !== items.length) return error("选项有重复，请换个名字，确保每项机会一样");
    if (index >= LIMIT) return error("最多可存 6 个自定义转盘");
    const current = this._wheels[wheelIndex];
    if (another && name === current.name) name = copyName(name, this._wheels);
    if (this._wheels.some((w, i) => i !== index && w.name === name)) return error("已有同名转盘，请换个名称");
    if (index === wheelIndex && items.length === current.items.length && items.every((t, i) => current.items[i] === t)) {
      current.name = name;
    } else {
      this._wheels[index] = makeWheel(name, items);
    }
    this.closeSheet();
    this.useWheel(index);
    if (saveLibrary(this)) this.showToast("已保存「" + name + "」");
  },

  confirmDeleteWheel() {
    if (this.data.wheelIndex >= BUILTINS) this.showSheet("deleteWheel", "删除转盘");
  },

  deleteWheel() {
    if (this.data.sheet !== "deleteWheel" || this.data.wheelIndex < BUILTINS) return;
    this._wheels.splice(this.data.wheelIndex, 1);
    this.setData({ sheet: "" });
    this.useWheel(0);
    if (saveLibrary(this)) this.showToast("已删除转盘");
  },
};

module.exports = {
  data: {
    wheelIndex: 0, wheelItems: [], wheelResult: "", wheelAngle: 0, lastHitIndex: -1,
    wheelSpinning: false, omitCount: 0, draftItems: [],
  },
  methods,
};
