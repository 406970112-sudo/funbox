const { calculateDraft, draftFields, boardRows, writeDraft, receiptDetails } = require("./score-editor");
const { submitScoreGifts, getGiftReceipt } = require("./score-api");
const { createClientActionId } = require("./score-ux");
const { parsePoints } = require("./score-format");
const haptics = require("./haptics");

// Never store credentials or names. A second tap after a timeout must reuse
// the original version, identity, action id and immutable allocation list.
function pendingKey(roomId, actor) {
  return `funboxPendingGiftV1:${roomId}:${actor}`;
}

function readPending(roomId, actor) {
  if (!roomId || !actor) return null;
  try {
    const op = wx.getStorageSync(pendingKey(roomId, actor));
    return op?.roomId === roomId && op.actor === actor && op.actionId &&
      Number.isSafeInteger(op.version) && op.version > 0 && Array.isArray(op.allocations) &&
      op.allocations.length && op.allocations.every(a => a?.toParticipantId && parsePoints(a.points)) ? op : null;
  } catch (_) {
    return null;
  }
}

function forgetPending(op) {
  if (!op || readPending(op.roomId, op.actor)?.actionId !== op.actionId) return;
  try { wx.removeStorageSync(pendingKey(op.roomId, op.actor)); } catch (_) {
    // On re-entry an old key can only be reconciled, never silently re-sent.
  }
}

function tableDraft(seats, recipients) {
  return seats.map(seat => ({
    ...seat, pointsInput: recipients.find(person => person.id === seat.id)?.pointsInput || "",
  }));
}

function canChange(page) {
  return (!page.data.managed || (page.data.canEditGifts && page.data.giver)) && !page.data.restoreDraft && !page.data.busy && !page.data.giftPending && !page.data.departedSeat;
}

const giftMethods = {
  resetGiftEdits() {
    this.stopQuickHold();
    this.giftEdits = [];
    this.setData({ canUndoGift: false });
  },

  updateGiftDraft(recipients, remember = true) {
    if (remember) {
      if (!canChange(this)) return;
      const edits = [];
      recipients.forEach((person, i) => {
        const previous = this.data.recipients[i];
        if (previous?.id === person.id && previous.pointsInput !== person.pointsInput) {
          edits.push({ id: person.id, value: previous.pointsInput || "" });
        }
      });
      if (!edits.length) return;
      if (!this.giftEdits) this.giftEdits = [];
      if (!this._quickHold?.recorded) {
        this.giftEdits.push(edits);
        if (this._quickHold) this._quickHold.recorded = true;
      }
      if (this.giftEdits.length > 60) this.giftEdits.shift();
    }
    const draft = calculateDraft(recipients, this.data.giver);
    const editingBoard = !!this.data.expandedId || !!draft.count;
    this.setData({
      recipients, ...draftFields(draft), canUndoGift: Boolean(this.giftEdits?.length),
      mahjongTableSeats: tableDraft(this.data.mahjongTableSeats, recipients),
      ...(this.data.isGeneral ? {
        editingBoard, boardRows: boardRows(this.data.participants, recipients, this.data.boardRows, editingBoard),
      } : {}),
      canSubmitGifts: draft.valid && !this.data.giftRosterReview && !this.data.giftPending,
      giftError: draft.error,
    });
    if (!this._quickHold) writeDraft(this, recipients);
  },

  recoverDraft(event) {
    const saved = this.data.restoreDraft;
    if (!saved) return;
    const restore = event.currentTarget.dataset.action === "restore";
    const values = new Map(restore ? saved.values : []);
    this.setData({ restoreDraft: null, giftRosterReview: restore && saved.changed ? "成员已变化，仅保留原成员的分数，请核对。" : "" });
    if (!restore && this.data.managed) {
      this.setData({ giver: null });
      this.updateGiftDraft([], false);
      return;
    }
    this.updateGiftDraft(this.data.recipients.map(p => ({ ...p, pointsInput: values.get(p.id) || "" })), false);
  },

  undoGiftDraft() {
    if (!canChange(this) || !this.giftEdits?.length) return;
    this.stopQuickHold();
    const edits = this.giftEdits.pop();
    const values = new Map(edits.map(edit => [edit.id, edit.value]));
    this.updateGiftDraft(this.data.recipients.map(person => values.has(person.id)
      ? { ...person, pointsInput: values.get(person.id) } : person), false);
    this.triggerGiftBump();
    const target = this.data.recipients.find(p => p.id === edits[0].id);
    this.showRoomToast(edits.length === 1 ? (target?.displayName || "该成员") + " 已退回 " + (edits[0].value || "0") + " 分" : "已恢复清空前的分数", "info");
    haptics.tapLight();
  },

  handleGiftInput(event) {
    const participantId = event.currentTarget.dataset.id;
    const value = String(event.detail.value || "").replace(/^0+/, "");
    this.updateGiftDraft(this.data.recipients.map(item => item.id === participantId ? { ...item, pointsInput: value } : item));
    return value;
  },

  applyQuickDelta(participantId, delta) {
    if (!canChange(this) || !participantId || !Number.isSafeInteger(delta) || delta === 0) return;
    const person = this.data.recipients.find(item => item.id === participantId);
    if (!person) return;
    const current = parsePoints(person.pointsInput);
    if (!current && String(person.pointsInput || "").trim()) {
      this.stopQuickHold();
      this.setData({ giftError: "请先修正或清空无效分数。" });
      return;
    }
    const next = (current || 0) + delta;
    if (next < 0) { this.stopQuickHold(); return; }
    if (next > 2147483647 || this.data.giftTotal + delta > 2147483647) {
      this.stopQuickHold();
      this.setData({ giftError: "本次给分已达上限，请调整分数。" });
      return;
    }
    if (!this._quickHold) haptics.tapLight();
    this.updateGiftDraft(this.data.recipients.map(item => item.id === participantId ? { ...item, pointsInput: next ? String(next) : "" } : item));
    this.triggerGiftBump();
  },

  quickAdjustGift(event) {
    const participantId = event.currentTarget.dataset.id || this.data.tableSelectedRecipientId;
    if (Date.now() < (this._ignoreQuickTap || 0)) return;
    this.applyQuickDelta(participantId, Number(event.currentTarget.dataset.delta));
  },

  startQuickHold(event) {
    const participantId = event.currentTarget.dataset.id || this.data.tableSelectedRecipientId;
    const delta = Number(event.currentTarget.dataset.delta);
    if (!canChange(this) || !participantId || !Number.isSafeInteger(delta) || delta === 0) return;
    this.stopQuickHold();
    const hold = this._quickHold = { point: event.touches?.[0], count: 0 };
    if (wx.createSelectorQuery && event.currentTarget.id) {
      const query = wx.createSelectorQuery();
      query.select("#" + event.currentTarget.id).boundingClientRect();
      query.exec(results => { hold.rect = results?.[0]; });
    }
    const tick = () => {
      if (this._quickHold !== hold || !canChange(this)) return this.stopQuickHold();
      this.applyQuickDelta(participantId, delta);
      if (this._quickHold === hold) this._quickHoldTimer = setTimeout(tick, Math.max(95, 300 - hold.count++ * 35));
    };
    haptics.tapLight();
    tick();
  },

  moveQuickHold(event) {
    const hold = this._quickHold;
    if (!hold) return;
    const p = event.touches?.[0], r = hold.rect;
    if (!p || event.touches.length !== 1 || (r
      ? p.clientX < r.left || p.clientX > r.right || p.clientY < r.top || p.clientY > r.bottom
      : !hold.point || Math.abs(hold.point.clientX-p.clientX)>12 || Math.abs(hold.point.clientY-p.clientY)>12)) this.stopQuickHold();
  },

  stopQuickHold() {
    clearTimeout(this._quickHoldTimer);
    this._quickHoldTimer = null;
    if (this._quickHold) {
      this._quickHold = null;
      this._ignoreQuickTap = Date.now() + 90;
      writeDraft(this, this.data.recipients);
    }
  },

  clearGiftRecipient(event) {
    const participantId = event.currentTarget.dataset.id;
    this.updateGiftDraft(this.data.recipients.map(item => item.id === participantId ? { ...item, pointsInput: "" } : item));
  },

  clearAllGifts() {
    this.updateGiftDraft(this.data.recipients.map(item => ({ ...item, pointsInput: "" })));
  },

  reviewGiftRecipients() {
    this.setData({ giftRosterReview: "" });
    this.updateGiftDraft(this.data.recipients, false);
  },

  clearGiftReceipt() {
    clearTimeout(this.giftReceiptTimer);
    this.giftReceiptTimer = null;
    if (this.data.giftReceipt) this.setData({ giftReceipt: null });
  },

  restorePendingGift(room, actor) {
    const op = readPending(room.id, actor);
    if (!op) return;
    if (room.status !== "active") {
      forgetPending(op);
      return;
    }
    this.giftOperation = op;
    this.setData({ giftPending: true, giftError: "上一笔给分等待核对。", canSubmitGifts: false });
    this.needsGiftCheck = true;
    return new Map(op.allocations.map(a => [a.toParticipantId, String(a.points)]));
  },

  releaseGift(op) {
    if (op !== this.giftOperation) return;
    forgetPending(op);
    this.giftOperation = null;
    this.needsGiftCheck = false;
    this.setData({ giftPending: false, giftChecking: false, giftError: "" });
  },

  async submitGifts() {
    const {room, recipients, giftRosterReview} = this.data;
    if (!canChange(this) || this.writesPaused() || room?.status !== "active" || giftRosterReview || this.giftOperation) return;
    const draft = calculateDraft(recipients, this.data.giver);
    if (!draft.valid) {
      this.setData({ giftError: draft.error || "请输入有效的正整数。" });
      return;
    }
    const allocations = draft.allocations;
    const op = { roomId: room.id, actor: this.currentParticipantId(room), version: room.version,
      giverId: this.data.giver?.id || "", before: this.data.self?.totalPoints, actionId: createClientActionId(), allocations };
    if (op.actor) {
      try { wx.setStorageSync(pendingKey(op.roomId, op.actor), op); } catch (_) {
        // The active page still retains the operation if local storage is full.
      }
    }
    this.giftOperation = op;
    try { if (this._draftKey) wx.removeStorageSync(this._draftKey); } catch (_) {}
    return this.sendGiftOperation(op);
  },

  async sendGiftOperation(op) {
    this.stopQuickHold();
    this.clearGiftReceipt();
    this.setData({ busy: true, errorMessage: "", giftError: "", feedback: "" });
    const original = { ...this.data.room, version: op.version };
    let room;
    try {
      room = await submitScoreGifts(this.credential, original, op.allocations, op.actionId, op.giverId);
      if (room?.id !== op.roomId || !Array.isArray(room?.participants) || !Number.isSafeInteger(room.version) ||
          (op.actor && (this.currentParticipantId(room) !== op.actor || !room.giftBatches?.[0]?.id || room.version <= op.version))) {
        return this.deferGift(op);
      }
    } catch (error) {
      if (op !== this.giftOperation || this.pageActive === false) return;
      if (error.isNetworkError || error.statusCode >= 500 || error.statusCode === 408 ||
          (this.data.giftPending && [401, 403, 429].includes(error.statusCode))) {
        return this.deferGift(op);
      }
      this.releaseGift(op);
      await this.handleMutationError(error, "giftError");
      if (this.data.departedSeat) {
        this.setData({ errorMessage: "本次给分未提交，你已离桌。", giftError: "" });
      } else if (this.data.giftRosterReview) {
        this.setData({ errorMessage: "", giftError: "本次给分未提交，牌友名单已更新。" });
      } else {
        this.setData({ canSubmitGifts: calculateDraft(this.data.recipients, this.data.giver).valid });
        writeDraft(this, this.data.recipients);
      }
      return;
    }
    // The POST response is the original receipt. Its latest batch is the
    // operation's own, even when a push already delivered a newer snapshot.
    await this.finishGift(op, room, room.giftBatches?.[0]?.id);
  },

  deferGift(op) {
    if (op !== this.giftOperation || this.pageActive === false) return;
    this.needsGiftCheck = true;
    this.setData({ busy: false, giftPending: true, canSubmitGifts: false, giftError: "回执未收到，请核对本次给分。" });
    return this.checkPendingGift();
  },

  async checkPendingGift() {
    const op = this.giftOperation;
    if (!op || !this.data.giftPending || this.data.giftChecking || this.data.busy || this.writesPaused()) return;
    this.needsGiftCheck = false;
    this.setData({ giftChecking: true, giftError: "" });
    try {
      const { room, giftBatchId } = await getGiftReceipt(this.credential, op.roomId, op.actionId);
      if (op !== this.giftOperation || this.pageActive === false) return;
      if (room?.id !== op.roomId || this.currentParticipantId(room) !== op.actor ||
          !Number.isSafeInteger(room.version) || !Array.isArray(room.participants)) throw new Error("房间数据无效");
      if (giftBatchId) {
        await this.finishGift(op, room, giftBatchId);
        return;
      }
      await this.applyRoom(room);
      if (op !== this.giftOperation) return;
      // Only a newer room version AND an explicit missing receipt make a
      // late commit impossible. Old servers omit the field entirely.
      if (giftBatchId === "" && room.version > op.version) {
        this.releaseGift(op);
        if (this.data.managed && !this.data.canEditGifts) {
          this.resetGiftEdits();
          this.setData({ giver:null, giverChoices:[], expandedId:"" });
          this.updateGiftDraft([], false);
          this.showRoomToast("本次未入账，记分权限已变更", "warn");
          return;
        }
        this.updateGiftDraft(this.data.recipients, false);
        this.setData({ giftError: "上一笔给分未入账，房间已变化，请重新核对。" });
      } else {
        this.setData({giftError: giftBatchId === "" ? "暂未查到入账记录，可重试原操作。" : "暂时无法核实，请查看记分记录或重试原操作。"});
      }
    } catch (_) {
      if (op === this.giftOperation) this.setData({ giftError: "暂时无法核实，请稍后再核对。" });
    } finally {
      if (op === this.giftOperation) this.setData({ giftChecking: false });
    }
  },

  retryPendingGift() {
    const op = this.giftOperation;
    if (!op || !this.data.giftPending || this.data.busy || this.data.giftChecking || this.writesPaused()) return;
    if ((this.data.managed && !this.data.canEditGifts) || this.data.room?.status !== "active" || op.roomId !== this.data.room.id ||
        op.actor !== this.currentParticipantId(this.data.room) || this.data.departedSeat) return;
    return this.sendGiftOperation(op);
  },

  async finishGift(op, room, batchId) {
    if (op !== this.giftOperation || this.pageActive === false) return;
    this.releaseGift(op);
    this.resetGiftEdits();
    this.setData({ giftRosterReview: "", expandedId: "", giver: null });
    this.updateGiftDraft(this.data.managed ? [] : this.data.recipients.map(person => ({ ...person, pointsInput: "" })), false);
    try {
      await this.applyRoom(room);
    } finally {
      this.setData({busy:false});
    }
    if (this.writesPaused() || this.data.room?.id !== room.id || this.data.room.status !== "active") return;
    const item = this.data.giftHistory.find(entry => entry.id === batchId);
    const canReverse = this.data.isHost && item?.canReverse;
    const points = op.allocations.reduce((sum, allocation) => sum + allocation.points, 0);
    this.clearGiftReceipt();
    if (!item?.reversed) haptics.notifySuccess();
    const { details, selfDelta } = receiptDetails(op,room.participants);
    const change = Number.isFinite(op.before) && selfDelta ? "我 " + op.before + " → " + (op.before+selfDelta) : "";
    this.setData({giftReceipt: { details, change, version: room.version, points, batchId: canReverse ? batchId : "", reversed: !!item?.reversed }});
    this.giftReceiptTimer = setTimeout(() => this.clearGiftReceipt(), canReverse ? 5000 : 2900);
  },
};

module.exports = { giftMethods, tableDraft };
