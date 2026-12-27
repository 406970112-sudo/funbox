require("./helpers/native-controller.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");

let page;
global.Page = value => { page = value; };
require("../packages/friends/chat/index");
const chat = page;
require("../packages/friends/group/index");
const group = page;
delete global.Page;
const { merge, describe, activity, view, stickers } = require("../packages/friends/chat-model");
const { person } = require("../packages/friends/chat-common");
const flush = () => new Promise(resolve => setImmediate(resolve));
const event = dataset => ({ currentTarget: { dataset } });
const me = { id: "me", name: "阿树" }, other = { id: "peer", name: "小鹿", alias: "私人备注", nickname: "群昵称" };
const thread = { groupId: "room", writable: true, group: { id: "room", role: "owner", name: "测试群", members: [me, other], memberCount: 2 } };
const text = (id, value) => ({ id, text: value, kind: "text", senderId: "peer", sender: other, createdAt: 1234567 });
function mount(t, definition = chat, route = { groupId: "room" }) {
  const requests = [], notices = [], storage = new Map([["accessToken", "current"]]);
  const app = {};
  global.getApp = () => app;
  global.wx = {
    getStorageSync: key => storage.get(key), setStorageSync: (key, value) => storage.set(key, value), removeStorageSync: key => storage.delete(key),
    request: req => requests.push(req), showToast: opts => notices.push(opts.title),
    showModal(opts) { opts.success({ confirm: true }); }, setNavigationBarTitle() {},
  };
  const p = { ...definition, data: structuredClone(definition.data),
    setData(patch, cb) { Object.assign(this.data, patch); cb?.(); } };
  t.after(() => { p.onHide(); delete global.wx; delete global.getApp; });
  p.onLoad(route);
  p.onShow();
  function reply(data, statusCode = 200) {
    const req = requests.shift();
    assert.ok(req);
    req.success({ data, statusCode });
    return req;
  }
  reply({ me, friends: [other] });
  return { p, requests, notices, storage, reply };
}
async function open(t, messages = []) {
  const ctx = mount(t);
  ctx.reply({ thread, messages });
  await flush();
  assert.equal(ctx.p.data.loaded, true);
  return ctx;
}

test("group mention serializes public nickname and id, skips forged @all and keeps retries idempotent", async t => {
  const { p, requests, reply, storage } = await open(t);
  p.mention(event({ id: other.id }));
  assert.equal(p.data.draft, "@群昵称 ");
  assert.equal(storage.get("friend-chat-me-draft-groupId=room"), "@群昵称 ");
  p.send();
  await flush();
  const first = requests[0].data;
  assert.deepEqual(first.mentions, [other.id]);
  assert.ok(!JSON.stringify(first).includes(other.alias));
  requests.shift().fail({ errMsg: "offline" });
  await p.queue;
  assert.match(p.data.rows[0].failed, /网络/);
  p.resend(event({ key: first.clientId }));
  await flush();
  const second = reply({ ...first, id: 1, senderId: me.id, sender: me });
  await p.queue;
  assert.deepEqual(first, second.data);
  assert.equal(p.data.rows.length, 1);
  p.data.admin = false;
  p.saveDraft("@所有人 明天见");
  p.send();
  await flush();
  assert.deepEqual(requests[0].data.mentions, []);
});

test("late messages cannot populate another account or a closed page", async t => {
  const { p, storage, reply } = mount(t);
  storage.set("accessToken", "changed");
  reply({ thread, messages: [text(1, "secret")] });
  await flush();
  assert.deepEqual(p.data.rows, []);
  assert.equal(p.data.loaded, false);
});

test("old pages merge in order, a recalled message cannot reappear in a quoted preview", () => {
  const old = text(1, "撤回内容");
  const rows = merge([old, text(2, "reply")], [{ ...old, revoked: true }], true);
  assert.deepEqual(rows.map(r => r.id), [1,2]);
  assert.equal(describe(rows[0]), "消息已撤回");
  const ctx = { me, people: [person(other)], selected: [], messages: rows, files: {}, originals: {} };
  const preview = view({ ...rows[1], replyId: 1 }, ctx);
  assert.equal(preview.quoted, "");
  assert.equal(view(rows[0], ctx).text, undefined);
  assert.equal(stickers.length, 37);
  assert.ok(stickers.every(x => require("../config/asset-seed")[x.src]));
});

test("draft recovery appends, and revoked sources cannot be forwarded", async t => {
  const { p, requests } = await open(t, [{ ...text(1, ""), senderId: me.id, revoked: true }]);
  p.originals[1] = "撤回前";
  p.saveDraft("新内容");
  await p.restore(event({ id: 1 }));
  assert.equal(p.data.draft, "新内容\n撤回前");
  p.startForward([1]);
  assert.equal(requests.length, 0);
});

test("forwarding retries only failed destinations and does not copy the source text", async t => {
  const { p, requests, reply } = await open(t, [text(1, "原文")]);
  p.startForward([1]);
  reply({ friends: [other] });
  reply({ threads: [thread] });
  await flush();
  p.pickTarget(event({ key: "upeer" }));
  p.pickTarget(event({ key: "groom" }));
  p.data.note = "附言";
  p.checkForward();
  p.sendForward();
  assert.equal(requests[0].data.toPeerId, "peer");
  assert.equal(requests[0].data.text, "附言");
  assert.deepEqual(requests[0].data.messageIds, [1]);
  reply({ ok: true });
  await flush();
  const failed = reply({ error: "forbidden" }, 403);
  await flush();
  assert.equal(p.data.shortlist.length, 1);
  p.sendForward();
  assert.equal(requests[0].data.clientId, failed.data.clientId);
  assert.equal(requests[0].data.toGroupId, "room");
  reply({ ok: true });
  await flush();
  assert.equal(p.data.panel, "");
});

test("a failed poll stays editable and the UI waits for server acknowledgement", async t => {
  const msg = { ...text(2,"晚饭"), kind: "poll", options: ["火锅","烧烤"], votes: { peer: [0,1] }, multiple: true };
  const { p, requests } = await open(t,[msg]);
  p.showActivity(msg);
  p.vote(event({ index: 0 }));
  p.vote(event({ index: 1 }));
  p.updateActivity(event({ key: "vote" }));
  assert.deepEqual(requests[0].data.choices, [0,1]);
  requests.shift().fail({ errMsg: "offline" });
  await flush();
  assert.equal(p.data.panel, "activity");
  assert.equal(p.data.activity.count, 1);
  assert.deepEqual(p.data.choices, [0,1]);
  assert.deepEqual(activity(msg, [other], me.id).rows.map(r => r.percent), [100,100]);
});

test("group invitations include only selected friends and keep a stable creation id", async t => {
  const { p, requests } = mount(t, group, { pick: other.id });
  await flush();
  p.create();
  const command = requests.shift();
  assert.equal(command.data.action, "create");
  assert.deepEqual(command.data.memberIds, [other.id]);
  command.fail({errMsg:"offline"});
  await flush();
  p.create();
  assert.equal(requests[0].data.clientId, command.data.clientId);
});

test("a QR route checks the invite before requesting chat history", async t => {
  const { p, requests, reply } = mount(t, group, { token: "token-123" });
  assert.match(requests[0].url, /groups\?token=token-123/);
  reply({ ...thread.group, role: "none", members: [], token: "" });
  await flush();
  assert.equal(p.data.activeMember, false);
  assert.equal(requests.length, 0);
  p.command(event({key:"join"}));
  assert.equal(requests[0].data.token, "token-123");
  assert.equal(requests[0].data.groupId, "room");
});

test("cancelled voice messages release the microphone without uploading", async t => {
  const { p, requests } = await open(t);
  const recorder = { onStart(fn) { this.begin = fn; }, onStop(fn) { this.end = fn; }, onError() {},
    start() { this.begin(); }, stop() { this.end({ tempFilePath: "tmp.mp3", duration: 1300 }); } };
  wx.getRecorderManager = () => recorder;
  p.beginVoice({ touches: [{clientY: 150}] });
  assert.equal(getApp().friendVoiceRecording, true);
  p.moveVoice({ touches: [{clientY: 40}] });
  p.endVoice();
  assert.equal(getApp().friendVoiceRecording, false);
  assert.equal(p.data.recording, false);
  assert.deepEqual(p.outbox, []);
  assert.equal(requests.length, 0);
});

test("deleted friendships keep their history read-only, with no draft loss or outgoing request", async t => {
  const { p, requests, reply } = mount(t, chat, { peerId: "peer" });
  reply({ thread: { peerId: "peer", peer: other, writable: false }, messages: [text(7,"过去的消息")] });
  await flush();
  assert.equal(p.data.archive, true);
  assert.equal(p.data.rows[0].text, "过去的消息");
  p.saveDraft("未发送草稿");
  p.send();
  assert.equal(p.data.draft, "未发送草稿");
  assert.equal(requests.length, 0);
});

test("search result routes fetch older messages once without dropping recent history", async t => {
  const { p, requests, reply } = mount(t, chat, { groupId: "room", messageId: "8" });
  reply({ thread, messages: [text(10, "最近")] });
  await flush();
  assert.match(requests[0].url, /before=9/);
  reply({ thread, messages: [text(8, "找到的消息")] });
  await flush();
  assert.equal(p.data.anchor, "m8");
  assert.deepEqual(p.data.rows.map(m => m.id), [8, 10]);
});

test("group member controls follow the current role and QR expiry flows only through a shared link", async t => {
  const { p, requests, reply } = mount(t, group);
  reply({ ...thread.group, role: "member", onlyAdminInvite: true, token: "" });
  await flush();
  reply({ thread, messages: [] });
  await flush();
  assert.equal(p.data.canShare, false);
  assert.equal(p.data.canInvite, false);
  assert.equal(p.data.admin, false);
  assert.equal(p.onShareAppMessage().path, "/packages/friends/index/index");
  assert.equal(requests.length, 0);
});

test("an image upload retry keeps the media id, while a session change drops an in-flight upload", async t => {
  const { p, storage, requests, reply } = await open(t);
  const uploads = [];
  wx.uploadFile = req => uploads.push(req);
  p.enqueue({ kind: "image" }, "tmp.jpg");
  await flush();
  assert.equal(uploads[0].formData.kind, "photo");
  assert.equal(uploads[0].formData.groupId, "room");
  uploads[0].success({ statusCode: 200, data: JSON.stringify({ mediaId: "image1" }) });
  await flush();
  const req = requests.shift();
  assert.equal(req.data.mediaId, "image1");
  assert.equal(req.data.path, undefined);
  req.fail({ errMsg: "offline" });
  await p.queue;
  p.resend(event({ key: req.data.clientId }));
  await flush();
  assert.equal(uploads.length, 1);
  reply({ ...req.data, id: 7, sender: me, senderId: me.id });
  await p.queue;
  assert.equal(p.data.rows[0].media,"tmp.jpg");
  p.enqueue({ kind: "image" }, "other.jpg");
  await flush();
  storage.set("accessToken", "different");
  uploads[1].success({ statusCode: 200, data: JSON.stringify({ mediaId: "image2" }) });
  await p.queue;
  assert.equal(requests.length, 0);
});

test("polling never rewrites the draft, and late results cannot restart timers after hide", async t => {
  const timers = new Map();
  t.mock.method(global, "setTimeout", (fn, ms) => { timers.set(fn, ms); return fn; });
  t.mock.method(global, "clearTimeout", fn => timers.delete(fn));
  const { p, reply } = await open(t);
  assert.equal(timers.get(p.timer), 4000);
  p.type({ detail: { value: "正在输入", cursor: 4 } });
  const writes = [], patch = p.setData;
  p.setData = function (data, cb) { writes.push(...Object.keys(data)); patch.call(this,data,cb); };
  const refresh = p.load();
  reply({ thread, messages: [text(1, "新消息")] });
  await refresh;
  assert.ok(!writes.includes("draft"));
  assert.equal(p.data.draft, "正在输入");
  assert.equal(reply({ ok: true }).data.action, "read");
  const next = p.load();
  p.onHide();
  const count = writes.length;
  reply({ thread, messages: [text(2, "不可见")] });
  await next;
  assert.equal(writes.length,count);
  assert.equal(timers.size, 0);
});

test("native media picker can finish before onShow, but a new session invalidates its result", async t => {
  const { p, requests } = await open(t);
  let success;
  wx.chooseMedia = options => { success = options.success; };
  p.choosePhotos();
  p.onHide();
  const result = { tempFiles: [{ tempFilePath: "photo.jpg", size: 321 }, { tempFilePath: "oversize.jpg", size: 6000000 }] };
  success(result);
  assert.equal(p.data.photoCount,1);
  assert.equal(p.data.photos[1].tooBig,true);
  assert.equal(requests.length,0);
  p.onAccessRevoked();
  success(result);
  assert.equal(p.data.panel, "");
  assert.deepEqual(p.data.photos, []);
});

test("a previous three-card recorder registration does not stop a new chat recording", t => {
  const table = require("../packages/three-card/table/voice-media");
  const app = {};
  let stops = 0;
  const manager = { onStart(fn) { this.fire = fn; }, onStop(fn) { this.end = fn; }, onError() {}, onFrameRecorded() {},
    start() { this.fire(); }, stop() { stops++; this.end({}); } };
  global.wx = { getRecorderManager: () => manager };
  global.getApp = () => app;
  t.after(() => { delete global.wx; delete global.getApp; });
  const callbacks = { frame() {}, end() {}, start() {} };
  table.startCapture(callbacks);
  table.stopCapture(callbacks);
  app.friendVoiceRecording = true;
  manager.start();
  assert.equal(stops, 1);
});

test("a cancelled meetup group is readable but cannot share an invite or edit its notice", async t => {
  const { p, reply, requests } = mount(t, group);
  const cancelled = { ...thread.group, cancelled: true, ended: true, archived: true, meetupId: "past", token: "old-link" };
  reply(cancelled);
  await flush();
  reply({ thread: { ...thread, group: cancelled, writable: false }, messages: [] });
  await flush();
  assert.equal(p.data.canInvite, false);
  assert.equal(p.data.canShare, false);
  assert.equal(p.data.activeMember, true);
  wx.showModal = opts => assert.equal(opts.showCancel, false);
  p.edit("notice");
  assert.equal(p.data.panel,"");
  assert.equal(requests.length,0);
});

test("chat wallpaper is previewed first and isolated by account and conversation, including private versus group", async t => {
  const { readWall, walls } = require("../packages/friends/chat-wall");
  const { p, storage, reply, notices } = mount(t, group);
  reply(thread.group);
  await flush();
  reply({ thread, messages: [] });
  await flush();
  assert.equal(walls.length, 8);
  const pictures = walls.filter(w => w.src);
  assert.equal(pictures.length,4);
  assert.ok(pictures.every(w => require("../config/asset-seed")[w.src]));
  p.show(event({key:"wall"}));
  p.previewWall(event({id:"island"}));
  assert.equal(p.data.preview.name, "海岛");
  assert.equal(readWall("me", p.to).id, "default");
  p.close();
  p.show(event({key:"wall"}));
  assert.equal(p.data.preview.id, "default");
  p.previewWall(event({id:"island"}));
  p.applyWall();
  assert.equal(readWall("me", p.to).id, "island");
  assert.equal(readWall("another", p.to).id, "default");
  assert.equal(readWall("me", {groupId:"other"}).id, "default");
  assert.equal(readWall("me", {peerId:"room"}).id, "default");
  assert.equal(p.data.panel,"");
  p.show(event({key:"wall"}));
  p.previewWall(event({id:"default"}));
  p.applyWall();
  assert.equal(storage.size, 1);
  assert.match(notices.at(-1), /恢复默认/);
  p.show(event({key:"wall"}));
  p.previewWall(event({id:"mint"}));
  wx.setStorageSync = () => { throw Error("quota"); };
  p.applyWall();
  assert.equal(p.data.panel,"wall");
  assert.equal(p.data.wall.id,"default");
  assert.match(notices.at(-1), /存储/);
});

test("returning from private chat settings updates the background, ignoring unknown keys", async t => {
  const { p, reply, storage } = mount(t, chat, { peerId: "peer" });
  const key = "friend-chat-me-wall-peerId=peer";
  storage.set(key, "mint");
  reply({ thread: { peerId:"peer", peer: other, writable:true }, messages: [] });
  await flush();
  assert.equal(p.data.wall.id, "mint");
  p.onHide();
  storage.set(key, "malformed");
  p.onShow();
  assert.equal(p.data.wall.id, "default");
});

test("revoking group access purges selection, search candidates, creation retry id and member details", async t => {
  const { p } = mount(t, group, {pick:other.id});
  await flush();
  p.filterFriends({detail:{value:"小鹿"}});
  p.create();
  assert.equal(p.data.candidates[0].id, other.id);
  assert.ok(p.creationId);
  p.onAccessRevoked();
  assert.equal(p.creationId,"");
  assert.equal(p.pick,"");
  assert.deepEqual(p.contacts,[]);
  assert.deepEqual(p.selected,[]);
  assert.deepEqual(p.data.candidates,[]);
  assert.deepEqual(p.data.people,[]);
  assert.equal(p.data.search,"");
  assert.equal(p.data.loaded,false);
  assert.equal(p.owner,null);
});

test("revoking chat clears private selections and prevents stale contact confirmations sending in another session", async t => {
  const { p, requests } = await open(t,[text(1,"原文")]);
  p.setData({ destNames:"好友", note:"留言", failed:"错误", captionTop:"顶部", captionBottom:"底部", saved:[{ art: stickers[0] }] });
  p.initialSearch = "私密";
  let confirm;
  wx.showModal = opts => { confirm = opts.success; };
  const pending = p.sendContact(event({ id:other.id }));
  p.onAccessRevoked();
  assert.equal(p.data.destNames,"");
  assert.equal(p.data.captionTop,"");
  assert.equal(p.data.captionBottom,"");
  assert.equal(p.initialSearch,"");
  assert.equal(p.prefix,"");
  assert.equal(p.stopTools,null);
  assert.deepEqual(p.data.saved,[]);
  assert.deepEqual(p.messages,[]);
  p.active=true;
  p.owner="current";
  p.data.loaded=true;
  confirm({confirm:true});
  await pending;
  await p.queue;
  assert.deepEqual(requests,[]);
});

test("captioned stickers preserve both lines, colour and size through long-press save, echo and reuse", async t => {
  const msg = { ...text(1,""), kind:"sticker", sticker:"3", caption:"顶部\n底部", captionStyle:"red", captionSize:38 };
  const { p, reply, requests } = await open(t,[msg]);
  assert.equal(p.data.rows[0].captionTop,"顶部");
  assert.equal(p.data.rows[0].captionBottom,"底部");
  p.menu(event({ id:1 }));
  p.toggleSaved();
  assert.equal(p.data.panel,"");
  assert.equal(p.data.saved[0].captionStyle, "red");
  p.sendSticker(event({id:1}));
  await flush();
  assert.equal(requests[0].data.caption,"顶部\n底部");
  assert.equal(requests[0].data.captionStyle,"red");
  assert.equal(requests[0].data.captionSize,38);
  reply({ ...requests[0].data,id:2,senderId:"me",sender:me });
  await p.queue;
  const saved = p.data.recent[0];
  p.pickSticker(event({ id:saved.art.id,caption:saved.caption,style:saved.captionStyle,size:saved.captionSize }));
  assert.equal(p.data.starred,true);
  p.captionChange({ ...event({field:"captionBottom"}),detail:{value:""} });
  assert.equal(p.data.caption,"顶部\n");
  assert.equal(p.data.starred,false);
  p.captionChange(event({field:"captionStyle",value:"yellow"}));
  p.sendSticker(event({}));
  await flush();
  assert.equal(requests[0].data.captionStyle,"yellow");
  assert.equal(requests[0].data.caption,"顶部\n");
  assert.equal(p.data.saved[0].caption,"顶部\n底部");
});
