const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { build } = require('./build.cjs');

function session() {
  const html = build();
  const js = html.slice(html.indexOf('<script>') + 8, html.indexOf('const panels = Array.from('));
  let now = 0;
  const env = vm.createContext({
    Date: { now: () => now },
    setTimeout, clearTimeout, setInterval, clearInterval,
  });
  return {
    run(source) { return vm.runInContext(source, env); },
    advance(ms) { now += ms; },
    init() {
      this.run(js + '\nrender = toast = sound = () => {}; const panels = [];');
    },
  };
}
test('preview is a single page, with only versioned mini program media references', () => {
  const html = build();
  assert.doesNotMatch(html, /data:(?:image|audio)|;base64,|<script src|@import/);
  assert.match(html, /https:\/\/xwhub.cn\/miniprogram\/gomoku\/maple\.[a-f0-9]{40}\.jpg/);
  new vm.Script(html.split('<script>')[1].split('</script>')[0]);
});
test('the seeded move wins only after confirmation, and the five rings disappear on rewind', () => {
  const preview = session();
  preview.init();
  const { run } = preview;
  run("loadScene('play')");
  assert.equal(run('coord(s.selected)'), 'K8');
  assert.equal(run('coord(rules.suggest(s.game, "hard"))'), 'K8');
  run('tap(0, true)');
  assert.equal(run('s.game.moves.length'), 22);
  assert.equal(run('s.selected'), 0);
  run('tap(finishPoint, false); tap(finishPoint, true)');
  assert.equal(run('s.phase'), 'result');
  assert.equal(run('rules.winningLine(s.game).length'), 5);
  run('seek(22)');
  assert.equal(run('table.diagram(s.game, s.step).stroke'), '');
  assert.match(run('review(s.game, true)'), /白棋 J9/);
  run('seek(23)');
  assert.match(run('review(s.game, true)'), /黑棋 K8/);
});
test('previewing and moving the selection cannot reset the turn clock', () => {
  const preview = session();
  preview.init();
  const { run } = preview;
  run("loadScene('timer'); tap(2, true)");
  preview.advance(28500);
  run('tap(3, true)');
  assert.equal(run('rules.clocks(s.game,Date.now()).remaining'), 2);
  preview.advance(1500);
  run('tick()');
  assert.equal(run('s.game.reason'), '超时');
  assert.equal(run('s.game.winner'), 1);
  assert.equal(run('s.game.moves.length'), 22);
});
test('a practice game resumed from the lobby excludes time away', () => {
  const preview = session();
  preview.init();
  const { run } = preview;
  run("loadScene('timer')");
  preview.advance(5000);
  run('toEntry(true)');
  preview.advance(60000);
  run('resumeGame()');
  assert.equal(run('s.phase'), 'playing');
  assert.equal(run('rules.clocks(s.game, Date.now()).remaining'), 25);
});
