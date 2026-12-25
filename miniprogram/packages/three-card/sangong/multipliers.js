// 顺序与房间配置及每局的服务端快照一致。倍率不参与比牌和换庄。
const defaults = [2, 3, 4, 5, 5, 6];
const labels = ["8 点", "9 点", "混三公", "小三公", "大三公", "333"];
const xModes = [
  { id: "eight", name: "8 点起" },
  { id: "custom", name: "自定义" },
];
const initialRates = { xMode: "eight", xCustom: null };
const values = (draft) => (draft.xMode === "custom" && draft.xCustom ? draft.xCustom : defaults);
const maxRate = (draft) => Math.max(...values(draft));
const title = (mode) => (mode === "custom" ? "自定义倍率" : "8 点起翻");

function rateDraft(rules) {
  return rules.xMode === "custom" && rules.xs?.length === 6
    ? { xMode: "custom", xCustom: rules.xs.slice() }
    : initialRates;
}

function rateFields(draft) {
  const xs = values(draft);
  const bet = Math.min(15, draft.cap);
  return {
    xTitle: title(draft.xMode),
    xList: xs.map((n, i) => ({ n, i, label: labels[i] })),
    xMax: Math.max(...xs),
    xExample: bet + " 分 × " + xs[1] + " 倍 = " + bet * xs[1] + " 分",
  };
}

function rateConfig(draft) {
  return { xMode: draft.xMode, xs: values(draft).slice() };
}

function sameRates(a, b) {
  return a.xMode === b.xMode && values(a).every((n, i) => n === values(b)[i]);
}

// 旧版记录没有倍率，直接展示当局原始账目。净分始终由服务端给出。
function settlement(h, rows) {
  const bank = rows[h.starter];
  const scaled = h.sangong.xs?.length === 6;
  let sweep = true;
  for (const row of rows) {
    if (row.banker) continue;
    if (row.net >= 0) sweep = false;
    const winner = row.net > 0 ? row : bank;
    row.mult = row.wager ? Math.abs(row.net) / row.wager : 1;
    row.winKind = winner.fx === "nine" ? "9 点" : /八$|^8点$/.test(winner.kind) ? "8 点" : winner.kind;
    row.calculation = scaled
      ? (row.net < 0 ? "−" : "") + row.wager + " 分 × " + row.mult + " 倍 = " + row.netText + " 分"
      : "押 " + row.wager + " 分 · " + row.netText + " 分";
  }
  // 庄家有输有赢时，各笔的胜方可能不同，不能对净分统一标倍。
  if (sweep) bank.mult = rows.find((row) => !row.banker)?.mult;
}

const rateMethods = {
  xChoose(e) {
    const { mode } = e.currentTarget.dataset;
    if (this.data.busy || !xModes.some((item) => item.id === mode)) return;
    this.audio?.tap();
    this.setCreateField("xMode", mode);
  },
  xStep(e) {
    const { i, n } = e.currentTarget.dataset;
    const { draft, busy } = this.data;
    if (busy || draft.xMode !== "custom" || !labels[+i] || ![1, -1].includes(+n)) return;
    const xs = values(draft).slice();
    xs[+i] = Math.min(99, Math.max(2, xs[+i] + Number(n)));
    this.audio?.tap();
    this.setCreateField("xCustom", xs);
  },
};

module.exports = {
  xModes,
  initialRates,
  rateDraft,
  rateFields,
  maxRate,
  rateConfig,
  sameRates,
  settlement,
  title,
  rateMethods,
};
