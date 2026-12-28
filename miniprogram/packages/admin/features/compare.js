const { entryView } = require("./catalog");
const { versions } = require("../utils/feature-version");
const { positioned, serverIds } = require("../../../utils/home-layout");

// Older servers can only supply the release/trial pair. An incomplete
// comparison must not be presented as "all versions agree".
function comparisonConfigs({ features, otherConfigs, otherConfig }, current) {
  const legacy = otherConfigs === undefined;
  const snapshots = legacy ? [otherConfig] : otherConfigs;
  if (!Array.isArray(snapshots) || (legacy && current === "develop")) return [];
  const configs = [];
  for (const version of versions) {
    if (version.id === current || (legacy && version.id === "develop")) continue;
    const match = snapshots.find(item => item?.configVersion === version.id);
    if (!Array.isArray(match?.features) || match.features.length !== features.length) return [];
    const byId = new Map(match.features.map(item => [item.id, entryView(item)]));
    if (!features.every(item => byId.has(item.id))) return [];
    configs.push({ ...version, byId, homeLayout: match.homeLayout });
  }
  return configs;
}

function describeLayout(layout) {
  return positioned(serverIds(layout)).map(item => item.position + " · " + item.title).join("\n");
}

function diffLines(entries) {
  const values = entries.map(() => []);
  function compare(read, describe = value => value) {
    const field = entries.map(read);
    if (field.every(value => value === field[0])) return;
    field.forEach((value, i) => values[i].push(describe(value)));
  }
  compare(f => f.enabled, enabled => enabled ? "入口已开启" : "入口已关闭");
  compare(f => f.visibleLabel);
  compare(f => f.audienceLabel);
  compare(f => f.maintenance, maintained => maintained ? "维护中" : "未开启维护");
  if (entries.some(f => f.rewardedAd)) {
    for (const [key, label, unit] of [["adUnitId", "广告位", ""], ["reward", "每次", " 积分"],
      ["dailyLimit", "每日上限", " 次"], ["cooldownSeconds", "观看间隔", " 秒"]]) {
      compare(f => f.rewardedAd?.[key], value =>
        label + " " + (value == null || value === "" ? "未配置" : value + unit));
    }
  }
  return values.map(items => items.join("\n"));
}

function configDiffs({ features, homeLayout, configVersion }, others) {
  if (!others?.length) return [];
  // Fixed display order, independent of both the editing target and server order.
  const configs = versions.map(version => version.id === configVersion
    ? { ...version, homeLayout } : others.find(item => item.id === version.id)).filter(Boolean);
  const lines = values => configs.map(({ id, label }, i) => ({ id, label, value: values[i] }));
  const rows = [];
  if (configs.some(item => item.homeLayout?.ids?.join() !== homeLayout?.ids?.join())) {
    rows.push({ id: "_layout", label: "首页 · 发现更多",
      lines: lines(configs.map(item => describeLayout(item.homeLayout))) });
  }
  for (const settings of features) {
    const { id, label, icon } = settings;
    const values = diffLines(configs.map(item => item.byId ? item.byId.get(id) : settings));
    if (values[0]) rows.push({ id, label, icon, lines: lines(values) });
  }
  return rows;
}

module.exports = { comparisonConfigs, configDiffs };
