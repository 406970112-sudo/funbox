const { updateScoringOptions, getScoreErrorMessage } = require("./score-api");
const { boardRows } = require("./score-editor");
const { dismissSheet } = require("./sheet-motion");
const haptics = require("./haptics");

const MAHJONG_VIEW_STORAGE_KEY = "funboxMahjongViewV2";

function readViewPreference() {
  try { return wx.getStorageSync(MAHJONG_VIEW_STORAGE_KEY) === "table" ? "table" : "list"; }
  catch (_) { return "list"; }
}

function visibleHistory(history, id) {
  return id ? history.filter(batch => batch.items.some(item =>
    item.fromParticipantId === id || item.toParticipantId === id)) : history;
}

const controls = {
  toggleEditor(event) {
    const id = event.currentTarget.dataset.id;
    if (this.data.managed && !this.data.giver) return this.selectGiver(id);
    if (this.data.busy || this.data.giftPending || this.data.restoreDraft ||
        !this.data.recipients.some(p => p.id === id)) return;
    this.stopQuickHold();
    const next = this.data.expandedId === id ? "" : id;
    const editingBoard = !!next || !!this.data.giftCount;
    const rows = boardRows(this.data.participants, this.data.recipients, this.data.boardRows, editingBoard);
    this.setData({ expandedId: next, editingBoard, boardRows: rows }, () => {
      if (next && this.data.expandedId === next) this.revealEditor(rows.findIndex(p => p.id === next));
    });
    haptics.tapLight();
  },
  changeGiver(event) {
    this.selectGiver(this.data.giverChoices[Number(event.detail.value)]?.id);
  },
  selectGiver(id) {
    const { managed, canEditGifts, giverChoices, busy, giftPending, restoreDraft, giftCount } = this.data;
    if (!managed || !canEditGifts || busy || giftPending || restoreDraft || giftCount) return;
    const giver = giverChoices.find(p => p.id === id);
    if (!giver) return;
    this.resetGiftEdits();
    this.setData({ giver, expandedId: "" });
    this.updateGiftDraft(giverChoices.filter(p => p.id !== id).map(p => ({ ...p, pointsInput: "" })), false);
    haptics.tapLight();
  },
  revealEditor(index) {
    if (!wx.createSelectorQuery || !wx.pageScrollTo || index < 0) return;
    const { scoreKeyboard, expandedId } = this.data;
    const query = wx.createSelectorQuery();
    query.select("#input-" + index).boundingClientRect();
    query.select(".score-dock").boundingClientRect();
    query.selectViewport().scrollOffset();
    query.exec(([editor, dock, viewport]) => {
      if (!editor || !dock || !viewport || this.data.scoreKeyboard !== scoreKeyboard ||
          this.data.expandedId !== expandedId || !this.pageVisible) return;
      const overlap = Math.min(editor.bottom - dock.top + 16, editor.top - 8);
      if (overlap > 0) wx.pageScrollTo({ scrollTop: viewport.scrollTop + overlap, duration: 150 });
    });
  },
  setKeyboard(event) {
    const height = Math.max(0, Number(event.detail.height) || 0);
    const index = event.currentTarget.dataset.index;
    this.setData({ scoreKeyboard: height }, () => {
      if (height) this.revealEditor(index);
    });
  },
  resetKeyboard() { if (this.data.scoreKeyboard) this.setData({scoreKeyboard:0}); },
  toggleCompact() {
    const compactBoard = !this.data.compactBoard;
    this.setData({ compactBoard });
    try { wx.setStorageSync("funboxCompactBoardV1",compactBoard); } catch (_) {}
  },
  openPanel(event) {
    const panel = event.currentTarget.dataset.panel;
    if (this.data.busy || !this.data.room) return;
    const players = this.data.participants.slice().sort((a,b) => a.seatOrder-b.seatOrder);
    this.stopQuickHold();
    this.setData({ panel, panelError:"", panelVersion:this.data.room.version,
      stepInputs:this.data.quickSteps.map(String), seatPlayers:players, seatPick:-1, seatOver:-1,
      recorderChoice:this.data.room.recorderId || "", filterId:"", historyLimit:20, historyMatches:this.data.giftHistory });
  },
  closePanel(event) {
    if (this.data.busy) return;
    this._seatDrag = null;
    dismissSheet(this, event, "panel", {panel:"",panelError:"",historyMatches:[],seatPlayers:[],filterId:""});
  },
  changeStep(event) {
    const steps = [...this.data.stepInputs];
    steps[Number(event.currentTarget.dataset.index)] = event.detail.value;
    this.setData({stepInputs:steps,panelError:""});
  },
  pickRecorder(event) {
    this.setData({recorderChoice:event.currentTarget.dataset.id});
  },
  filterHistory(event) {
    const filterId = event.currentTarget.dataset.id || "";
    this.setData({ filterId, historyLimit:20, historyMatches:visibleHistory(this.data.giftHistory,filterId) });
  },
  moreHistory() { this.setData({historyLimit:this.data.historyLimit+20}); },
  swapSeats(a,b) {
    const people = [...this.data.seatPlayers];
    if (!people[a] || !people[b]) return;
    [people[a],people[b]] = [people[b],people[a]];
    this.setData({seatPlayers:people,seatPick:-1,seatOver:-1});
    if (a!==b) haptics.tapLight();
  },
  pickSeat(event) {
    if (this._seatDrag || Date.now() < (this._skipSeatTap || 0)) return;
    const index = Number(event.currentTarget.dataset.index);
    if (this.data.seatPick >= 0) this.swapSeats(this.data.seatPick,index);
    else this.setData({seatPick:index});
  },
  startSeatDrag(event) {
    const from = Number(event.currentTarget.dataset.index);
    const drag = this._seatDrag = {from};
    this.setData({seatPick:from,seatOver:-1});
    haptics.tapMedium();
    wx.createSelectorQuery().selectAll(".order-seat").boundingClientRect(rects => {
      if (this._seatDrag === drag) drag.rects = rects;
    }).exec();
  },
  moveSeat(event) {
    const drag = this._seatDrag, p = event.touches?.[0];
    if (!drag?.rects || !p) return;
    const over = drag.rects.findIndex(r => p.clientX >= r.left && p.clientX <= r.right &&
      p.clientY >= r.top && p.clientY <= r.bottom);
    if (over !== this.data.seatOver) this.setData({seatOver:over});
  },
  endSeatDrag(event) {
    if (!this._seatDrag) return;
    const {from} = this._seatDrag;
    this._seatDrag = null;
    this._skipSeatTap = Date.now()+250;
    if (event.type === "touchend" && this.data.seatOver >= 0) this.swapSeats(from,this.data.seatOver);
    else this.setData({seatPick:-1,seatOver:-1});
  },
  async saveOptions() {
    const { room, panel, isHost, seatPlayers, recorderChoice, stepInputs, panelVersion } = this.data;
    if (!isHost || this.data.busy || this.writesPaused() || this.data.giftPending) return;
    if (panelVersion !== room.version) {
      this.setData({panelError:"房间已更新，请重新打开并核对。"});
      return;
    }
    let patch;
    if (panel === "seats") patch = { seatOrder: seatPlayers.map(p=>p.id) };
    else if (panel === "recorder") patch = { recorderId: recorderChoice };
    else if (panel === "steps") {
      const quickSteps = stepInputs.map(Number);
      if (new Set(quickSteps).size !== 4 || quickSteps.some(n => !Number.isInteger(n) || n<1 || n>9999)) {
        this.setData({ panelError:"请填写 4 个不同的整数，范围为 1 至 9999。" });
        return;
      }
      patch = {quickSteps};
    } else return;
    this.setData({busy:true,panelError:""});
    try {
      const next = await updateScoringOptions(this.credential,room,patch);
      if (this.pageActive === false) return;
      await this.applyRoom(next);
      this.setData({panel:""});
      this.showRoomToast("设置已同步至房间","success");
    } catch (e) {
      if (e.snapshot) await this.applyRoom(e.snapshot);
      this.setData({panelError:getScoreErrorMessage(e)});
    } finally { this.setData({busy:false}); }
  },
};
module.exports = { controls, visibleHistory, readViewPreference, MAHJONG_VIEW_STORAGE_KEY };
