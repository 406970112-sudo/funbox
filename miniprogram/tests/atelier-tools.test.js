require("./helpers/native-controller.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const model = require("../packages/gift-ledger/model");
const seed = require("../config/asset-seed");
const read = file => fs.readFileSync(path.resolve(__dirname, "../packages", file), "utf8");

test("笔记本、人情簿与组局邀请函封面沿用线上原图比例，图片不接收点击", () => {
  for (const [page, art, layer] of [
    ["notebook/index/index", "letters", "book-binding"],
    ["gift-ledger/index", "letters", "book-binding"],
    ["meetups/detail/index", "journeys", "edition-plate"],
  ]) {
    const name = "atelier/folio-" + art + ".png";
    const png = fs.readFileSync(path.resolve(__dirname, "../../frontend/assets", name));
    const width = png.readUInt32BE(16), height = png.readUInt32BE(20);
    assert.ok(seed[name]);
    const wxml = read(page + ".wxml");
    const css = read(page + ".wxss");
    assert.ok(wxml.includes('src="' + name + '" mode="scaleToFill" fallback=""'));
    const plate = css.match(/\.(?:binding|edition)-plate\s*\{[^}]*padding-top:\s*([.\d]+)%/);
    assert.ok(plate && Math.abs(Number(plate[1]) / 100 - height / width) < 0.00001, page);
    assert.match(css, new RegExp("\\." + layer + "\\s*\\{[^}]*pointer-events:\\s*none"));
  }
});

test("窄屏大额收支按完整整数分汇总，切换隐藏后封面、分组、明细与导出预览同时隐藏", () => {
  const state = {
    contacts: [{ id: 1, name: "来自上海的老同学", relation: "同学" }],
    records: Array.from({ length: 2102 }, (_, i) => ({
      id: i + 1, contactId: 1, direction: i === 1 ? "out" : "in",
      date: "2027-01-04", reason: "生日宴", fen: 999999999,
    })),
  };
  const opts = { tab: "records", query: "", max: 3, hidden: false };
  const summary = model.overview(state, opts);
  assert.equal(summary.totals.income, "21,009,999,978.99");
  assert.equal(summary.totals.outgoing, "9,999,999.99");
  assert.equal(summary.totals.netText, "+¥20,999,999,979");
  assert.deepEqual(summary.months[0].totals, summary.totals);
  const hidden = { ...opts, hidden: true };
  const page = model.overview(state, hidden);
  const preview = model.exportPreview(state, hidden, 2);
  for (const sum of [page.totals, page.subtotal, page.months[0].totals, preview.totals]) {
    for (const key of ["income", "outgoing", "netText"]) assert.equal(sum[key], "••••");
    assert.equal(sum.netClass, "");
    assert.ok(!Object.keys(sum).some(k => k.endsWith("Fen")));
  }
  for (const row of [...page.months[0].rows, ...preview.rows]) assert.equal(row.amount, "••••");
  const markup = read("gift-ledger/index.wxml");
  assert.match(markup, /totals.income.length > 14 \|\| totals.outgoing.length > 14 \? 'stack-sum'/);
});

test("邀请函从组局进入同一活动，禁用、错场次、非发起人和未购买的已结束组局不可开通", async t => {
  let page;
  const urls = [];
  let token = "user";
  global.Page = definition => { page = definition; };
  global.wx = { getStorageSync: key => key === "accessToken" ? token : "", navigateTo: ({ url }) => urls.push(url) };
  t.after(() => { delete global.Page; delete global.wx; });
  require("../packages/meetups/detail/index");
  const id = "6810ce90-0011-42ac-8734-b5b6a904cd98";
  page.id = id;
  page.owner = "user";
  page.setData = patch => Object.assign(page.data, patch);
  const m = { id, isHost: true, open: true, startsAt: new Date(Date.now() + 60000).toISOString() };
  const tap = (item, fields) => {
    Object.assign(page.data, { m, atelierAvailable: true, atelierSkin: "" }, fields);
    page.openInvitation({ currentTarget: { dataset: { item } } });
  };
  tap("tool-ledger");
  tap("tool-meetup", { atelierAvailable: false });
  tap("tool-meetup", { m: { ...m, id: "different" } });
  tap("tool-meetup", { m: { ...m, isHost: false } });
  tap("tool-meetup", { m: { ...m, isHost: false }, atelierSkin: "tool-meetup" });
  tap("tool-meetup", { m: { ...m, startsAt: new Date(Date.now() - 86400000).toISOString() } });
  tap("tool-meetup", { m: { ...m, open: false } });
  page.owner = "previous";
  tap("tool-meetup", { atelierSkin: "tool-meetup" });
  page.owner = "user";
  assert.equal(urls.length, 0);
  tap("tool-meetup");
  tap("tool-meetup-picnic", { m: { ...m, open: false }, atelierSkin: "tool-meetup-picnic" });
  assert.deepEqual(urls, ["tool-meetup", "tool-meetup-picnic"].map(item =>
    "/packages/atelier/index?from=points&view=detail&id=" + item + "&meetupId=" + id));
  const ended = { m: { ...m, open: false }, atelierSkin: "tool-meetup" };
  tap("tool-meetup-picnic", ended);
  assert.equal(urls.length, 2);
  tap("tool-meetup-picnic", { ...ended, atelierInvitations: { "tool-meetup": true, "tool-meetup-picnic": true } });
  assert.equal(page.data.atelierSkin, "tool-meetup-picnic");
  assert.equal(urls[2], urls[1]);
  page.openInvitation({ currentTarget: { dataset: { item: "tool-meetup" } } });
  assert.equal(page.data.atelierSkin, "tool-meetup");
  assert.equal(urls[3], urls[0]);

  await t.test("只浏览另一款不换封面，双购后返回保留所选款，切换账号清空", async t => {
    const skins = require("../utils/atelier-skins");
    const { acceptPageFeatures } = require("../utils/feature-entries");
    const owned = { "tool-meetup": {} };
    t.after(() => skins.hide(page));
    t.mock.method(require("../utils/atelier"), "state", async scope => {
      assert.deepEqual(scope, { meetupId: id });
      return { owned };
    });
    acceptPageFeatures(token, {
      viewerRole: "normal",
      features: ["points-atelier", "points-extras"].map(id => ({
        id, enabled: true, maintenance: false, audience: "signed_in", visiblePlacements: ["points"],
      })),
    });
    const show = async () => {
      skins.show(page, "meetups.detail");
      await new Promise(resolve => setImmediate(resolve));
    };
    page.setData({ m });
    const picnic = { currentTarget: { dataset: { item: "tool-meetup-picnic" } } };
    await show();
    page.openInvitation(picnic);
    assert.equal(urls.length, 5);
    assert.equal(page.data.atelierSkin, "tool-meetup");
    owned["tool-meetup-picnic"] = {};
    await show();
    page.setData({ m: ended.m });
    page.openInvitation(picnic);
    assert.equal(urls.length, 6);
    await show();
    assert.equal(page.data.atelierSkin, "tool-meetup-picnic");
    token = "next-user";
    await show();
    assert.equal(page.data.atelierSkin, "");
    assert.deepEqual(page.data.atelierInvitations, {});
    page.openInvitation(picnic);
    assert.equal(urls.length, 6);
  });
});
