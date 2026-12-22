const { remindTurn } = require("../../../utils/haptics");

function turnClock(deadline, now, seconds = 30) {
  if (!deadline) return { left: null, progress: 0 };
  const left = Math.max(0, Math.ceil((deadline - now) / 1000));
  // 进度条用一秒走到目标宽度，显示「1 秒」时开始走向零。
  const progress = left >= seconds ? 100 : Math.max(0, left - 1) * 100 / seconds;
  return { left, progress };
}

function isMyTurn(room, holdem) {
  const hand = room?.hand;
  const player = hand?.players?.[room.me];
  return !!player && !room.viewer && !room.final && !room.rematch && !hand.vote &&
    !player.out && !player.folded && hand.turn === room.me && (!holdem || !!hand.legal);
}

function cancelTurnReminder(page) {
  clearTimeout(page.turnBuzzTimer);
  page.turnBuzzTimer = null;
}

// 牌桌和聊天共用一个回合进度。推送、轮询、校时回拨都不能重复触发已提醒的节点。
function updateTurnReminder(page, left, changed = false, silent = false) {
  if (changed) {
    cancelTurnReminder(page);
    page.turnReminderLevel = 0;
  }
  if (!isMyTurn(page.room, page.data.holdem) || left === 0 || !page.active) {
    cancelTurnReminder(page);
    return;
  }
  const urgent = left != null && left <= 5;
  const level = urgent ? 2 : 1;
  if (page.turnReminderLevel >= level) return;
  page.turnReminderLevel = level;
  if (silent || page.resuming) return;
  page.audio?.alert(urgent ? "clock" : "turn");
  const vibrated = remindTurn();
  if (!urgent || !vibrated) return;
  const seq = page.seq;
  page.turnBuzzTimer = setTimeout(() => {
    page.turnBuzzTimer = null;
    if (!page.live(seq) || !isMyTurn(page.room, page.data.holdem)) return;
    const remaining = page.room.hand.deadline - (Date.now() + page.offset);
    if (remaining > 0 && remaining <= 5000) remindTurn();
  }, 110);
}

module.exports = { turnClock, isMyTurn, updateTurnReminder, cancelTurnReminder };
