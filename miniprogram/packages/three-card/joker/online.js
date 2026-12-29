const { requestId, errorText } = require('../table/api');
const { matchRun } = require('./session');

// A push may beat the HTTP response. Sequence numbers allow us to render each
// move once, without a remote score update clearing another player's selection.
module.exports = {
  retrySync() {
    if (!this.room) return;
    if (this.room.joker?.phase === 'finished') return this.receiveMatch(this.room);
    return this.sync(true);
  },
  receiveMatch(battle) {
    const old = this.run;
    let next;
    try {
      next = matchRun(battle, this.data.players, old);
    } catch {
      this.setData({ syncError:true, submitting:false });
      this.sendingMove = null;
      return;
    }
    const same = old?.id === next.id;
    const changed = !same || old.seq !== next.seq || old.state.phase !== next.state.phase;
    const done = !same || old.match.done !== next.match.done;
    const request = this.sendingMove;
    if (request && (changed || next.match.done)) this.stopSending();
    this.run = next;
    if (this.data.syncError) this.setData({syncError:false});
    if (!changed && !done) {
      this.setData({standings:next.standings});
      return;
    }
    if (!same) {
      this.dismissEffects();
      this.setData({match:next.match, report:null, posterOpen:false, challenge:null});
      this.render(next.state);
      if (next.seq === 0) this.sound('deal');
      return;
    }
    if (request && next.seq === request.seq && next.state.phase !== 'left') {
      const accepted = battle.joker.moves[next.seq - 1];
      this.afterMove(accepted);
      return;
    }
    // Reconnection, play on a different device, or the last friend finishing.
    if (this.committed && !changed) return;
    this.dismissEffects();
    this.render(next.state);
  },
  stopSending() {
    this.sendingMove = null;
    if (this.data.submitting) this.setData({submitting:false});
  },
  async sendMove(move) {
    if (!this.live() || this.sendingMove || !this.room || this.run.match.done) return;
    const api = this.api;
    const {code, version} = this.room;
    const jokerMove = { ...move, seed:this.run.state.seed, seq:this.run.seq + 1 };
    const request = { action:'move', requestId:requestId(), code, version, jokerMove };
    this.sendingMove = jokerMove;
    this.setData({submitting:true});
    const current = () => this.sendingMove === jokerMove && this.room?.code === code && this.api === api && this.live();
    try {
      const state = await api.send(request);
      if (!current()) return;
      this.roomReceive(state);
      if (current()) {
        this.stopSending();
        await this.sync(true);
      }
    } catch (error) {
      if (!current()) return;
      this.stopSending();
      if (['mini_feature_restricted','mini_feature_maintenance','unauthorized'].includes(error.code)) {
        return this.retryTemplate(error);
      }
      this.toast(errorText(error),'warn');
      // The server may have accepted the move despite a lost response.
      return this.sync(true);
    }
  },
};
