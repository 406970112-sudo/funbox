const test = require("node:test");
const assert = require("node:assert/strict");
const { openVoiceHTTP } = require("../packages/three-card/table/voice-http");

const flush = () => new Promise(resolve => setImmediate(resolve));
const frame = n => Uint8Array.of(n).buffer;

async function connect(t, returnTask = true) {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 10000 });
  const requests = [], received = [], failures = [];
  global.wx = {
    arrayBufferToBase64: data => Buffer.from(data).toString("base64"),
    base64ToArrayBuffer: data => Uint8Array.from(Buffer.from(data, "base64")).buffer,
    request(options) {
      const task = {
        data: options.data,
        reply(data = {}) { options.success({ statusCode: 200, data }); },
        abort() { this.aborted = true; options.fail({ errMsg: "aborted" }); },
      };
      requests.push(task);
      if (returnTask) return task;
    },
  };
  const channel = openVoiceHTTP("ticket", event => received.push(event.data), error => {
    failures.push(error);
    channel.close();
  });
  t.after(() => { channel.close(); delete global.wx; });
  requests.shift().reply({ session: "active" });
  await flush();
  requests.shift().reply({ members: [{ seat: 0, mic: false }] });
  await flush();
  const poll = requests.shift();
  return { channel, requests, poll, received, failures, send: data => channel.send({ data }), tick: ms => t.mock.timers.tick(ms) };
}

for (const command of ["on", "off", "audio"]) {
  test("备用通道下行正常时也会发现上行超时并清理旧会话 " + command, async t => {
    const { requests, poll, received, failures, send, tick } = await connect(t);
    if (command !== "on") {
      send("on");
      requests.shift().reply();
      await flush();
    }
    send(command === "audio" ? frame(1) : command);
    const upload = requests.shift();
    tick(2900);
    poll.reply({ frames: ["AAEB"] });
    await flush();
    const nextPoll = requests.shift();
    assert.equal(received.length, 2);
    assert.equal(failures.length, 0);
    if (command !== "off") send(frame(2));
    tick(100);
    await flush();
    assert.equal(failures.length, 1);
    assert.match(failures[0].message, /timeout/i);
    assert.ok(upload.aborted && nextPoll.aborted);
    upload.reply();
    nextPoll.reply({ frames: ["AAEB"] });
    tick(20000);
    await flush();
    assert.equal(failures.length, 1);
    assert.equal(received.length, 2);
    assert.deepEqual(requests.map(r => r.data), [{ action: "close", session: "active" }]);
  });
}

test("上传串行且每次独立计时，丢弃旧帧，退出不触发超时", async t => {
  const { requests, failures, send, channel, tick } = await connect(t, false);
  send("on");
  const mic = requests.shift();
  tick(2600);
  send(frame(1));
  tick(250);
  send(frame(2));
  assert.equal(requests.length, 0);
  mic.reply();
  await flush();
  assert.deepEqual(requests.shift().data.frames, ["Ag=="]);
  tick(2900);
  channel.close();
  tick(20000);
  await flush();
  assert.deepEqual(failures, []);
  assert.deepEqual(requests.map(r => r.data.action), ["close"]);
});

test("只确认实际提交成功的开关麦操作，合并待发请求后旧回调不能冒认", async t => {
  const { requests, channel, failures } = await connect(t);
  const confirmed = [];
  const enqueue = (data, id) => channel.send({ data, success: () => confirmed.push(id) });
  enqueue("on", 1);
  const initial = requests.shift();
  enqueue("off", 2);
  enqueue("on", 3);
  enqueue(frame(1), 4);
  assert.deepEqual(confirmed, []);
  initial.reply();
  await flush();
  assert.deepEqual(confirmed, [1]);
  const next = requests.shift();
  assert.deepEqual(next.data, { action: "send", session: "active", mic: true });
  next.reply();
  await flush();
  assert.deepEqual(confirmed, [1, 3]);
  requests.shift().reply();
  await flush();
  enqueue("off", 5);
  requests.shift().reply();
  await flush();
  assert.deepEqual(confirmed, [1, 3, 5]);
  enqueue("on", 6);
  const late = requests.shift();
  channel.close();
  late.reply();
  await flush();
  assert.deepEqual(confirmed, [1, 3, 5]);
  assert.deepEqual(failures, []);
});
