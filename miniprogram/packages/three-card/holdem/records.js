const { describe, standings, sign } = require("./view");
const { toast, gated } = require("./session");
const { errorText } = require("../../../utils/battle-api");

const recordMethods = {
  async read(command) {
    const seq = this.seq;
    const token = this.reading = {};
    this.setData({ reading: true, error: "" });
    try {
      const response = await this.api.send(command);
      if (!this.live(seq) || token !== this.reading) return;
      return response;
    } catch (e) {
      if (!this.live(seq) || token !== this.reading) return;
      if (gated(e)) return this.retryTemplate();
      const message = e.code === "score_not_found" ? "逐手明细已过期，仅保留汇总" : errorText(e);
      this.setData({ error: message });
      toast(message);
    } finally {
      if (token === this.reading) {
        this.reading = null;
        if (this.live(seq)) this.setData({ reading: false });
      }
    }
  },
  async myRooms(e) {
    const prior = e?.currentTarget?.dataset.more ? this.data.rooms : [];
    this.setData({ sheet: "rooms", rooms: prior, hasOlder: false });
    const result = await this.read({ action: "myRooms", cursor: prior.length });
    if (result) this.setData({
      hasOlder: !!result.more,
      rooms: prior.concat((result.rooms || []).map(r => ({ ...r, net: sign(r.totalNet) }))),
    });
  },
  chooseRoom(e) {
    const t = this.data.rooms[e.currentTarget.dataset.i];
    if (t) return this.historyTable(t.roomId, !!t.settlementId);
  },
  async historyTable(roomId, settled) {
    this.historyID = roomId;
    if (!settled) return this.records();
    const r = await this.read({ action: "statement", roomId });
    if (!r?.final) return;
    this.setData({
      sheet: "", mode: "final", rules: r.rules, limit: r.limit, title: r.title,
      final: standings(r.final, r.memberId), completed: r.completed,
    });
  },
  async scores(sheet = "scores") {
    if (!this.room || this.room.viewer) return;
    this.setData({ sheet, statement: null, moreOpen: false, error: "" });
    const r = await this.read({ action: "statement", roomId: this.room.roomId });
    if (r) this.setData({ statement: standings(r.statement, r.memberId) });
  },
  async records(e) {
    const roomId = this.room?.roomId || this.historyID;
    const prior = e?.currentTarget?.dataset.more ? this.data.history : [];
    this.setData({ sheet: "records", history: prior, hasOlder: false, moreOpen: false });
    const r = await this.read({ action: "records", roomId, beforeHandNo: prior[prior.length - 1]?.number || 0 });
    if (r) this.setData({ history: prior.concat((r.records || []).map(h => describe(h, r.memberId))), hasOlder: !!r.more });
  },
  async openDetail(e) {
    const roomId = this.room?.roomId || this.historyID;
    const r = await this.read({ action: "detail", handNo: e.currentTarget.dataset.n, roomId });
    if (r) this.setData({ sheet: "detail", detail: describe(r.detail, r.memberId) });
  },
  backToHistory() { this.setData({ sheet: "records" }); },
  poster() {
    const { final, title, anonymous } = this.data;
    if (!final) return;
    this.setData({
      posterRoom: { name: title, gameType: "holdem", settledAt: final.settledAt, handCount: final.completed },
      posterRows: final.rows.map((p, i) => ({
        name: anonymous ? "玩家 " + (i + 1) : p.name, rank: p.rank, totalPoints: p.totalNet, scoreText: p.net,
      })),
      posterOpen: true,
    });
  },
  closePoster() { this.setData({ posterOpen: false, posterRows: [], posterRoom: null }); },
};
module.exports = { recordMethods };
