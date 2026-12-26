require("./helpers/native-controller.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");

const event = dataset => ({ currentTarget: { dataset } });

async function mount(t, name, options) {
  const queries = [];
  const features = [
    { id: "zombie", name: "僵尸大作战", enabled: true, maintenance: true },
    { id: "gomoku", name: "五子棋对战", enabled: false, maintenance: true },
    { id: "notebook", name: "笔记本", enabled: true, maintenance: false },
  ].map(row => ({ ...row, placements: ["home"], visiblePlacements: ["home"] }));
  let definition;
  global.Page = page => { definition = page; };
  global.wx = {
    getStorageSync: key => key === "accessToken" ? "operator" : undefined,
    request({ url, success }) {
      const { pathname, searchParams } = new URL(url);
      const respond = data => success({ statusCode: 200, data });
      if (pathname.endsWith("/session")) {
        return respond({ userId: "operator", permissions: ["features.manage", "feedback.manage"] });
      }
      queries.push(Object.fromEntries(searchParams));
      if (pathname.endsWith("/features")) return respond({ features });
      assert.ok(pathname.endsWith("/feedback"));
      respond({ items: [], total: 0 });
    },
  };
  t.after(() => { delete global.Page; delete global.wx; });
  const file = require.resolve(`../packages/admin/${name}/index.js`);
  delete require.cache[file];
  require(file);
  const page = {
    ...definition, data: structuredClone(definition.data),
    setData(patch) { Object.assign(this.data, patch); },
  };
  page.onLoad(options);
  await page.onShow();
  assert.equal(page.data.ready, true, page.data.error);
  assert.equal(queries.length, 1);
  return { page, queries };
}

test("入口直达沿用状态筛选，维护和关闭互斥，移除条件后返回不重置搜索", async t => {
  for (const [state, label, id] of [["maintenance", "维护中", "zombie"], ["closed", "已关闭", "gomoku"]]) {
    const { page } = await mount(t, "features", { state });
    assert.deepEqual(page.data.tags, [{ key: "state", label }]);
    assert.deepEqual(page.data.items.map(item => item.id), [id]);
    page.editSearch({ detail: { value: "笔记本" } });
    assert.equal(page.data.items.length, 0);
    page.removeFilter(event({ key: "state" }));
    page.onHide();
    await page.onShow();
    assert.equal(page.data.search, "笔记本");
    assert.deepEqual(page.data.tags, []);
    assert.deepEqual(page.data.items.map(item => item.id), ["notebook"]);
  }
});

test("首页布局和不受支持的入口状态不启用直达筛选", async t => {
  const { page } = await mount(t, "features", { layout: "1", state: "maintenance", focus: "gomoku" });
  assert.equal(page.data.layoutMode, true);
  assert.equal(page.data.layoutFocus.featureId, "gomoku");
  assert.equal(page.data.filter.state, "");
  const { page: list } = await mount(t, "features", { state: "other" });
  assert.equal(list.data.items.length, 3);
  assert.deepEqual(list.data.tags, []);
});

test("反馈首个请求使用待办状态，全部记录不带状态，未知状态沿用待处理", async t => {
  for (const [param, status, label] of [
    ["pending", "pending", "待处理"], ["processing", "processing", "处理中"],
    ["resolved", "resolved", "已处理"], ["all", "", "全部"], ["invalid", "pending", "待处理"],
  ]) {
    const { page, queries } = await mount(t, "feedback", { status: param });
    assert.equal(queries[0].status, status || undefined);
    assert.equal(page.data.status, status);
    assert.equal(page.data.countLabel, label);
  }
});

test("反馈切换状态和搜索后刷新、返回保留手选条件，清空搜索恢复状态计数", async t => {
  const { page, queries } = await mount(t, "feedback", { status: "processing" });
  await page.chooseStatus(event({ status: "resolved" }));
  page.editSearch({ detail: { value: "  记分  " } });
  assert.equal(page.data.countLabel, "已处理");
  await page.searchFeedback();
  await page.onPullDownRefresh();
  page.onHide();
  await page.onShow();
  assert.equal(page.data.countLabel, "搜索结果");
  assert.equal(queries.at(-1).status, "resolved");
  assert.equal(queries.at(-1).q, "记分");
  await page.clearSearch();
  assert.equal(page.data.countLabel, "已处理");
  assert.equal(queries.at(-1).q, undefined);
});

test("反馈刷新失败保留同条件结果，切换条件失败不显示旧计数并能重试", async t => {
  const { page } = await mount(t, "feedback", { status: "processing" });
  const request = wx.request;
  wx.request = options => options.url.includes("/mini-admin/feedback")
    ? options.fail({ errMsg: "offline" }) : request(options);
  await page.onPullDownRefresh();
  assert.ok(page.data.error);
  assert.equal(page.data.countLabel, "处理中");
  await page.chooseStatus(event({ status: "resolved" }));
  assert.ok(page.data.error);
  assert.equal(page.data.status, "resolved");
  assert.equal(page.data.countLabel, "");
  wx.request = request;
  await page.chooseStatus(event({ status: "resolved" }));
  assert.equal(page.data.error, "");
  assert.equal(page.data.countLabel, "已处理");
});

test("反馈页保留自定义标题，默认只在搜索和状态条下方显示计数", () => {
  const markup = readFileSync(path.join(__dirname, "../packages/admin/feedback/index.wxml"), "utf8");
  assert.match(markup, /tpl\.sections\.search\.pageTitle !== '反馈处理'/);
  assert.match(markup, /admin-search-row[\s\S]*admin-tab-row[\s\S]*\{\{countLabel\}\} \{\{total\}\} 条[\s\S]*feedback-card/);
});
