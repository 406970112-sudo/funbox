const { normalizePlayerNames, drawSeats } = require("../utils/party-logic");
const haptics = require("../../../utils/haptics");

// Mirror the centred, wrapping card rows in dealer.wxss. During shuffling
// each card converges on the same point, including a short final row.
function cardLayout(name, i, count) {
  const [width, height, gapX, gapY] = count === 2 ? [39, 54, 3.25, 0]
    : count > 4 ? [26.55, 37.5, 2.6, 4] : [34.65, 42.125, 3.25, 3.25];
  const columns = count > 4 ? 3 : 2;
  const row = Math.floor(i / columns);
  const rowSize = Math.min(columns, count - row * columns);
  const x = ((rowSize - 1) / 2 - i % columns) * (width + gapX);
  const y = count === 2 ? 0 : (0.5 - row) * (height + gapY);
  const otherX = x + width * (i % 2 ? -0.19 : 0.19);
  return {
    name, revealed: false,
    shuffle: "--x:" + x + "vw;--y:" + y + "vw;--split:" + otherX +
      "vw;--tilt:" + (i * 6 - 10) + "deg;--fan:" + (i % 2 ? -14 : 14) + "deg;",
  };
}

function blankHand(names) {
  return {
    playerCount: names.length, playerNames: names,
    seats: names.map((name, i) => cardLayout(name, i, names.length)),
    seatPhase: "idle", dealt: false, seatDone: false, dealerName: "",
    revealedCount: 0, popResult: false,
  };
}

function allRevealed(seats) {
  return {
    seats: seats.map(seat => ({ ...seat, revealed: true })),
    seatPhase: "idle", revealedCount: seats.length, seatDone: true,
    dealerName: seats.find(seat => seat.isDealer).name,
  };
}

const methods = {
  initPlayers() {
    this._roster = normalizePlayerNames([], 6);
    this.setData(blankHand(this._roster.slice(0, 4)));
  },

  pickPlayers() {
    if (this.data.seatPhase === "idle") this.showSheet("count", "选择人数");
  },

  selectPlayerCount(event) {
    const count = Number(event.currentTarget.dataset.count);
    if (this.data.seatPhase !== "idle" || !Number.isInteger(count) || count < 2 || count > 6) return;
    if (count !== this.data.playerCount) {
      const seen = new Set(this.data.playerNames);
      for (let i = this.data.playerCount; i < count; i++) {
        let id = i + 1;
        while (seen.has(this._roster[i])) this._roster[i] = "玩家 " + id++;
        seen.add(this._roster[i]);
      }
      this.setData(blankHand(this._roster.slice(0, count)));
      haptics.tapLight();
    }
    this.closeSheet();
  },

  editNames(event) {
    if (this.data.seatPhase !== "idle") return;
    const idx = Number(event?.currentTarget.dataset.index);
    this.showSheet("names", "编辑名单", {
      nameDraft: this.data.playerNames.map((name, i) => name === "玩家 " + (i + 1) ? "" : name),
      focusField: Number.isInteger(idx) ? "field-" + idx : "",
    });
  },

  onPlayerNameInput(event) {
    const idx = Number(event.currentTarget.dataset.index);
    this.setData({ ["nameDraft[" + idx + "]"]: event.detail.value, sheetError: "" });
  },

  saveNames() {
    if (this.data.sheet !== "names") return;
    const names = normalizePlayerNames(this.data.nameDraft, this.data.playerCount);
    if (new Set(names).size !== names.length) {
      this.setData({ sheetError: "昵称有重复，换一个更容易分清座次" });
      return;
    }
    this.closeSheet();
    if (names.every((name, i) => this.data.playerNames[i] === name)) return;
    this._roster.splice(0, names.length, ...names);
    this.setData(blankHand(names));
    this.showToast("名单已更新");
  },

  seatAction() {
    if (this.data.dealt && !this.data.seatDone) this.autoReveal();
    else this.shuffleSeats();
  },

  scheduleSeatTimer(callback, delay) {
    const pending = this._finalState;
    const id = setTimeout(() => {
      if (this._hidden || this._finalState !== pending) return;
      callback();
    }, delay);
    this._seatTimers.push(id);
  },

  shuffleSeats() {
    const { activeTab, seatPhase, seats, playerNames, playerCount, seatDone, dealt, sheet } = this.data;
    if (this._hidden || activeTab !== 2 || sheet || seatPhase !== "idle" || (dealt && !seatDone)) return;
    // Assign a random rank to each fixed player slot. The previous face stays
    // on the back of the flip until it is completely out of sight.
    const order = drawSeats(playerNames, playerCount);
    const next = seats.map(card => ({ ...card, ...order.find(s => s.name === card.name), revealed: false }));
    const result = {
      seats: next, seatPhase: "idle", dealt: true, seatDone: false,
      revealedCount: 0, dealerName: "", popResult: false,
    };
    haptics.tapMedium();
    if (this.data.reduceMotion) return this.setData(result);
    this._seatTimers = [];
    this._finalState = result;
    this.setData({
      ...result, seatPhase: "shuffling", reshuffling: seatDone,
      seats: seats.map(card => ({ ...card, revealed: false })),
    });
    this.scheduleSeatTimer(() => {
      this._finalState = null;
      this.setData(result);
      haptics.tapLight();
    }, seatDone ? 1250 : 950);
  },

  tapSeatCard(event) {
    const { activeTab, sheet, seatPhase, dealt, seats } = this.data;
    if (this._hidden || activeTab !== 2 || sheet || seatPhase !== "idle") return;
    if (!dealt) return this.editNames(event);
    const idx = Number(event.currentTarget.dataset.index);
    if (!seats[idx] || seats[idx].revealed) return;
    this.revealSeat(idx);
  },

  revealSeat(idx) {
    const seats = this.data.seats.slice();
    seats[idx] = { ...seats[idx], revealed: true };
    if (seats.every(card => card.revealed)) {
      this._finalState = null;
      this.setData({ ...allRevealed(seats), popResult: true });
      haptics.notifySuccess();
      this.triggerConfetti();
    } else {
      haptics.tapLight();
      this.setData({ seats, revealedCount: this.data.revealedCount + 1 });
    }
  },

  autoReveal() {
    const { seats, dealt, seatPhase, seatDone, activeTab, sheet } = this.data;
    if (this._hidden || activeTab !== 2 || sheet || !dealt || seatDone || seatPhase !== "idle") return;
    const queue = seats.map((_, i) => i).filter(i => !seats[i].revealed && !seats[i].isDealer);
    for (let i = queue.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [queue[i], queue[j]] = [queue[j], queue[i]];
    }
    const dealer = seats.findIndex(card => card.isDealer);
    if (!seats[dealer].revealed) queue.push(dealer);
    const result = allRevealed(seats);
    if (this.data.reduceMotion) {
      this.setData(result);
      haptics.tapMedium();
      return;
    }
    this._seatTimers = [];
    this._finalState = result;
    this.setData({ seatPhase: "revealing" });
    queue.forEach((idx, step) => {
      const delay = step === queue.length - 1 ? queue.length * 370 + 220 : step * 370;
      this.scheduleSeatTimer(() => this.revealSeat(idx), delay);
    });
  },

  copySeats() {
    if (!this.data.seatDone) return;
    const rows = this.data.seats.slice().sort((a, b) => a.order - b.order);
    const text = ["聚会决定器 · 抽签结果", ...rows.map(s =>
      s.seatLabel + "　" + s.name + (s.isDealer ? "（庄家 / 先手）" : ""))].join("\n");
    wx.setClipboardData({
      data: text,
      success: () => {
        if (this._hidden) return;
        wx.hideToast?.();
        haptics.tapLight();
        this.showToast("分座结果已复制");
      },
      fail: () => {
        if (!this._hidden) this.showSheet("copy", "分座结果", { copyText: text });
      },
    });
  },
};

module.exports = {
  data: { ...blankHand(normalizePlayerNames([], 4)), nameDraft: [] },
  methods,
};
