const { play } = require("./engine");
const { describe, variantName } = require("./board");
const { read, write } = require("../pages/discover/access");

function clock(ms) {
  return [Math.floor(ms / 60000), Math.floor(ms / 1000) % 60]
    .map(n => String(n).padStart(2, "0")).join(":");
}

function gameData(page, end = 0) {
  const { mode, variant, level, first, seconds, name } = page.data.draft;
  const moves = page.frames.slice(1).map(({ last }) => [last.from, last.to]);
  return {
    draft: { mode, variant, level, first, seconds, name },
    start: page.frames[0], moves, mine: page.mine, scores: page.scores,
    elapsed: page.elapsed(), left: Math.max(0, page.deadline - Date.now()), end,
    winner: page.current().winner, reason: page.current().reason,
  };
}

// Persist a single starting board and a compact move list. Rebuild and check
// every transition before trusting a saved position.
function restore(record) {
  if (!record || !record.start || record.start.board?.length !== 60 ||
      !variantName[record.draft?.variant] || !Array.isArray(record.moves)) return null;
  const frames = [record.start];
  for (const [from, to] of record.moves) {
    const next = play(frames[frames.length - 1], { from, to });
    if (!next) return null;
    frames.push(next);
  }
  return frames;
}

function log(frames, mine) {
  const rows = [], labels = ["开局"];
  for (let i = 1; i < frames.length; i++) {
    const move = describe(frames[i - 1], frames[i], mine);
    labels.push(move.full);
    if (i % 2) rows.push({ red: move.note, move: i, number: (i + 1) / 2 });
    else rows[rows.length - 1].black = move.note;
  }
  return { rows, labels };
}

function saveHistory(page) {
  const record = gameData(page, Date.now());
  const list = [record, ...read("records", [])].slice(0, 100);
  // Keep a single storage item comfortably under the 1 MB limit.
  while (list.length > 1 && JSON.stringify(list).length > 600000) list.pop();
  write("records", list);
}

function summary({ draft, end, winner, moves, elapsed }) {
  const friend = draft.mode === "friend", date = new Date(end);
  return {
    title: variantName[draft.variant] + " · " + (friend ? "好友对战" : "人机练习"),
    photo: friend ? "avatars/fox.jpg" : "avatars/cat.jpg",
    end, date: (date.getMonth() + 1) + "月" + date.getDate() + "日 " +
      [date.getHours(), date.getMinutes()].map(n => String(n).padStart(2, "0")).join(":"),
    ply: moves.length, duration: clock(elapsed),
    result: winner === "red" ? "胜利" : winner === "draw" ? "和棋" : "战败",
  };
}

const review = {
  openHistory() {
    this.stopReplay();
    this.archive = read("records", []);
    this.setData({ sheet: "history", records: this.archive.map(summary) });
  },
  readRecord(e) {
    const record = this.archive[e.currentTarget.dataset.index];
    const frames = restore(record);
    if (!frames) return this.toast("棋谱未能读取，请换一局");
    this.resetMatch();
    this.frames = frames;
    this.scores = record.scores;
    this.mine = record.mine;
    this.used = record.elapsed;
    this.setData({ draft: { ...this.data.draft, ...record.draft }, sheet: "" });
    this.prepareTable();
    this.finish(record.winner, record.reason, true);
  },
  openLiveReview() {
    if (this.data.phase !== "playing" || this.data.offer) return;
    this.closeSocial();
    this.clearEffects();
    this.notes = log(this.frames, this.mine);
    this.setData({ liveReview: true, notationRows: this.notes.rows });
    this.fit();
    this.showFrame(this.frames.length - 1);
  },
  closeLiveReview() {
    this.stopReplay();
    this.setData({ liveReview: false });
    this.fit();
    this.renderPosition();
  },
  toggleNotation() {
    this.setData({ notationOpen: !this.data.notationOpen });
    this.fit();
  },
  showFrame(step) {
    if (!this.notes || (!this.data.liveReview && this.data.phase !== "result")) return;
    const n = Math.min(this.data.count, Math.max(0, step));
    const state = this.frames[n];
    this.setData({
      step: n, notation: this.notes.labels[n], cells: this.visible(state),
      lastTo: state.last?.to ?? -1, lastFrom: state.last?.from ?? -1,
      selected: -1, hintTo: -1, marks: {}, pending: null,
    });
  },
  stopReplay() {
    clearInterval(this.replay);
    if (this.data.replaying) this.setData({ replaying: false });
  },
  toggleReplay() {
    if (this.data.replaying) return this.stopReplay();
    if (!this.data.count) return;
    if (this.data.step === this.data.count) this.showFrame(0);
    this.setData({ replaying: true });
    this.replay = setInterval(() => {
      this.showFrame(this.data.step + 1);
      if (this.data.step === this.data.count) this.stopReplay();
    }, 900);
  },
  shift(e) { this.stopReplay(); this.showFrame(this.data.step + Number(e.currentTarget.dataset.delta)); },
  jumpMove(e) { this.stopReplay(); this.showFrame(Number(e.currentTarget.dataset.step)); },
  previewStep(e) { this.stopReplay(); this.showFrame(e.detail.value); },
  seekStep(e) { this.previewStep(e); },
};

module.exports = { review, saveHistory, clock, log, gameData, restore };
