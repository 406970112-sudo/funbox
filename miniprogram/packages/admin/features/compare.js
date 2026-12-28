const { entryView } = require("./catalog");
const { positioned, serverIds } = require("../../../utils/home-layout");

function describeLayout(layout) {
  return positioned(serverIds(layout)).map(item => item.position + " · " + item.title).join("\n");
}

function diffLines(a, b) {
  const lines = [];
  function compare(left, right, label = value => value) {
    if (left !== right) lines.push({ left: label(left), right: label(right) });
  }
  compare(a.enabled, b.enabled, enabled => enabled ? "入口已开启" : "入口已关闭");
  compare(a.visibleLabel, b.visibleLabel);
  compare(a.audienceLabel, b.audienceLabel);
  compare(a.maintenance, b.maintenance, off => off ? "维护中" : "未开启维护");
  if (a.rewardedAd || b.rewardedAd) {
    for (const [key, label, unit] of [["adUnitId", "广告位", ""], ["reward", "每次", " 积分"],
      ["dailyLimit", "每日上限", " 次"], ["cooldownSeconds", "观看间隔", " 秒"]]) {
      compare(a.rewardedAd?.[key], b.rewardedAd?.[key], value =>
        label + " " + (value == null || value === "" ? "未配置" : value + unit));
    }
  }
  return lines;
}

function configDiffs({ features, homeLayout, isTrial }, other) {
  if (!other) return [];
  const rows = [];
  if (homeLayout?.ids?.join() !== other.homeLayout?.ids?.join()) {
    const current = describeLayout(homeLayout), compared = describeLayout(other.homeLayout);
    rows.push({ id: "_layout", label: "首页 · 发现更多", lines: [
      { left: isTrial ? compared : current, right: isTrial ? current : compared },
    ] });
  }
  const byId = new Map(other.features.map(item => [item.id, item]));
  for (const settings of features) {
    const { id, label, icon } = settings;
    const match = byId.get(id);
    if (!match) continue;
    const compared = entryView(match);
    const lines = isTrial ? diffLines(compared, settings) : diffLines(settings, compared);
    if (lines.length) rows.push({ id, label, icon, lines });
  }
  return rows;
}

module.exports = { configDiffs };
