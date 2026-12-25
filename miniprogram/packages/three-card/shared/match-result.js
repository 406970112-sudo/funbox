const { seatAvatar } = require("../table/avatars");
const { assetUrl, cachedAsset } = require("../../../utils/online-assets");

const signed = n => (n > 0 ? "+" : "") + n;

function matchBreakdown(p) {
  const { reward = 0, spent = 0, bonus = 0 } = p;
  const delta = p.balance - p.initial;
  // 余额已包含喜钱、奖励和道具扣款。仅剔除牌局以外的两项。
  const totalNet = delta - reward + spent;
  return {
    reward, spent, totalNet, net: signed(totalNet), bonusText: signed(bonus),
    baseText: signed(totalNet - bonus), spentText: signed(-spent), deltaText: signed(delta),
  };
}

function standings(match, me) {
  const rows = Object.values(match.players).sort((a, b) => b.balance - a.balance || a.id - b.id);
  const final = !!match.done && !match.players[me]?.exit;
  let rank = 0;
  return rows.map((p, i) => {
    if (!i || p.balance !== rows[i - 1].balance) rank = i + 1;
    return {
      ...p, ...seatAvatar(p), ...matchBreakdown(p), rank, mine: p.id === me,
      champion: final && rank === 1, count: p.exitHand || match.completed,
    };
  });
}

function matchResult(room, holdem) {
  const { match, matchId, title } = room;
  const rows = standings(match, matchId);
  const mine = rows.find(p => p.mine);
  const unit = holdem ? "手" : "局";
  const exitSummary = rows.filter(p => p.exit === "timeout")
    .map(p => p.name + "（第 " + p.exitHand + " " + unit + "后）").join("、");
  const endedByCount = !!match.done && rows.filter(p => !p.exit).length < 2;
  const timeoutThisHand = rows.some(p => p.exit === "timeout" && p.exitHand === match.completed);
  return {
    title, unit, game: holdem ? "德州扑克" : "炸金花", completed: mine.count,
    settledAt: room.final?.settledAt || room.now, done: !!match.done,
    exited: !!mine.exit, exitSummary, endedByCount, timeoutThisHand, rows, mine,
    idle: room.final?.reason === "idle", excluded: room.final?.excluded || 0,
  };
}

// 海报和剪贴板共用白名单，绝不透传账户、结算记录、道具或邀请信息。
function publicRows(result, anonymous) {
  return result.rows.map((p, i) => ({
    name: anonymous ? "玩家 " + (i + 1) : p.name,
    rank: p.rank, totalPoints: p.totalNet, scoreText: p.net,
  }));
}

function posterData(data, anonymous) {
  const { matchResult: result, holdem, art, failedAvatars, avatarUrl, avatarFallbackUrl } = data;
  const room = {
    name: anonymous ? result.game + "战报" : result.exited ? "离场战绩" : result.title,
    gameType: data.sangong ? "sangong" : holdem ? "holdem" : "zhajinhua", pointsMatch: true, anonymous,
    handCount: result.completed, settledAt: result.settledAt,
  };
  const first = result.rows[0];
  if (!anonymous && result.rows[1]?.rank !== 1) {
    const mine = first.mine && avatarUrl && (!first.avatarUrl || avatarFallbackUrl === first.image);
    const preset = cachedAsset(first.presetKey);
    room.battle = {
      frame: art.champion || assetUrl("three-card/champion.png"),
      avatar: mine ? avatarUrl : failedAvatars[first.id]?.path || (!first.photo && preset) || first.image,
      fallback: mine ? avatarFallbackUrl || first.image : (first.photo && preset) || first.fallbackImage,
    };
  }
  return { room, rows: publicRows(result, anonymous) };
}

const resultMethods = {
  showMatchLedger() {
    const mine = this.data.matchResult?.mine || this.data.matchMine;
    if (!mine) return;
    this.setData({ matchLedgerOpen: true, matchLedger: matchLedger(mine, this.data.matchLeft) });
  },
  hideMatchLedger() { this.setData({ matchLedgerOpen: false, matchLedger: null }); },
  showMatchRecords() {
    if (!this.data.matchResult) return;
    if (this.data.holdem) return this.records();
    if (!this.matchRecords?.length) return this.showLastMatchHand();
    const totals = this.data.matchResult.rows.map(p => ({ ...p, netText: p.net, net: p.totalNet }));
    const rounds = this.matchRecords.map(h => ({
      number: h.number, winner: h.winners.map(i => h.players[i].name).join("、"), pot: h.pot,
    })).reverse();
    this.setData({ sheet: "scores", scoreTab: "players", totals, rounds });
  },
  showLastMatchHand() {
    const { mine, unit } = this.data.matchResult;
    const bonus = mine.lastBonus || 0;
    wx.showModal({
      title: "第 " + mine.count + " " + unit + "明细",
      content: "实际投入 " + mine.lastPaid + " 分，分得底池 " + mine.lastAward + " 分" +
        (this.data.holdem ? "" : "，喜钱 " + signed(bonus) + " 分") +
        "，本轮净分 " + signed(mine.lastAward - mine.lastPaid + bonus) + " 分。",
      showCancel: false, confirmText: "知道了",
    });
  },
  setMatchAnonymous(e) {
    const matchAnonymous = !!e.detail.value;
    const patch = { matchAnonymous };
    if (this.data.matchPoster) patch.matchPoster = posterData(this.data, matchAnonymous);
    this.setData(patch);
  },
  showMatchPoster() {
    if (this.data.matchResult) this.setData({ matchPoster: posterData(this.data, this.data.matchAnonymous) });
  },
  closeMatchPoster() { this.setData({ matchPoster: null }); },
  copyMatchStatement() {
    const { matchResult: result, matchAnonymous } = this.data;
    if (!result) return;
    const title = (matchAnonymous ? "好友对战" : result.title) + " · " + result.game +
      "积分赛 · " + result.completed + " " + result.unit;
    const lines = publicRows(result, matchAnonymous).map(p =>
      "第 " + p.rank + " 名　" + p.name + "　净分 " + p.scoreText);
    wx.setClipboardData({ data: [title, result.exited ? "离场时排名" : "全桌结算", ...lines].join("\n") });
  },
};

function matchLedger(mine, left) {
  const available = left[mine.id] ?? mine.balance;
  const charges = mine.charges || [];
  return {
    ...matchBreakdown(mine), initial: mine.initial, available, paid: mine.balance - available,
    charges, partial: charges.length > 0 && charges.reduce((sum, c) => sum + c.cost, 0) < mine.spent,
  };
}

module.exports = { standings, matchResult, matchLedger, resultMethods };
