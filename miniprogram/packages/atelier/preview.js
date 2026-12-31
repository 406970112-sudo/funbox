const atelier = require("../../utils/atelier");
const { loadAsset } = require("../../utils/online-assets");
const board = require("./boards");
const { annual } = require("./reports");
const routes = {
  paws: "paws/index", fishing: "fishing/index", panda: "panda/index", zombie: "zombie/game/index",
  joker: "three-card/joker/index", sichuan: "three-card/sichuan/index", gomoku: "gomoku/table/index",
  xiangqi: "xiangqi/table/index", junqi: "junqi/table/index", notebook: "notebook/index/index", ledger: "gift-ledger/index",
};
const usageURL = p => !p.unavailable && routes[p.key] && "/packages/" + routes[p.key] + "?from=" + p.targetPlacement;
function tableOrigin() {
  const pages = typeof getCurrentPages === "function" ? getCurrentPages() : [];
  for (let i = pages.length - 2; i >= 0; i--) {
    if (pages[i].route === "packages/three-card/table/index") return { page: pages[i], delta: pages.length - i - 1 };
  }
  return null;
}
// A canvas callback or tap can reach the logic thread after its stage was replaced.
function currentStage(data, e) {
  const step = e?.currentTarget?.dataset?.step;
  return ["preview", "sent", "received"].includes(data.modal) && (step == null || Number(step) === data.step);
}
const previewActions = {
  artLoaded(e) {
    const { ready, inboxOnly, focus } = this.data;
    if (ready && !inboxOnly && String(e.detail.code) === focus?.code) this.setData({ artReady: true, artError: false });
  },
  artFailed(e) {
    const { ready, inboxOnly, focus } = this.data;
    if (ready && !inboxOnly && String(e.detail.code) === focus?.code) this.setData({ artReady: false, artError: true });
  },
  previewFailed(e) {
    if (currentStage(this.data, e)) this.setData({ previewError: true });
  },
  retryPreview(e) {
    // Only remount the artwork. A failed animation must never repeat the gift/order.
    if (this.data.previewError && currentStage(this.data, e)) this.setData({ previewError: false, step: this.data.step + 1 });
  },
  async play() {
    const { focus, year, step, busy, ready, modal, annualError, inboxOnly } = this.data;
    if (busy || !ready || !focus || inboxOnly || (modal && !(modal === "annual" && annualError))) return;
    if (focus.key === "year" && focus.owned && !focus.unavailable) {
      const visit = this.visit;
      const sequence = ++this.sequence;
      const current = () => this.live(visit) && sequence === this.sequence && this.data.modal === "annual";
      this.setData({ modal: "annual", annual: null, annualError: false });
      try {
        const record = await atelier.year({ id: focus.id, year });
        if (current()) this.setData({ annual: annual(record) });
      } catch (err) {
        if (!current()) return;
        if (err.statusCode === 401) return this.failed(err);
        this.setData({ annualError: true });
      }
      return;
    }
    if (focus.group === "pass") return this.open("/packages/atelier/index?view=mall&from=" + this._tplPlacement);
    if (focus.group === "look" && this.data.view === "detail") return this.setData({ step: step + 1 });
    this.setData({ modal: "preview", board: board(focus), step: step + 1, flip: false, marks: [false, false, false] });
  },
  onResize(event) {
    const { focus, modal, board: current } = this.data;
    if (modal === "preview" && focus?.key === "junqi" && current?.area) {
      this.setData({ board: board.resizeArmy(current, event.size) });
    }
  },
  sampleSurface(e) {
    // Chess and army chess bind the shared cell handler directly.
    if (!["junqi", "xiangqi"].includes(this.data.focus?.key)) this.tapCell(e);
  },
  tapCell(e) {
    const { focus, flip, board: previous, step } = this.data;
    if (this.data.modal !== "preview" || !previous || this.data.previewError) return;
    const point = e.currentTarget.dataset.point;
    if (previous.seen && !previous.cells[point]?.hidden) return;
    this.setData({ board: board(focus, !flip, previous, point), flip: !flip, step: step + 1 });
  },
  advance(e) {
    if (!currentStage(this.data, e) || this.data.previewError) return;
    this.setData({ step: this.data.step + 1, flip: !this.data.flip });
  },
  changeScene(e) {
    if (this.data.modal || !this.data.ready) return;
    this.setData({ scene: e.currentTarget.dataset.scene === "1", step: this.data.step + 1 });
  },
  nextChat() {
    if (this.data.modal || !this.data.ready || this.data.inboxOnly) return;
    this.setData({ chat: (this.data.chat + 1) % this.data.chats.length });
  },
  viewReceived(e) {
    if (!this.data.ready || !this.data.inboxOnly || this.data.modal || this.data.busy) return;
    const received = this.data.inbox[e.currentTarget.dataset.index];
    if (received) this.setData({ modal: "received", received, step: this.data.step + 1 });
  },
  mark(e) {
    if (this.data.modal !== "preview" || this.data.focus?.key !== "notebook") return;
    const marks = [...this.data.marks];
    const index = Number(e.currentTarget.dataset.index);
    marks[index] = !marks[index];
    this.setData({ marks });
  },
  avatarError(e) {
    const { src } = e.currentTarget.dataset;
    const { me, people, choices, selected } = this.data;
    const fallback = p => p && p.avatarUrl === src ?
      { ...p, avatarUrl: p.avatarFallbackUrl || "", avatarFallbackUrl: "" } : p;
    if (src && me?.avatarUrl === src) this.setData({ me: fallback(me) });
    if (src && people.some(p => p.avatarUrl === src)) {
      this.setData({ people: people.map(fallback), choices: choices.map(fallback), selected: fallback(selected) });
    }
  },
  stopVoice() {
    clearTimeout(this.voiceTimer);
    this.soundToken = null;
    this.voicePlayer?.destroy();
    this.voicePlayer = null;
    if (this.data.voicing) this.setData({ voicing: false });
  },
  async voice() {
    const p = this.data.focus;
    if (this.data.modal !== "preview" || (!p?.audio && p?.key !== "sichuan")) return;
    if (this.data.voicing) return this.stopVoice();
    const token = this.soundToken = {};
    this.setData({ voicing: true });
    const fail = () => {
      if (this.soundToken !== token) return;
      this.stopVoice();
      wx.showToast({ title: "音频加载失败，请重试", icon: "none" });
    };
    try {
      const url = await loadAsset(p.audio || (p.id.endsWith("-ice") ? "sichuan/m-hu.mp3" : "sichuan/f-hu.mp3"));
      if (this.soundToken !== token) return;
      if (!url || !wx.createInnerAudioContext) return fail();
      const player = this.voicePlayer = wx.createInnerAudioContext();
      player.onError(fail);
      player.onEnded(() => { if (this.soundToken === token) this.stopVoice(); });
      player.src = url;
      player.play();
      this.voiceTimer = setTimeout(() => this.stopVoice(), 15000);
    } catch (error) { fail(); }
  },
};
module.exports = { previewActions, usageURL, tableOrigin };
