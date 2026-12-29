const { navigateTo } = require("../../utils/page-entry");
const { watchFeatureEntries } = require("../../utils/feature-entries");
const { discoverPath } = require("../../utils/discover-entries");

const games = [
  { id: "gomoku", name: "五子棋", icon: "gomoku" },
  { id: "junqi", name: "军棋", icon: "junqi" },
  { id: "xiangqi", name: "中国象棋", icon: "xiangqi" },
  { id: "threeCard", name: "炸金花", icon: "battle-cards", game: "three-card" },
  { id: "holdem", name: "德州扑克", icon: "holdem" },
];

function canClaimAll(progress) {
  return progress?.pending > 0 && progress.batch?.length > 0;
}

function taskView(progress) {
  if (!progress) return null;
  const { dailyClaimed, dailyLimit, weekClaimed, weekLimit, pending, items } = progress;
  const batch = progress.batch || [];
  // Older rewards may be worth fewer points but still consume a full slot.
  const used = progress.dailySlots ?? items.filter(t => !t.weekly && t.claimed).length;
  const full = used >= 2 || dailyClaimed >= dailyLimit;
  const remaining = full ? 0 : 2 - used;
  const weekFull = weekClaimed >= weekLimit;
  const rows = items.map(task => {
    const { id, weekly, claimed, claimable, current, target } = task;
    const locked = !weekly && full;
    const detail = weekly ? (current >= target ? "已累计对战 " + current + " 天" : "再对战 " + (target - current) + " 天可领")
      : id === "first" ? "完成 1 局好友对战"
      : (id === "variety" ? "体验不同游戏 " : "累计对战 ") + current + "/" + target + (id === "variety" ? " 款" : " 局");
    return {
      ...task, detail, disabled: claimed || locked || (weekly && !claimable),
      icon: claimed ? "signed" : weekly ? "gift" : "coin",
      action: claimed ? "已领取" : locked ? "已达上限" : claimable ? "领取" : weekly ? "未完成" : id === "variety" ? "去体验" : "去对战",
    };
  });
  const daily = rows.filter(row => !row.weekly);
  const weekly = rows.filter(row => row.weekly);
  // All three choices can be eligible. Only the server's batch counts towards pending.
  const subtotal = group => group.reduce((sum, row) => sum + (batch.includes(row.id) ? row.reward : 0), 0);
  const dayPoints = subtotal(daily), weekPoints = subtotal(weekly);
  return {
    daily, weekly, remaining, allDone: daily.filter(row => row.claimable).length > remaining,
    canClaimAll: canClaimAll(progress),
    parts: [dayPoints && "每日 +" + dayPoints, weekPoints && "每周 +" + weekPoints].filter(Boolean).join(" · "),
    subtitle: weekFull ? "本周奖励已领满" : pending ? "完成好友对战领积分" : full ? "今日已领满 · 明天再来" : "完成好友对战领积分",
    action: pending ? "一键领取 +" + pending + " 积分" : weekFull ? "本周已领满 · 下周再来" : full ? "今日已领满 · 明天再来" : "暂无可领奖励",
  };
}

function gameChoices(entries, played, variety) {
  const available = games.filter(game => entries[game.id] === "visible")
    .map(game => ({ ...game, played: played.includes(game.game || game.id) }));
  const selected = (variety && available.find(game => !game.played)) || available[0];
  return { available, selected: selected && selected.id };
}

const taskActions = {
  showTaskRules() { this.setData({ taskDialog: "rules" }); },
  closeTaskDialog() {
    if (this.stopGames) this.stopGames();
    this.stopGames = null;
    if (this.data.taskDialog) this.setData({ taskDialog: "" });
  },
  keepTaskDialog() {},
  chooseTaskGame(e) {
    const selected = e.currentTarget.dataset.id;
    if (this.data.gameOptions.some(game => game.id === selected)) this.setData({ selected });
  },
  openTaskGame() {
    const { selected, gameOptions, taskDialog } = this.data;
    if (taskDialog !== "games" || !this.live(this.token) || !gameOptions.some(game => game.id === selected)) return;
    this.closeTaskDialog();
    navigateTo(wx, { url: discoverPath(selected, true), fail: () => wx.showToast({ title: "暂时无法进入对战", icon: "none" }) });
  },
  pickTaskGame(variety) {
    this.closeTaskDialog();
    this.setData({ taskDialog: "games", variety, gameOptions: [], selected: "", gameMessage: "正在加载对战…" });
    this.stopGames = watchFeatureEntries("discover", (entries, source) => {
      if (!this.live(this.token) || this.data.taskDialog !== "games") return;
      if (source === "cached" || source === "defaults") {
        if (this.data.gameOptions.length) this.setData({ gameOptions: [], selected: "", gameMessage: "正在加载对战…" });
        return;
      }
      const failed = source !== "live";
      const { available, selected } = gameChoices(failed ? {} : entries, this.data.wallet.tasks.games, variety);
      this.setData({ gameOptions: available, selected: selected || "",
        gameMessage: failed ? "加载失败，请稍后重试" : "暂无可用的好友对战" });
    });
  },
};

module.exports = { taskView, taskActions, gameChoices, canClaimAll };
