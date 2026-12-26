const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chatMethods } = require("../packages/three-card/table/chat");
const { methods } = require("../utils/table-props");

test("点按座位直达常用，长按直达全部，捕获触摸不提前收起", () => {
  const calls = [];
  const stage = {
    sync() {}, outside() { calls.push("outside"); },
    open(seat, full) { calls.push([seat, full]); },
  };
  const page = {
    room: { me: 1, members: [{ id: 12 }, { id: 9 }, { id: 22 }] },
    data: { chatReady: true },
    selectComponent: () => stage,
    setData: patch => Object.assign(page.data, patch),
    selectOpponent: () => calls.push("compare"),
    loginProps: () => calls.push("login"),
  };
  stage.page = page;
  const touch = (i, type) => {
    const e = { type, mark: { prop: "1" }, currentTarget: { dataset: { i, n: i } } };
    methods.tapOutsideProps.call(page, e);
    chatMethods.openChatReactions.call(page, e);
  };
  touch(0, "tap");
  touch(0, "longpress");
  touch(2, "longpress");
  touch(1, "longpress");
  page.data.propBlocked = true;
  touch(2, "longpress");
  page.data.propBlocked = false;
  page.data.duel = { target: -1 };
  touch(2, "longpress");
  touch(2, "tap");
  assert.deepEqual(calls, [[0, false], [0, true], [2, true], "compare"]);
});

test("三种牌桌头像和昵称共享发送入口，麻将保留长按看牌河，快捷开关只在棋局", () => {
  const read = file => fs.readFileSync(path.join(__dirname, "..", file + ".wxml"), "utf8");
  for (const kind of ["table", "holdem", "sangong"]) {
    const markup = read("packages/three-card/" + kind + "/index");
    const hits = markup.match(/<(?:button|view|text)\b[^>]*catchlongpress="openChatReactions"[^>]*>/g);
    assert.equal(hits?.length, 2, kind);
    for (const hit of hits) {
      assert.match(hit, /mark:prop="1"/);
      assert.match(hit, /(?:bind|catch)tap="openChatReactions"/);
      assert.match(hit, /data-i="{{item\.i}}"/);
    }
    assert.doesNotMatch(markup, /data-prop="fast"/);
  }
  assert.match(read("packages/three-card/sichuan/index"), /bindlongpress="showRiver"/);
  assert.match(read("templates/board-sheets"), /data-prop="fast" bindchange="propSetting"/);
});
