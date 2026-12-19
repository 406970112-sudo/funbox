const modes = { friend: '好友对战', ai: '人机练习', local: '双人同屏' };
const levels = { easy: '轻松', medium: '进阶', hard: '高手' };
const stoneName = { black: '黑棋', white: '白棋' };
const size = GOMOKU_BOARD_SIZE;
const gridIndex = p => getBoardIndex(p.row, p.col);
const point = i => ({ row: Math.floor(i / size), col: i % size });
const colorAt = i => i % 2 === 0 ? 'black' : 'white';
const clock = seconds => [Math.floor(seconds / 60), Math.floor(seconds % 60)]
  .map(n => String(n).padStart(2, '0')).join(':');

// Coordinates are 1-based only in the human-readable demonstration records.
const samples = {
  game: 'H8 H7 G7 I9 F10 F8 H10 G8 I7 H6 J9 K8 E7 G6 J6 J7',
  result: 'H8 G8 G7 I7 I9 J8 F9 H10 I6 H7 H9 F8 J6 H6 F6 E5 F7 H5 K9 L9 J7 G5 J10',
};
function sampleMoves(name) {
  return samples[name].split(' ').map((s, i) => ({
    col: s.charCodeAt(0) - 65, row: Number(s.slice(1)) - 1, stone: colorAt(i),
  }));
}

function makeForm() {
  return { mode: 'friend', title: '周末好友局', name: '小北', password: '856364',
    first: 'random', seconds: 0, level: 'medium' };
}

class Match {
  constructor(form, score = [0, 0], sample = '') {
    this.form = { ...form };
    this.score = [...score];
    this.me = form.first === 'random' ? (Math.random() < 0.5 ? 0 : 1) : Number(form.first);
    this.names = [form.name, form.mode === 'ai' ? '小橘 AI' : '小满'];
    this.moves = sample ? sampleMoves(sample) : [];
    this.elapsed = sample === 'result' ? [100, 106] : sample ? [84, 68] : [0, 0];
    this.used = 0;
    this.selected = null;
    this.hint = null;
    this.winner = null;
    this.line = [];
    if (sample === 'result') {
      this.line = getWinningLine(this.board, this.moves.at(-1));
      this.finish(0, '五连');
    }
  }
  get board() { return buildBoardFromMoves(this.moves); }
  get turn() { return this.moves.length % 2; }
  get side() { return this.turn === this.me ? 0 : 1; }
  get auto() { return this.form.mode !== 'local' && this.side === 1; }
  get total() { return this.elapsed[0] + this.elapsed[1]; }
  get remaining() { return Math.ceil(this.form.seconds - this.used); }
  get finished() { return this.winner !== null; }
  get canUndo() { return this.moves.length > (this.form.mode === 'local' ? 0 : this.me); }
  get label() {
    if (this.selected !== null) return '再点蓝圈落子';
    if (this.form.mode === 'local') return stoneName[colorAt(this.turn)] + '落子';
    return this.auto ? (this.form.mode === 'ai' ? '小橘思考中' : '等待好友落子') : '轮到你落子';
  }
  clearSelection() { this.selected = this.hint = null; }
  tap(index) {
    if (this.finished || this.auto || this.board[index] !== null) return false;
    if (this.selected === index) return this.place(point(index));
    this.hint = null;
    this.selected = index;
    return false;
  }
  showHint() {
    if (this.finished || this.auto) return;
    this.selected = null;
    this.hint = gridIndex(this.suggest('hard'));
  }
  finish(side, reason) {
    this.winner = side;
    this.reason = reason;
    if (side >= 0) this.score[side]++;
    this.clearSelection();
  }
  tick(delta) {
    if (this.finished) return;
    const { seconds } = this.form;
    const time = seconds ? Math.min(delta, seconds - this.used) : delta;
    this.elapsed[this.side] += time;
    this.used += time;
    if (seconds && this.used >= seconds) this.finish(1 - this.side, '超时');
  }
  place(pos) {
    if (this.finished || !pos) return false;
    const stone = colorAt(this.turn);
    const next = placeStone(this.board, pos, stone);
    if (!next) return false;
    const side = this.side;
    this.moves.push({ ...pos, stone });
    this.used = 0;
    this.clearSelection();
    this.line = getWinningLine(next, pos);
    if (this.line.length) this.finish(side, '五连');
    else if (isBoardFull(next)) this.finish(-1, '和棋');
    return true;
  }
  undo() {
    if (this.finished || !this.canUndo) return;
    const count = this.form.mode === 'local' || this.auto ? 1 : 2;
    this.moves.splice(-count);
    this.clearSelection();
    this.used = 0;
  }
  suggest(level) {
    return chooseAiMove(this.board, level, { aiStone: colorAt(this.turn) });
  }
}
