const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { layout, diagram } = require("../miniprogram/game/board");
const { create } = require("../miniprogram/game/engine");

let controller;
const storage = new Map();
global.wx = {
  getWindowInfo: () => ({ windowHeight: 752, windowWidth: 390, screenHeight: 844, safeArea: { bottom: 810 } }),
  setKeepScreenOn() {}, vibrateShort() {},
  getStorageSync: k => structuredClone(storage.get(k)),
  setStorageSync: (k, v) => storage.set(k, structuredClone(v)),
  removeStorageSync: k => storage.delete(k),
};
global.Page = config => { controller = config; };
require("../miniprogram/packages/junqi/table/index");

function open(t, params = {}) {
  const page = {
    ...controller, data: structuredClone(controller.data),
    setData(patch, cb) {
      for (const [key, value] of Object.entries(patch)) {
        const parts = key.replace(/\[(\d+)\]/g, ".$1").split(".");
        const field = parts.pop();
        const obj = parts.reduce((obj, k) => obj[k], this.data);
        obj[field] = value;
      }
      cb?.();
    },
  };
  page.onLoad(params);
  page.onShow();
  t.after(() => page.onUnload());
  return page;
}
const event = dataset => ({ currentTarget: { dataset }, detail: {} });
const tap = (p, point) => p.tapCell(event({ point }));
test.beforeEach(() => storage.clear());

test("首启模板、暗棋布阵、换位撤销与复用、提示、悔棋、保存及恢复", t => {
  const p = open(t);
  assert.equal(p.data.tplReady, true);
  assert.equal(p.data.tpl.layout.length, 7);
  p.startLobby();
  assert.equal(p.data.phase, "deploy");
  assert.ok(p.data.cells.slice(0,30).filter(Boolean).every(c => !c.glyph && c.hidden));
  const original = structuredClone(p.data.cells);
  tap(p, 30);
  tap(p, 32);
  assert.equal(p.data.changed, true);
  p.undoDeploy();
  assert.deepEqual(p.data.cells, original);
  p.saveFormation();
  p.shuffle();
  p.useFormation();
  assert.deepEqual(p.data.cells, original);
  p.deploy();
  p.hint();
  assert.ok(p.data.selected >= 0 && p.data.hintTo >= 0);
  tap(p, p.data.hintTo);
  assert.equal(p.data.canPlay, false);
  p.undo();
  assert.equal(p.data.count, 0);
  tap(p, 30);
  tap(p, 36);
  assert.equal(p.data.count, 1);
  const frame = p.current();
  p.back();
  assert.equal(p.data.resumePractice, true);
  p.resumeLocal();
  assert.deepEqual(p.current(), frame);
  p.openLiveReview();
  p.showFrame(0);
  assert.equal(p.data.step, 0);
  assert.deepEqual(p.data.cells, original);
  p.closeLiveReview();
  assert.deepEqual(p.current(), frame);
});

test("明棋对方先走、认输、战绩读回、轮换先手", t => {
  const p = open(t);
  p.lobbyChoose(event({ field: "variant", value: "open" }));
  p.lobbyChoose(event({ field: "first", value: "guest" }));
  p.startLobby();
  assert.equal(p.data.players[0].color, "blue");
  assert.equal(p.data.cells[0].hidden, true);
  p.deploy();
  assert.equal(p.data.cells[0].hidden, false);
  assert.equal(p.data.canPlay, false);
  p.applyMove({ from: 25, to: 21 });
  assert.equal(p.data.canPlay, true);
  assert.equal(p.data.canUndo, false);
  p.confirmAction(event({action: "resign"}));
  p.commitAction();
  assert.equal(p.data.phase, "result");
  assert.equal(p.data.score, "0 : 1");
  p.back();
  p.openHistory();
  assert.equal(p.data.records.length, 1);
  p.readRecord(event({index:0}));
  assert.equal(p.data.step, 1);
  p.shift(event({delta:-1}));
  assert.equal(p.data.step, 0);
  p.rematch();
  assert.equal(p.data.phase, "deploy");
  assert.equal(p.data.players[0].color, "red");
  assert.equal(storage.get("jq.records").length, 1);
});

test("翻棋牌背隐藏颜色与名称，二次落子确认及超时", t => {
  const p = open(t);
  p.lobbyChoose(event({field:"variant", value:"flip"}));
  p.lobbyChoose(event({field:"seconds", value:30}));
  p.startLobby();
  assert.ok(p.data.cells.filter(Boolean).every(c => c.glyph === "" && c.side === "neutral"));
  p.setPreference({ ...event({key:"confirm"}), detail:{value:true} });
  tap(p, 7);
  assert.equal(p.data.count, 0);
  tap(p, 7);
  assert.ok(p.data.cells[7].glyph);
  assert.equal(p.data.count, 1);
  p.deadline = Date.now() - 1;
  p.expired();
  assert.equal(p.data.reason, "走棋超时");
  assert.equal(p.data.won, true);
  assert.equal(storage.has("jq.practice"), false);
});

test("好友入座开局，示例房间加入，房间不会覆盖人机进度", t => {
  const p = open(t);
  p.startLobby();
  p.deploy();
  p.back();
  const saved = wx.getStorageSync("jq.practice");
  p.switchMode(event({mode:"create"}));
  p.startLobby();
  assert.equal(p.data.phase, "waiting");
  assert.ok(p.data.lobbyQr.length > 100);
  p.lobbyInviteGuest();
  p.startLobbyGame();
  p.deploy();
  assert.equal(p.data.online, true);
  p.finish("draw", "双方同意和棋");
  assert.deepEqual(wx.getStorageSync("jq.practice"), saved);
  p.back();
  p.openLobbySheet(event({lobby:"join"}));
  p.joinLobby();
  assert.ok(p.data.lobbyError);
  p.fillLobbyExample();
  p.joinLobby();
  assert.equal(p.data.lobbyRoom.owner, false);
  assert.equal(p.data.lobbyRoom.seats, 2);
});

test("扫码先校验邀请码，客方继承玩法和时限，先手视角对调", t => {
  const p = open(t);
  p.switchMode(event({ mode: "create" }));
  p.openLobbySheet(event({ lobby: "scan" }));
  const scan = result => {
    wx.scanCode = ({ success }) => success({ result });
    p.lobbyScan(event({}));
  };
  t.after(() => { delete wx.scanCode; });
  scan("junqi-demo:123456:open:30:host:2026");
  assert.equal(p.data.lobbySheet, "scan");
  assert.ok(p.data.lobbyError);
  scan("junqi-demo:123456:open:30:host");
  assert.equal(p.data.lobbySheet, "invite");
  p.joinLobby();
  assert.equal(p.data.lobbyRoom.code, "123456");
  assert.equal(p.data.draft.seconds, 30);
  assert.equal(p.data.draft.variant, "open");
  assert.equal(p.data.draft.first, "guest");
  p.startLobbyGame();
  assert.equal(p.data.players[0].color, "blue");
});

test("三种玩法完整对战到终局，逐手回放与实战完全一致", t => {
  const { choose } = require("../miniprogram/game/engine");
  for (const variant of ["dark", "open", "flip"]) {
    const p = open(t);
    p.lobbyChoose(event({ field:"variant", value:variant }));
    p.startLobby();
    if (p.data.phase === "deploy") p.deploy();
    const positions = [p.data.cells];
    // 最多 50 次翻棋、49 次交战，每段连续 60 手纯移动即和棋。
    while (p.data.phase === "playing" && positions.length <= 6000) {
      const move = choose(p.current(), 2);
      assert.ok(move);
      p.applyMove(move);
      positions.push(p.data.cells);
    }
    assert.equal(p.data.phase, "result");
    assert.ok(p.data.reason);
    p.back();
    p.openHistory();
    p.readRecord(event({ index:0 }));
    assert.equal(p.data.count + 1, positions.length);
    for (let step=0; step<positions.length; step++) {
      p.showFrame(step);
      assert.deepEqual(p.data.cells, positions[step]);
    }
  }
});

test("直达同样受入口开关和维护状态约束", t => {
  storage.set("jq.entry", { maintenance: true });
  const p = open(t, {placement:"home"});
  assert.equal(p.data.tplReady, false);
  assert.match(p.data.tplMessage,/维护/);
  storage.set("jq.entry", { enabled: false });
  p.retryTemplate();
  assert.equal(p.data.tplReady, false);
  storage.clear();
  p.retryTemplate();
  assert.equal(p.data.tplReady, true);
});

test("棋盘尺寸和路径，暗子信息不进入渲染层", () => {
  for (const [w,h] of [[320,504],[375,603],[390,752],[428,834],[768,950]]) {
    for (const phase of ["playing","deploy","result"]) {
      for (const online of [true,false]) {
        const area = layout({windowHeight:h, windowWidth:w}, {phase,online,showCoords:true});
        assert.ok(area.dx > 48 && area.dy > 21);
        assert.ok(area.width < w && area.height < h);
        assert.ok(area.paths.every(p => !p.style.includes("NaN")));
      }
    }
  }
  for (const c of diagram(create("dark"), true).filter(c => c?.hidden)) {
    assert.deepEqual(c, {glyph:"",hidden:true,side:"blue"});
  }
});

test("主包、分包只有小程序代码，模板与独立默认配置一致", () => {
  const root = path.join(__dirname, "../miniprogram");
  const files = fs.readdirSync(root, {recursive:true,withFileTypes:true}).filter(f=>f.isFile());
  for (const f of files) {
    assert.match(f.name, /\.(js|json|wxml|wxss)$/);
    const body = fs.readFileSync(path.join(f.parentPath,f.name),"utf8");
    assert.doesNotMatch(body, /data:(?:image|video|audio)\//i);
    if (f.name.endsWith(".json")) JSON.parse(body);
  }
  assert.deepEqual(require("../miniprogram/utils/template-defaults")["game.junqi"], require("../pilots/game.junqi.json"));
  assert.deepEqual(require("../miniprogram/utils/template-catalog"), require("../pilots/template-pages.json"));
});
