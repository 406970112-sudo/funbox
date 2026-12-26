require("./helpers/native-controller.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const theme = require("../utils/theme");

const event = (dataset, value) => ({ currentTarget: { dataset }, detail: { value } });
function mount(t) {
  const storage = { accessToken: "host" };
  const requests = [], toasts = [], redirects = [];
  let definition;
  global.wx = {
    getStorageSync: key => storage[key],
    setStorageSync: (key, value) => { storage[key] = value; },
    showToast: ({ title }) => toasts.push(title),
    request: options => requests.push(options),
    redirectTo: ({ url }) => redirects.push(url),
  };
  global.Page = p => { definition = p; };
  const file = require.resolve("../packages/meetups/create/index");
  delete require.cache[file];
  require(file);
  const page = { ...definition, data: { ...definition.data }, setData(patch) { Object.assign(this.data, patch); } };
  page.onLoad();
  t.after(() => {
    page.onUnload();
    theme.resetThemeMemoryForTest();
    delete global.wx;
    delete global.Page;
  });
  return { page, storage, requests, toasts, redirects };
}

test("发起页在可配置字段内分开显示基本信息和报名规则，沿用原生输入与模板动作", () => {
  const view = fs.readFileSync(path.resolve(__dirname, "../packages/meetups/create/index.wxml"), "utf8");
  assert.match(view, /data-ft-action="{{region.onTap}}"[^>]*bindtap="handleTemplateTap"/);
  assert.match(view, /fields{{region.skin}}[\s\S]*fields choices{{region.skin}}/);
  for (const [key, full, short] of [["nameLabel", "组局名称", "名称"], ["time", "活动时间", "时间"], ["place", "活动地点", "地点"]]) {
    assert.ok(view.includes(`region.${key} === '${full}' ? '${short}' : region.${key}`));
  }
  const input = view.match(/<input[^>]*data-field="capacity"[^>]*>/)?.[0] || "";
  for (const attr of ['type="number"', 'maxlength="2"', 'bindinput="inputCapacity"', 'bindblur="finishCapacity"', 'bindconfirm="finishCapacity"']) {
    assert.ok(input.includes(attr), attr);
  }
  assert.match(view, /含发起人，.*麻将最多 4 人.*最多 50 人/);
  assert.match(view, /waitlist \? '有人退出时，按顺序自动递补' : '满员后停止报名'/);
  assert.match(view, /给好友留句话，一起玩得开心～' : region.placeholder/);
  assert.match(view, /时间为北京时间，持邀请链接的好友可查看活动和名单。/);
});

test("人数可连续输入、步进，重选或切回活动类型保留各自人数", t => {
  const { page, toasts } = mount(t);
  const choose = kind => page.choose(event({ kind }));
  const step = delta => page.step(event({ delta }));
  choose("meal");
  page.inputCapacity(event({}, "1"));
  assert.equal(page.data.capacity, 6);
  page.inputCapacity(event({}, "12"));
  assert.equal(page.data.capacity, 12);
  step("1");
  page.finishCapacity();
  assert.equal(page.data.capacity, 13);
  choose("meal");
  assert.equal(page.data.capacity, 13);
  choose("mahjong");
  assert.equal(page.data.capacity, 4);
  step("-1");
  choose("meal");
  assert.equal(page.data.capacity, 13);
  choose("mahjong");
  assert.equal(page.data.capacity, 3);
  assert.deepEqual(toasts, []);
});

test("失焦时恢复清空前的人数，按类型限制上下界，键盘确认和失焦不会重复提示", t => {
  const { page, toasts } = mount(t);
  const edit = value => {
    page.inputCapacity(event({}, value));
    page.finishCapacity();
    page.finishCapacity();
    return page.data.capacity;
  };
  assert.equal(edit("3"), 3);
  assert.equal(edit(""), 3);
  assert.equal(edit("1"), 2);
  page.step(event({ delta: -1 }));
  assert.equal(page.data.capacity, 2);
  assert.equal(edit("06"), 4);
  page.choose(event({ kind: "sport" }));
  assert.equal(edit("99"), 50);
  page.step(event({ delta: 1 }));
  assert.equal(page.data.capacity, 50);
  assert.deepEqual(toasts, ["人数范围为 2 至 4 人", "人数范围为 2 至 4 人", "人数范围为 2 至 50 人"]);
});

test("提交前验证人数，保留创建接口的整数、候补、北京时间和来源", async t => {
  const { page, requests, redirects } = mount(t);
  page.visible = true;
  page._tplPlacement = "recent";
  page.setData({ title: " 聚餐 ", place: " 南门 ", note: " 准时 ", waitlist: false });
  for (const capacity of [1, 5, 3.5, "3"]) {
    page.setData({ capacity });
    const invalid = page.submit();
    assert.equal(requests.length, 0);
    await invalid;
  }
  page.choose(event({ kind: "meal" }));
  page.inputCapacity(event({}, "20"));
  const pending = page.submit();
  assert.equal(requests.length, 1);
  const { requestId, ...body } = requests[0].data;
  assert.ok(requestId);
  assert.deepEqual(body, {
    title: "聚餐", kind: "meal", place: "南门", note: "准时", waitlist: false,
    startsAt: page.data.date + "T19:00:00+08:00", capacity: 20,
  });
  requests[0].success({ statusCode: 201, data: { id: "created" } });
  await pending;
  assert.deepEqual(redirects, ["/packages/meetups/detail/index?id=created&created=1&from=recent"]);
});

test("同账号临时复查保留草稿，切换账号清除表单、分类型人数和幂等标识", t => {
  const { page, storage } = mount(t);
  page.onShow();
  page.choose(event({ kind: "meal" }));
  page.inputCapacity(event({}, "22"));
  page.setData({ title: "晚餐", note: "留言", place: "湖边", waitlist: false, time: "22:15" });
  page.lastBody = page.requestId = "previous";
  page.onAccessRevoked("rechecking");
  assert.equal(page.data.capacity, 22);
  assert.equal(page.data.title, "晚餐");
  page.onHide();
  storage.accessToken = "other";
  page.onShow();
  assert.equal(page.data.kind, "mahjong");
  assert.equal(page.data.capacity, 4);
  assert.equal(page.data.waitlist, true);
  assert.equal(page.data.time, "19:00");
  for (const key of ["title", "note", "place"]) assert.equal(page.data[key], "");
  assert.equal(page.lastBody, null);
  assert.equal(page.requestId, null);
  page.choose(event({ kind: "meal" }));
  assert.equal(page.data.capacity, 6);
});
