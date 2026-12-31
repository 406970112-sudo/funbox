const test = require("node:test");
const assert = require("node:assert/strict");
const { acceptPageFeatures } = require("../utils/feature-entries");
const api = require("../utils/atelier");
const skins = require("../utils/atelier-skins");
const board = require("../packages/gomoku/table/board");
const junqi = require("../packages/junqi/match");
const { frame, playback, history } = require("../utils/junqi-replay");
const { play } = require("../packages/junqi/table/play");

test("棋盘只取对应栏位，维护、会员限制、切换账号和旧请求都不会保留装扮", async t => {
  let token = "first";
  global.wx = { getStorageSync: k => k === "accessToken" ? token : "", setStorageSync() {} };
  const page = { data: { step: 8 }, setData(data) { Object.assign(this.data, data); } };
  t.after(() => { skins.hide(page); delete global.wx; });
  const publish = (patch = {}) => acceptPageFeatures(token, {
    viewerRole: "normal",
    features: ["points-atelier", "points-extras"].map(id => ({
      id, enabled: true, maintenance: false, audience: "signed_in", visiblePlacements: ["points"],
      ...(patch[id] || {}),
    })),
  });
  const requests = [];
  t.mock.method(api, "state", () => new Promise(resolve => requests.push(resolve)));
  const subject = { equipped: {
    "skin-gomoku": "skin-gomoku-bloom", "skin-junqi": "skin-junqi-scan", "skin-xiangqi": "skin-xiangqi-seal",
  } };
  publish({ "points-extras": { audience: "vip" } });
  skins.show(page, "game.gomoku");
  assert.equal(requests.length, 0);
  publish();
  assert.equal(requests.length, 1);
  publish({ "points-extras": { maintenance: true } });
  requests.shift()(subject);
  await Promise.resolve();
  assert.ok(!page.data.atelierSkin);
  publish();
  requests.shift()(subject);
  await Promise.resolve();
  assert.equal(page.data.atelierSkin, "skin-gomoku-bloom");
  publish({ "points-atelier": { enabled: false } });
  assert.ok(!page.data.atelierSkin);
  skins.hide(page);
  publish();
  skins.show(page, "game.junqi");
  requests.shift()(subject);
  await Promise.resolve();
  assert.equal(page.data.atelierSkin, "skin-junqi-scan");
  token = "next";
  skins.show(page, "game.junqi");
  assert.ok(!page.data.atelierSkin);
  assert.equal(requests.length, 0);
  publish();
  skins.hide(page);
  requests.shift()(subject);
  await Promise.resolve();
  assert.ok(!page.data.atelierSkin);
  skins.show(page, "game.xiangqi");
  requests.shift()(subject);
  await Promise.resolve();
  assert.equal(page.data.atelierSkin, "skin-xiangqi-seal");
  assert.equal(page.data.step, 8);
});

test("樱落连珠按真实成线方向展开，长连和回看不固定成五枚", () => {
  const moves = [0, 15, 16, 30, 32, 45, 64, 60, 80, 75, 48];
  const game = { moves, reason: "五连" };
  const finished = board.diagram(game, moves.length);
  assert.deepEqual([0, 16, 32, 48, 64, 80].map(i => finished.stones[i].bloomDelay), [0, 92, 184, 276, 368, 460]);
  const prior = board.replayStep(game, moves.length, moves.length - 1);
  assert.ok(!prior.stroke && !prior.stones[48]);
  assert.ok(Object.values(prior.stones).every(s => s.bloomDelay == null));
  assert.deepEqual(board.replayStep(game, moves.length - 1, moves.length), finished);
});

test("雷达夜袭的扫光只使用公开的翻棋落点，双方视角回看保留未知军衔", t => {
  const game = junqi.localGame({ variant: "flip", first: "host", seconds: 0 }, 1000);
  junqi.localAction(game, "move", 1500, 6000);
  junqi.localAction(game, "move", 2000, 6001);
  const page = { data: { atelierSkin: "skin-junqi-scan", effects: true, motionClass: "" } };
  t.after(() => clearTimeout(page.effectTimer));
  for (const me of [0, 1]) {
    const online = { ...game, me, junqi: history(game) };
    online.frames = playback(online);
    const patch = play.effectPatch.call(page, online);
    assert.equal(patch.effect, "uncover");
    assert.equal(patch.animTo, me ? 58 : 1);
    for (const step of [2, 1, 0]) {
      const { cells } = frame(online, step);
      assert.equal(cells.filter(c => c?.glyph).length, step);
      assert.ok(cells.every(c => !c?.hidden || (c.side === "neutral" && !c.glyph)));
    }
  }
  page.data.motionClass = "motion-reduced";
  assert.equal(play.effectPatch.call(page, game).animTo, -1);
  page.data.motionClass = "";
  page.data.effects = false;
  assert.equal(play.effectPatch.call(page, game).animTo, -1);
});

test("军棋插画的禁点样式只在大厅生效，实战保留 60 格触点与正方形底图", t => {
  const fs = require("node:fs");
  const path = require("node:path");
  const style = name => fs.readFileSync(path.resolve(__dirname, "../packages/junqi/table", name + ".wxss"), "utf8");
  // Both the lobby illustration and the playable viewport use .jq-art.
  assert.doesNotMatch(style("lobby"), /(?:^|[},])\s*\.jq-art\s*\{[^}]*pointer-events:\s*none/m);
  assert.match(style("lobby"), /\.entry-art \.jq-art\s*\{[^}]*pointer-events:\s*none/);
  assert.match(style("match"), /\.viewport\.reading\s*\{[^}]*pointer-events:\s*none/);
  assert.match(style("index"), /width:\s*var\(--terrain-edge\);\s*height:\s*var\(--terrain-edge\)/);
  t.after(() => { delete global.wx; });
  for (const [windowWidth, windowHeight] of [[320, 500], [320, 568], [375, 724], [430, 838]]) {
    global.wx = { getWindowInfo: () => ({ windowWidth, windowHeight }) };
    const layout = atelierSkin => {
      const page = {
        game: { phase: "playing" }, data: { showCoords: true, atelierSkin },
        setData(patch) { Object.assign(this.data, patch); },
      };
      play.layoutBoard.call(page);
      return page.data.area;
    };
    const original = layout("");
    assert.equal(original.points.length, 60);
    for (const name of ["skin-junqi", "skin-junqi-scan"]) {
      const area = layout(name);
      assert.deepEqual(area.points, original.points);
      const edge = Number(area.style.match(/--terrain-edge:([\d.]+)px/)[1]);
      assert.ok(edge >= Math.max(area.width, area.height) * 2);
    }
  }
});
