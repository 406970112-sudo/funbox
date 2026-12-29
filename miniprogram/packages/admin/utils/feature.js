const { PLACEMENT_LABELS, AUDIENCE_LABELS } = require("./admin");

function placementLabel(feature, id) {
  if (feature.id === "rewarded-ad" && id === "points") return "积分任务";
  if (["gomoku", "xiangqi", "junqi"].includes(feature.id) && id === "home") return "首页卡片与回桌";
  return PLACEMENT_LABELS[id] || id;
}

function featureView(feature) {
  const placements = feature.placements || [];
  const visiblePlacements = feature.visiblePlacements || [];
  const audience = feature.audience || "all";
  return {
    ...feature,
    placements,
    visiblePlacements,
    audience,
    placementLabel: placements.map((id) => placementLabel(feature, id)).join(" · "),
    visibleLabel: visiblePlacements.length
      ? visiblePlacements.map((id) => placementLabel(feature, id)).join(" · ")
      : "未勾选展示位置",
    visibleCount: visiblePlacements.length,
    totalCount: placements.length,
    audienceLabel: AUDIENCE_LABELS[audience] || "所有人",
    audienceRestricted: audience !== "all",
    rewardHint: feature.id === "rewarded-ad" ? "在积分任务展示。关闭后隐藏入口，保留已领积分和次数"
      : feature.id === "share-rewards" ? "首页卡片和规则弹窗共用此入口。开放对象指邀请人。关闭或取消首页展示后，旧链接也暂停发分，已得积分保留"
      : feature.id === "add-guide" ? "登录后添加即赠 500 积分，每个账号限一次。关闭后暂停发放，已领记录保留" : "",
    maintenanceHint: feature.id === "rewarded-ad" ? "隐藏广告任务并暂停发放积分"
      : feature.id === "share-rewards" ? "显示维护提示，暂停分享领积分和旧链接发分"
      : feature.id === "add-guide" ? "显示维护提示，暂停发放积分"
      : feature.id === "joker" ? "暂停开新局，进行中的单人和好友对局可继续至结算"
      : ["mahjong", "poker", "general"].includes(feature.id) ? "暂停创建新牌局，进行中的牌局可继续" : "打开此功能时提示维护中",
    statusLabel: !feature.enabled ? "入口已关闭"
      : feature.maintenance ? "维护中" : visiblePlacements.length ? "已展示" : "未展示",
    tone: !feature.enabled ? "muted" : feature.maintenance ? "maintenance" : visiblePlacements.length ? "success" : "muted",
  };
}

function featurePayload(feature, changes = {}) {
  return {
    enabled: feature.enabled,
    visiblePlacements: feature.visiblePlacements,
    audience: feature.audience,
    maintenance: feature.maintenance,
    revision: feature.revision,
    ...(feature.id === "rewarded-ad" ? { rewardedAd: { ...feature.rewardedAd } } : {}),
    ...changes,
  };
}

module.exports = { featureView, featurePayload, placementLabel };
