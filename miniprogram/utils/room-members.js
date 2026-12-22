const { formatScore } = require("./score-format");

const { dismissSheet } = require("./sheet-motion");

const sheetName = "roomMembers";

function rows(room, active, former, delayed, scored, battle, unseated = []) {
  const decorate = (p, index) => ({
    color: index % 6, position: p.removed || p.unseated ? 0 : index + 1,
    ...p,
    action: p.host || p.allowed ? "" : p.removed ? "allowRejoin" : p.scheduled ? "undoRemove" : "remove",
    actionLabel: p.removed ? "允许回房" : p.scheduled ? "撤销" : delayed && !p.unseated ? "局后移出" : "移出",
    subtitle: p.scheduled ? "本局结束后移出" : p.allowed ? "已允许回房" : p.subtitle,
  });
  return {
    version: room.version, battle, delayed, scored,
    active: active.map(decorate), former: former.map(decorate), unseated: unseated.map(decorate),
    note: delayed ? "在局成员将在本局结束后移出，结束前可撤销。"
      : scored ? "移出后保留分数和记录，照常结算。" : "移出后，成员再次加入需经你同意。",
  };
}

function battleRoster(room, view) {
  if (room.me !== 0 || room.final) return null;
  const delayed = room.hand?.turn >= 0;
  const totals = new Map(view.totals.map(p => [p.id, p.netText]));
  const active = view.members.map((p, i) => {
    const player = room.hand?.players[i];
    const status = delayed ? (player.folded ? "已弃牌" : player.out || "在局") : !i ? "已就位" : p.ready ? "已准备" : "未准备";
    return {
      ...p, host: !i, scheduled: !!room.scheduled?.includes(p.id),
      dot: !room.hand, waiting: !p.ready,
      subtitle: totals.has(p.id) ? status + " · 累计 " + totals.get(p.id) + " 分" : status,
    };
  });
  const former = (room.removedMembers || []).map(p => ({
    id: p.id, name: p.name, initial: Array.from(p.name)[0], removed: true, allowed: p.allowed,
    subtitle: totals.has(p.id) ? "累计 " + totals.get(p.id) + " 分" : "已移出",
  }));
  return rows(room, active, former, delayed, !!(room.completed || room.records?.length), true);
}

function scoreRoster(room, participants) {
  const mj = room.gameType === "mahjong";
  const scored = room.status === "active";
  const current = new Map(participants.map(p => [p.id, p]));
  const active = [], former = [], unseated = [];
  for (const p of room.participants) {
    const removed = p.status === "removed";
    if (!removed && p.status !== "active") continue;
    if (!removed && (p.seatStatus === "pending" || p.seatStatus === "left")) {
      const pending = p.seatStatus === "pending";
      unseated.push({ id: p.id, name: p.displayName, initial: Array.from(p.displayName)[0],
        unseated: true, pending, subtitle: pending ? "待入座" : "已离场" });
      continue;
    }
    const mark = current.get(p.id)?.seatMark || ["東","南","西","北"][p.mahjongSeat - 1];
    const seat = mj && mark ? mark + "位 · " : "";
    (removed ? former : active).push({
      id: p.id, name: p.displayName, host: p.role === "host", removed,
      initial: (mj && mark) || Array.from(p.displayName || "友")[0], tile: mj && !!mark,
      scheduled: p.removal === "scheduled", allowed: p.removal === "allowed",
      subtitle: seat + (scored ? "累计 " + formatScore(p.totalPoints) + " 分" : removed ? "已移出" : "已加入"),
    });
  }
  return rows(room, active, former, !!room.currentZhaJinHuaHand, scored, false, unseated);
}

function choiceFor(list, id, action) {
  const member = (action === "allowRejoin" ? list.former : list.active.concat(list.unseated))
    .find(p => String(p.id) === String(id) && p.action === action && !p.host);
  if (!member || !action) return null;
  const allow = action === "allowRejoin";
  const later = list.delayed && !allow && !member.unseated;
  const title = allow ? "允许「" + member.name + "」回房？"
    : (later ? "本局结束后移出" : "将") + "「" + member.name + "」" + (later ? "？" : "移出房间？");
  const note = allow ? (list.delayed ? "本局结束后" : "") + "对方可在有空位时重新加入，沿用原来的身份和分数。"
    : later ? "对方可以打完本局，结束前可撤销。"
    : list.minPlayers === 2 && list.active.length === 2 ? "移出后还需邀请一位牌友才能开局。"
    : list.battle && !list.minPlayers && list.active.length === 3 ? "移出后只剩 2 人，至少 3 人才能开局。"
    : "对方将立即离开房间。";
  return { member, action, version: list.version, title, note, allow, later,
    confirm: allow ? "允许回房" : later ? "确认局后移出" : "确认移出" };
}

function showMembers(page) {
  return { memberChoice: null, ...page.memberListVisible?.() };
}

const memberMethods = {
  openMemberPanel() {
    if (!this.data.memberList || this.data.busy || this.data.giftPending) return;
    this.stopQuickHold?.();
    const patch = this.data.memberList.battle ? { moreOpen: false, voicePanel: false } : { panel: "", historyMatches: [], seatPlayers: [] };
    this.setData({ ...patch, sheet: sheetName, ...showMembers(this), memberError: "" });
  },
  closeMemberPanel(event) {
    if (this.data.busy) return;
    if (this.data.memberChoice) return this.setData({ ...showMembers(this), memberError: "" });
    if (this.data.memberList?.battle) return this.dismiss();
    dismissSheet(this, event, "sheet", { sheet: "", memberError: "" });
  },
  chooseRoomMember(e) {
    const { id, action } = e.currentTarget.dataset;
    const { memberList, sheet, busy } = this.data;
    if (!memberList || sheet !== sheetName || busy) return;
    const choice = choiceFor(memberList, id, action);
    if (!choice) return;
    if (action === "undoRemove") return this.submitMemberChange(choice);
    this.setData({ memberChoice: choice, memberError: "" });
  },
  confirmMemberChange() {
    return this.submitMemberChange(this.data.memberChoice);
  },
  async submitMemberChange(choice) {
    const { memberList: list, sheet, busy, giftPending } = this.data;
    if (!list || !choice || busy || giftPending || sheet !== sheetName) return;
    const { action, member } = choice;
    if (choice.version !== list.version || !choiceFor(list, member.id, action)) {
      this.setData({ ...showMembers(this), memberError: "房间已变化，请重新选择成员。" });
      return;
    }
    const immediate = action === "remove" && !choice.later;
    const feedback = action === "allowRejoin" ? "已允许回房，请通知对方重新加入"
      : action === "undoRemove" ? "已撤销移出操作" : immediate ? "已移出" + member.name : "本局结束后将移出" + member.name;
    this.setData({ memberError: "" });
    const ok = await this.changeRoomMember(action, member.id);
    if (!ok) return;
    this.setData(this.data.sheet === sheetName ? showMembers(this) : { memberChoice: null });
    if (immediate && this.data.sheet === sheetName) this.closeMemberPanel();
    wx.showToast({ title: feedback, icon: "none" });
  },
};

module.exports = { memberMethods, battleRoster, scoreRoster, choiceFor };
