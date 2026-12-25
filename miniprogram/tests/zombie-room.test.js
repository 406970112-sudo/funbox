const test = require("node:test");
const assert = require("node:assert/strict");
const { API_BASE_URL } = require("../config/index");
const { Room } = require("../packages/zombie/room");

const invite = "i".repeat(32);
const token = "t".repeat(32);
const welcome = { type: "welcome", role: 0, invite, token, paired: false };
const guest = { ...welcome, token: "g".repeat(32), role: 1, paired: true };

function harness(t) {
  const sockets = [], events = [], timers = new Map(), listeners = new Set(), storage = {};
  let sequence = 0;
  t.mock.method(global, "setTimeout", (fn, ms) => {
    timers.set(++sequence, { fn, ms });
    return sequence;
  });
  t.mock.method(global, "clearTimeout", key => timers.delete(key));
  global.wx = {
    getStorageSync(key) { return storage[key]; },
    onNetworkStatusChange(fn) { listeners.add(fn); },
    offNetworkStatusChange(fn) { listeners.delete(fn); },
    connectSocket(options) {
      const task = {
        options, sent: [], closed: false,
        onOpen(fn) { this.open = fn; },
        onMessage(fn) { this.receive = msg => fn({ data: JSON.stringify(msg) }); },
        onError(fn) { this.fail = fn; },
        onClose(fn) { this.end = fn; },
        send({ data, complete, fail }) {
          this.sent.push(JSON.parse(data));
          this.sendFail = fail;
          if (complete) complete();
        },
        close() { this.closed = true; },
      };
      sockets.push(task);
      return task;
    },
  };
  const room = new Room({
    from: "home",
    onWelcome: info => events.push(["welcome", info]),
    onPresence: paired => events.push(["presence", paired]),
    onLost: (message, canResume) => events.push(["lost", message, canResume]),
    onMessage: (type, data) => events.push([type, data]),
    onEnd: () => events.push(["end"]),
  });
  t.after(() => { room.leave(); delete global.wx; });
  const tick = delay => {
    const [id, timer] = [...timers.entries()].find(([, v]) => v.ms === delay) || [];
    assert.ok(timer, "missing timer at " + delay);
    timers.delete(id);
    timer.fn();
  };
  return { room, sockets, events, storage, listeners, timers, tick };
}

test("双人房使用 API 的 WSS 域名和来源，凭据只进私有握手", t => {
  const { room, sockets, events, timers, listeners, storage } = harness(t);
  assert.equal(room.open(), true);
  assert.equal(room.open(), false);
  assert.equal(sockets.length, 1);
  const host = sockets[0];
  assert.equal(host.options.url, API_BASE_URL.replace("https:", "wss:") + "/miniprogram/zombie/ws?from=home");
  assert.deepEqual(host.options.header, { Origin: new URL(API_BASE_URL).origin });
  host.open();
  host.open();
  assert.deepEqual(host.sent, [{ type: "create" }]);
  assert.equal(room.send("frame", {}), false);
  host.receive(welcome);
  assert.deepEqual(events, [["welcome", { invite, paired: false, role: 0 }]]);
  assert.equal(room.send("kit", {}), false);
  host.receive({ type: "presence", paired: true });
  assert.equal(room.send("action", {}), false);
  assert.equal(room.send("frame", { tick: 3 }), true);
  assert.equal(room.send("kit", { skill: 1 }), true);
  assert.equal(room.send("kit", { text: "队".repeat(2800) }), false);
  assert.equal(room.send("frame", { text: "x".repeat(131072) }), false);
  assert.equal(room.send("frame", []), false);
  host.receive({ type: "action", data: { move: 1 } });
  host.receive({ type: "frame", data: {} });
  host.receive({ type: "kit", data: null });
  assert.deepEqual(events.slice(1), [["presence", true], ["action", { move: 1 }]]);
  assert.deepEqual(storage, {});
  room.leave();
  assert.equal(room.canResume, false);
  assert.deepEqual(host.sent.at(-1), { type: "leave" });
  assert.equal(host.closed, true);
  assert.equal(timers.size + listeners.size, 0);
  host.end();
  assert.equal(events.length, 3);
});

test("队员掉线只报告一次，自动重连原席位，旧帧和过期回调不能干扰新连接", t => {
  const { room, sockets, events, timers, listeners, tick } = harness(t);
  room.open(invite);
  const old = sockets[0];
  assert.deepEqual(old.options.header, { Origin: new URL(API_BASE_URL).origin });
  old.open();
  assert.deepEqual(old.sent, [{ type: "join", invite }]);
  old.receive(guest);
  assert.equal(room.send("frame", {}), false);
  assert.equal(room.send("action", { x: 4 }), true);
  old.fail({ errMsg: "reset" });
  old.end();
  assert.deepEqual(events.map(e => e[0]), ["welcome", "presence", "lost"]);
  assert.equal(events.at(-2)[1], false);
  assert.equal(events.at(-1)[2], true);
  assert.equal(old.closed, true);
  tick(1000);
  const current = sockets[1];
  assert.deepEqual(current.options.header, { Origin: new URL(API_BASE_URL).origin, "X-Zombie-Resume": "1" });
  current.open();
  assert.deepEqual(current.sent, [{ type: "resume", invite, token: guest.token }]);
  current.receive(guest);
  old.receive({ type: "ended" });
  old.receive({ type: "frame", data: { tick: -1 } });
  old.sendFail();
  current.receive({ type: "frame", data: { tick: 7 } });
  assert.deepEqual(events.slice(3), [["welcome", { invite, role: 1, paired: true }], ["frame", { tick: 7 }]]);
  current.receive({ type: "ended" });
  assert.equal(current.closed, true);
  current.end();
  assert.deepEqual(events.at(-1), ["end"]);
  assert.equal(room.canResume, false);
  assert.equal(timers.size + listeners.size, 0);
});

test("登录用户只凭同一身份恢复，隐藏页与主动离开都取消重试", t => {
  const { room, sockets, storage, events, timers } = harness(t);
  storage.accessToken = "account";
  storage.funboxUser = { id: "one" };
  room.open();
  sockets[0].open();
  assert.equal(sockets[0].options.header.Authorization, "Bearer account");
  sockets[0].receive(welcome);
  room.suspend();
  assert.equal(sockets[0].sent.length, 1);
  assert.equal(events.length, 1);
  assert.equal(room.canResume, true);
  storage.accessToken = "refreshed";
  room.resume();
  sockets[1].open();
  assert.equal(sockets[1].options.header.Authorization, "Bearer refreshed");
  sockets[1].receive(welcome);
  sockets[1].end();
  assert.equal(timers.size, 1);
  room.suspend();
  assert.equal(timers.size, 0);
  storage.funboxUser = { id: "different" };
  assert.equal(room.resume(), false);
  assert.equal(sockets.length, 2);
  assert.equal(events.at(-1)[2], false);
  assert.equal(room.canResume, false);
});

test("握手被拒或邀请无效时不会把 URL、身份或席位令牌带到界面", t => {
  const { room, sockets, events, timers } = harness(t);
  assert.equal(room.open("invalid"), false);
  assert.equal(sockets.length, 0);
  room.open(invite);
  sockets[0].options.fail({ errMsg: "Unexpected response code: 403 " + invite });
  assert.equal(events.at(-1)[2], false);
  room.open(invite);
  sockets[1].options.fail({ errMsg: "url not in domain list " + token });
  assert.match(events.at(-1)[1], /合法域名/);
  room.open(invite);
  sockets[2].open();
  sockets[2].receive({ type: "error", message: "小队已满" });
  assert.deepEqual(events.at(-1), ["lost", "小队已满", false]);
  assert.ok(!JSON.stringify(events).includes(token) && !JSON.stringify(events).includes(invite));
  assert.equal(timers.size, 0);
});

test("连接超时和网络中断的重试次数有界", t => {
  const { room, sockets, timers, listeners, tick } = harness(t);
  room.open();
  sockets[0].open();
  sockets[0].receive(welcome);
  for (const network of listeners) network({ isConnected: false });
  for (const delay of [1000, 2000, 4000]) {
    tick(delay);
    tick(12000);
  }
  assert.equal(sockets.length, 4);
  assert.equal(timers.size + listeners.size, 0);
  assert.equal(room.canResume, true);
  room.resume();
  room.leave();
  sockets.at(-1).open();
  assert.deepEqual(sockets.at(-1).sent, []);
  assert.equal(timers.size + listeners.size, 0);
});

test("暂停不续期，离线超过 90 秒不再用过期的凭据重连", t => {
  const { room, sockets, events } = harness(t);
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  room.open();
  sockets[0].open();
  sockets[0].receive(welcome);
  room.suspend();
  now += 89999;
  assert.equal(room.canResume, true);
  room.suspend();
  now++;
  assert.equal(room.resume(), false);
  assert.equal(events.at(-1)[2], false);
  assert.equal(sockets.length, 1);
});
