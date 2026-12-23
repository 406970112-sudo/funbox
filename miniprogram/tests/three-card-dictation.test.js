const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { chatMethods, chatData } = require("../packages/three-card/table/chat");
const { TableVoice } = require("../packages/three-card/table/voice");
const { dictating, startCapture } = require("../packages/three-card/table/voice-media");

const flush = () => new Promise(resolve => setImmediate(resolve));

function setup(t) {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 10000 });
  const sent = [], audio = [], auth = [], modals = [];
  const manager = {
    starts: [], stops: 0,
    start(opts) { this.starts.push(opts); this.onStart({ msg: "Ok" }); },
    stop() { this.stops++; },
    result(result) { this.onStop({ result, tempFilePath: "ignore.mp3", duration: 1000 }); },
    partial(result) { this.onRecognize({ result }); },
  };
  global.requirePlugin = name => {
    assert.equal(name, "WechatSI");
    return { getRecordRecognitionManager: () => manager };
  };
  global.wx = {
    getStorageSync() {}, setStorageSync() {}, showToast() {},
    getSetting(opts) { opts.success({ authSetting: { "scope.record": true } }); },
    requirePrivacyAuthorize(opts) { auth.push("privacy"); opts.success(); },
    authorize(opts) { auth.push(opts.scope); opts.success(); },
    showModal(opts) { modals.push(opts); opts.success({ confirm: false }); },
    onAudioInterruptionBegin(fn) { wx.interrupt = fn; },
    offAudioInterruptionBegin(fn) { if (wx.interrupt === fn) wx.interrupt = null; },
  };
  const room = {
    roomId: "a", code: "123456", members: [{ id: 1, name: "小满" }, { id: 2, name: "北辰" }],
    me: 0, chatEnabled: true, voiceEpoch: 1,
  };
  const page = {
    ...chatMethods, room, data: structuredClone(chatData), live: () => true,
    setData(patch, cb) { Object.assign(this.data, patch); cb?.(); },
    audio: { setMicActive(on) { audio.push(on); } },
    api: { storage: "me", async send(body) { sent.push(body); return { messages: [] }; } },
    sync() {},
  };
  page.chat = new TableVoice(page);
  const patch = {};
  page.observeTableChat(room, [], patch);
  page.setData(patch);
  page.openTableChat();
  t.after(() => {
    page.cancelChatDictation();
    if (dictating()) manager.onStop?.({ result: "" });
    delete global.wx;
    delete global.requirePlugin;
  });
  return {
    page, d: page.data, manager, sent, audio, modals, auth, tick: ms => t.mock.timers.tick(ms),
    tap() { return page.tapChatMic(); },
    edit(value, cursor = value.length) { page.editChat({ detail: { value, cursor } }); },
  };
}

test("同声传译只在牌桌分包声明，入口在常驻输入框右端", () => {
  const app = require("../app.json");
  assert.equal(app.plugins?.WechatSI, undefined);
  const plugins = app.subPackages.filter(p => p.plugins?.WechatSI);
  assert.deepEqual(plugins.map(p => p.root), ["packages/three-card"]);
  assert.equal(plugins[0].plugins.WechatSI.provider, "wx069ba97219f66d99");
  const markup = fs.readFileSync(__dirname + "/../packages/three-card/table/chat.wxml", "utf8");
  const start = markup.indexOf('wx:if="{{!quickOnly}}" class="chat-footer');
  assert.notEqual(start, -1);
  assert.doesNotMatch(markup.slice(0, start), /tapChatMic|chat-compose/);
  const footer = markup.slice(start);
  assert.match(footer, /<input value="{{chatDraft}}"[^]*?class="chat-mic"[^]*?catchtap="tapChatMic"[^]*?取消语音输入[^]*?bindtap="sendChatText"/);
  assert.doesNotMatch(footer, /longpress|longtap|touchmove|touchend|touchcancel|按住说话|上滑取消|松开取消|chatMicHold|chatMicDiscard/);
  assert.match(footer, /<text wx:elif="{{chatMic}}">取消<\/text>/);
});

test("轻点语音输入原位替换选区，停顿收尾，确认发送前不提交", async t => {
  const { page, manager, d, tap, edit, audio, modals, sent, tick, auth } = setup(t);
  edit("我还没走");
  page.chatKeyboardChange({ type: "focus", detail: { height: 280 } });
  wx.getSelectedTextRange = opts => opts.success({ start: 1, end: 3 });
  wx.getSetting = opts => opts.success({ authSetting: {} });
  page.captureChatSelection();
  await tap();
  assert.deepEqual(auth, ["privacy", "scope.record"]);
  assert.deepEqual(manager.starts, [{ lang: "zh_CN", duration: 15000 }]);
  assert.deepEqual(modals, []);
  manager.partial("想");
  tick(1250);
  manager.partial("想先");
  assert.equal(d.chatDraft, "我想先走");
  assert.equal(d.chatCursor, 3);
  assert.equal(d.chatKeyboard, 280);
  tick(1500);
  assert.equal(manager.stops, 0);
  tick(100);
  assert.equal(manager.stops, 1);
  assert.equal(d.chatMic, "ending");
  manager.result("准备先");
  assert.equal(d.chatDraft, "我准备先走");
  assert.equal(d.chatMic, "");
  assert.equal(d.chatCanSend, true);
  assert.deepEqual(audio, [true, false]);
  assert.deepEqual(sent, []);
  await page.sendChatText();
  assert.equal(sent.length, 1);
  assert.equal(sent[0].text, "我准备先走");
  assert.equal(sent[0].action, "chat");
  assert.doesNotMatch(JSON.stringify(sent), /ignore.mp3|tempFilePath|duration/);
  assert.equal(d.chatDraft, "");
});

test("再点麦克风立即撤回中间文字并恢复选区原稿，后续识别不能覆盖编辑", async t => {
  const { page, manager, d, tap, edit, tick, sent, audio } = setup(t);
  edit("我还没走");
  page.chatKeyboardChange({ type: "focus", detail: { height: 280 } });
  wx.getSelectedTextRange = opts => opts.success({ start: 1, end: 3 });
  page.captureChatSelection();
  await tap();
  manager.partial("想先");
  assert.equal(d.chatDraft, "我想先走");
  await tap();
  assert.equal(d.chatMic, "");
  assert.equal(d.chatDraft, "我还没走");
  assert.equal(d.chatLength, 4);
  assert.equal(d.chatCanSend, true);
  assert.equal(d.chatKeyboard, 280);
  assert.equal(manager.stops, 1);
  assert.deepEqual(audio, [true, false]);
  edit("我还没走呢");
  manager.partial("已经");
  manager.result("已经走了");
  tick(16000);
  assert.equal(d.chatDraft, "我还没走呢");
  assert.equal(manager.stops, 1);
  assert.equal(d.chatMicHint, "");
  assert.deepEqual(sent, []);
  assert.equal(dictating(), false);
});

test("无中间结果时再点取消，未取消则 15 秒自动结束，超长全文可编辑但不能发", async t => {
  const { page, manager, d, tap, tick, sent, edit } = setup(t);
  await tap();
  await tap();
  assert.equal(manager.stops, 1);
  manager.result("先等等");
  assert.equal(d.chatDraft, "");
  assert.equal(d.chatCanSend, false);
  assert.equal(d.chatMicHint, "");
  edit("先等等");
  await tap();
  tick(15000);
  assert.equal(manager.stops, 2);
  manager.result("等".repeat(78));
  assert.equal(d.chatLength, 81);
  assert.equal(d.chatDraft.length, 81);
  assert.equal(d.chatCanSend, false);
  await page.sendChatText();
  assert.equal(sent.length, 0);
  edit("可以了");
  assert.equal(d.chatCanSend, true);
});

test("授权中再点不补录，插件启动中再点也能取消并忽略迟到的结果", async t => {
  const { manager, d, tap, edit } = setup(t);
  edit("原稿");
  const permission = wx.requirePrivacyAuthorize;
  let pending;
  wx.requirePrivacyAuthorize = opts => { pending = opts; };
  const request = tap();
  await flush();
  await tap();
  pending.success();
  await request;
  assert.equal(manager.starts.length, 0);
  assert.equal(dictating(), false);
  wx.requirePrivacyAuthorize = permission;
  manager.start = () => {};
  manager.stop = () => {
    if (++manager.stops === 1) manager.onError({ retcode: -30012 });
    else manager.result("刚才说的");
  };
  await tap();
  assert.equal(d.chatMic, "starting");
  await tap();
  assert.equal(d.chatMic, "");
  manager.onStart();
  assert.equal(manager.stops, 2);
  assert.equal(d.chatDraft, "原稿");
  assert.equal(dictating(), false);
});

test("自动收尾期间仍可点取消，不重复停止，也不覆盖原稿", async t => {
  const { d, manager, tap, edit, tick } = setup(t);
  edit("@北辰 ");
  await tap();
  manager.partial("等等我");
  tick(1600);
  assert.equal(d.chatMic, "ending");
  await tap();
  assert.equal(d.chatMic, "");
  assert.equal(d.chatDraft, "@北辰 ");
  assert.equal(manager.stops, 1);
  manager.result("等等我。");
  assert.equal(d.chatDraft, "@北辰 ");
  assert.equal(dictating(), false);
});

test("录音中断或退后台时撤回本次输入，忽略迟到的结果", async t => {
  const { page, d, manager, tap, edit } = setup(t);
  edit("在吗");
  await tap();
  manager.partial("快");
  wx.interrupt();
  manager.result("中断");
  assert.equal(d.chatDraft, "在吗");
  await tap();
  manager.partial("新文字");
  page.pauseTableChat();
  assert.equal(d.chatOpen, false);
  assert.equal(d.chatDraft, "在吗");
  manager.result("迟到");
  assert.equal(d.chatDraft, "在吗");
  assert.equal(dictating(), false);
});

test("录音中点发送只提交可见内容，手动改字、取消和切换房间不被旧回调覆盖", async t => {
  const { page, manager, d, tap, edit, sent } = setup(t);
  await tap();
  manager.partial("我跟");
  await page.sendChatText();
  assert.equal(sent[0].text, "我跟");
  const late = manager.onStop;
  manager.result("我跟了");
  assert.equal(d.chatDraft, "");
  await tap();
  manager.partial("下次");
  late({ result: "晚到" });
  assert.equal(d.chatDraft, "下次");
  edit("下次再来");
  manager.result("下次改天");
  assert.equal(d.chatDraft, "下次再来");
  await tap();
  manager.partial("哦");
  page.clearChatDraft();
  manager.result("无效");
  assert.equal(d.chatDraft, "下次再来");
  await tap();
  manager.partial("！");
  const patch = {};
  page.observeTableChat({ ...page.room, roomId: "b" }, [], patch);
  page.setData(patch);
  manager.result("旧桌");
  assert.equal(d.chatDraft, "");
  assert.equal(d.chatOpen, false);
  assert.equal(sent.length, 1);
});

test("仅快捷语、授权被拒和授权期间退出都不能录音", async t => {
  const { page, manager, d, tap, modals } = setup(t);
  d.quickOnly = true;
  await tap();
  assert.equal(dictating(), false);
  d.quickOnly = false;
  wx.getSetting = opts => opts.success({ authSetting: { "scope.record": false } });
  await tap();
  assert.equal(modals.length, 1);
  assert.equal(d.chatMic, "");
  let pending;
  wx.getSetting = opts => { pending = opts; };
  const starting = tap();
  await flush();
  page.pauseTableChat();
  pending.success({ authSetting: { "scope.record": true } });
  await starting;
  assert.equal(dictating(), false);
  assert.equal(manager.starts.length, 0);
});

test("断网、空结果、超时和插件不可用保留原稿，错误只在输入栏提示", async t => {
  const { page, manager, d, tap, edit, tick, modals } = setup(t);
  edit("先写的");
  await tap();
  manager.partial("后写的");
  manager.onError({ retcode: -30008 });
  assert.match(d.chatMicHint, /网络/);
  assert.equal(d.chatDraft, "先写的");
  await tap();
  manager.result("");
  assert.match(d.chatMicHint, /没听清/);
  await tap();
  manager.partial("未完成");
  tick(1600);
  tick(5000);
  assert.match(d.chatMicHint, /超时/);
  assert.equal(dictating(), false);
  global.requirePlugin = () => { throw Error("unavailable"); };
  await tap();
  assert.match(d.chatMicHint, /暂不可用/);
  assert.equal(d.chatDraft, "先写的");
  assert.deepEqual(modals, []);
  page.dismissTableChat();
  tick(3000);
  assert.equal(d.chatMicHint, "");
});

test("房间开麦时须确认闭麦，等原生录音停止再启动插件，不误传帧也不自动复麦", async t => {
  const { page, manager, d, tap, modals } = setup(t);
  const recorder = {
    onStart(fn) { this.started = fn; }, onStop(fn) { this.stopped = fn; }, onError() {},
    onFrameRecorded(fn) { this.frame = fn; }, start() { this.started(); },
    stops: 0, stop() { this.stops++; },
  };
  wx.getRecorderManager = () => recorder;
  const roomVoice = page.chat;
  const frames = [];
  roomVoice.joined = true;
  roomVoice.mic = true;
  roomVoice.capture = { start() {}, frame(value) { frames.push(value); } };
  startCapture(roomVoice.capture);
  await tap();
  assert.equal(d.chatMic, "mute");
  assert.equal(roomVoice.mic, true);
  assert.equal(manager.starts.length, 0);
  const next = tap();
  await flush();
  assert.equal(recorder.stops, 1);
  assert.equal(roomVoice.mic, false);
  assert.equal(manager.starts.length, 0);
  recorder.stopped({});
  await next;
  assert.equal(manager.starts.length, 1);
  recorder.started();
  recorder.frame({ frameBuffer: new ArrayBuffer(2048) });
  assert.equal(recorder.stops, 1);
  assert.equal(frames.length, 0);
  await roomVoice.toggleMic();
  assert.equal(roomVoice.opening, null);
  recorder.stopped({});
  manager.result("牌友听不到");
  assert.equal(roomVoice.mic, false);
  assert.equal(d.chatDraft, "牌友听不到");
  assert.deepEqual(modals, []);
});
