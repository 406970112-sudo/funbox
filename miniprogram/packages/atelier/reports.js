const { THEME_LABELS } = require("../../utils/theme");
const label = row => row.kind === "外观主题" && typeof THEME_LABELS[row.name] === "string" ? THEME_LABELS[row.name] : row.name;
const ranges = [{ days: 1, title: "今日" }, { days: 7, title: "近 7 天" }, { days: 30, title: "近 30 天" }];
const number = value => String(value).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
const percent = (value, total) => total ? (100 * value / total).toFixed(1) : "0.0";
const rate = row => row.issued || row.sent ? Number(row.rate).toFixed(1) + "%" : "—";

function flow(rows, byCount = false) {
  const items = [...(rows || [])];
  const highest = items.reduce((max, p) => Math.max(max, p.value), 0);
  items.sort((a, b) => (byCount ? b.count - a.count : 0) || b.value - a.value);
  return items.map(p => ({
    id: p.id, name: label(p), kind: p.kind, units: number(p.count),
    total: number(p.value), width: percent(p.value, highest),
  }));
}

function report(data) {
  const total = (data.balances || []).reduce((sum, p) => sum + p.count, 0);
  return {
    start: data.start, end: data.end, total: number(total),
    issued: number(data.issued), spent: number(data.spent), net: (data.net > 0 ? "+" : "") + number(data.net),
    wide: [data.issued, data.spent, data.net].some(value => number(value).length > 7),
    rate: rate(data), width: data.issued ? Math.min(100, data.rate) : 0,
    level: !data.issued ? "暂无发放" : data.rate < 70 ? "低于目标" : data.rate > 90 ? "高于目标" : "目标内",
    incoming: flow(data.incoming), outgoing: flow(data.outgoing), sales: flow(data.sales, true),
    balances: (data.balances || []).map(p => ({
      label: p.label, count: number(p.count), ratio: percent(p.count, total),
    })),
    daily: (data.daily || []).map(row => ({
      date: row.date, sent: number(row.sent), spent: number(row.spent), rate: rate(row),
    })),
  };
}

function drilldown(data, group, id) {
  if (!["incoming", "outgoing", "sales"].includes(group)) return null;
  const row = data[group]?.find(p => p.id === id);
  if (!row) return null;
  return { name: label(row), count: number(row.count), total: number(row.value),
    log: (row.log || []).map(r => ({ label: r.label, value: number(r.value), count: number(r.count) })) };
}

const gameNames = {
  "three-card": "炸金花", three_card: "炸金花", holdem: "德州扑克", poker: "扑克牌", sichuan: "四川麻将",
  mahjong: "麻将", sangong: "比三公", gomoku: "五子棋", xiangqi: "中国象棋", junqi: "军棋",
  joker: "小丑牌", general: "通用记分", zombie: "僵尸大作战", hotstreet: "热斗街区",
};
function annual(data) {
  const minutes = Math.round(data.durationMs / 60000);
  const games = [...(data.games || [])].sort((a, b) => b.matches - a.matches);
  const opponents = [...(data.opponents || [])].sort((a, b) => b.matches - a.matches);
  return {
    ...data,
    wide: [data.meetups, data.matches, data.days].some(value => String(value).length > 6),
    duration: (minutes >= 60 ? Math.floor(minutes / 60) + " 小时 " : "") + minutes % 60 + " 分钟",
    games: games.map(row => ({
      ...row, name: gameNames[row.gameType] || row.gameType,
      width: percent(row.matches, games[0].matches), rate: percent(row.wins, row.matches),
    })),
    opponents: opponents.map(row => ({ ...row, width: percent(row.matches, opponents[0].matches) })),
  };
}
module.exports = { report, ranges, drilldown, annual };
