const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { inviteFrom, invitePath } = require("../utils/battle-link");
const { project, preview, countdown } = require("../packages/three-card/table/view");
const { buildPosterModel } = require("../utils/score-poster");
const { catalog } = require("../utils/template-contract");
const { discoverPath, searchTools } = require("../utils/discover-entries");
const { resolveTemplateEntry } = require("../utils/feature-entries");
const { withTemplate } = require("../utils/template-host");
const root = path.resolve(__dirname, "..");
const read = (name) => fs.readFileSync(path.join(root, name), "utf8");
const table = "packages/three-card/table/";
const key = "game.threeCard";

function game(n, me = 0) {
  const members = Array.from({ length: n }, (_, i) => ({ id: i + 1, avatar: i, name: "牌友" + i, ready: true }));
  const players = members.map((p) => ({
    ...p,
    net: -1,
    bonus: 0,
    paid: 1,
    share: 0,
    seen: false,
    won: false,
    out: "",
    last: "",
  }));
  return {
    members,
    me,
    title: "周末局",
    code: "123456",
    limit: n,
    cap: 10,
    records: [],
    hand: { number: 1, turn: 0, level: 1, round: 1, players, pot: n, events: [], deadline: 30000 },
  };
}

test("微信消息、场景码和备用二维码保留入口来源，伪造地址不能作为邀请", () => {
  const invite = "aB_-123456789012345678";
  for (const from of ["home", "recent", "discover"]) {
    const url = invitePath(invite, from);
    assert.deepEqual(inviteFrom(url), { from, invite });
    assert.deepEqual(inviteFrom(encodeURIComponent(url.slice(1).replace("invite=", "scene="))), { from, invite });
    const host = withTemplate(key, { data: {} });
    host.onLoad({ scene: from[0] + "_" + invite, from: "profile" });
    assert.equal(host._tplPlacement, from);
    assert.equal(catalog[key].feature, "three-card");
  }
  for (const bad of ["https://example.com/?invite=h_" + invite, "h_abc", "p_" + invite, "%xx"])
    assert.equal(inviteFrom(bad), null);
  assert.equal(discoverPath("threeCard", false, "recent"), "/" + table + "index?from=recent");
  assert.equal(searchTools("炸金花", { threeCard: "hidden" }).length, 0);
  assert.equal(searchTools("炸金花", { threeCard: "visible" })[0].id, "threeCard");
});

test("入口开关、位置、维护状态和可见人群均取自实时策略", async (t) => {
  const feature = {
    id: "three-card",
    enabled: true,
    maintenance: false,
    audience: "all",
    visiblePlacements: ["home"],
  };
  global.wx = {
    getStorageSync: () => "",
    setStorageSync() {},
    request(o) {
      o.success({ statusCode: 200, data: { features: [feature], viewerRole: "" } });
    },
  };
  t.after(() => {
    delete global.wx;
  });
  const status = (placement) => resolveTemplateEntry("three-card", placement, false);
  assert.equal(await status("home"), "visible");
  assert.equal(await status("discover"), "hidden");
  feature.maintenance = true;
  assert.equal(await status("home"), "maintenance");
  feature.maintenance = false;
  feature.audience = "signed_in";
  assert.equal(await status("home"), "hidden");
  feature.audience = "all";
  feature.enabled = false;
  assert.equal(await status("home"), "hidden");
});

test("3～8 人每个视角都只有一个行动标记，倒计时按截止时间变色", () => {
  for (let n = 3; n <= 8; n++)
    for (let i = 0; i < n; i++) {
      const r = game(n, i);
      const h = project(r).hand;
      assert.equal(h.mine.i, i);
      assert.deepEqual(
        [h.mine, ...h.others].map((p) => p.i),
        Array.from({ length: n }, (_, k) => (i + k) % n),
      );
      assert.equal(h.players.filter((p) => p.acting).length, 1);
      assert.equal(h.mine.acting, i === 0);
      assert.equal(h.canVote, false);
      assert.deepEqual(
        h.mine.cards,
        [0, 1, 2].map((i) => ({ i, face: false })),
      );
      assert.equal(h.cost, 1);
      assert.equal(h.max, 5);
      r.hand.players[i].seen = true;
      r.hand.players[i].cards = [8, 25, 39];
      r.hand.level = 5;
      assert.equal(project(r).hand.canVote, false);
      r.hand.round = 2;
      const seen = project(r).hand;
      assert.equal(seen.mine.cards.map((c) => c.rank + c.suit).join(" "), "10♠ A♥ 2♦");
      assert.equal(seen.canVote, true);
      assert.equal(seen.cost, 10);
      assert.equal(seen.max, 10);
      r.hand.vote = { id: 55, yes: [0], no: -1 };
      assert.equal(project(r).hand.poll.canReply, i !== 0);
    }
  for (const [left, urgency] of [
    [30, "normal"],
    [10, "warn"],
    [5, "last"],
    [0, "last"],
  ]) {
    assert.equal(countdown(30000, 30000 - left * 1000).urgency, urgency);
  }
  assert.equal(countdown(30000, 30001).left, 0);
});

test("跟注或加注立即换人，比牌单独扣分以后才选对手", async (t) => {
  let page;
  global.Page = (p) => {
    page = p;
  };
  global.wx = { getStorageSync: () => "", setStorageSync() {} };
  t.after(() => {
    clearTimeout(page.flashTimer);
    delete global.Page;
    delete global.wx;
  });
  require("../packages/three-card/table/index");
  page.setData = function (p) {
    Object.assign(this.data, p);
  };
  const r = game(3);
  Object.assign(page, {
    active: true,
    seq: 1,
    _tplRuntime: { live: () => true },
    room: r,
    api: { token: "", storage: "test" },
  });
  Object.assign(page.data, project(r));
  const sent = [];
  page.api.send = async (cmd) => {
    sent.push(cmd);
    const next = structuredClone(page.room);
    next.version = cmd.version + 1;
    next.now = 0;
    if (cmd.action === "startDuel") next.hand.choosing = true;
    else {
      next.hand.turn = 1;
      next.hand.choosing = false;
    }
    return next;
  };
  const tap = (dataset) => ({ currentTarget: { dataset } });
  for (const price of [1, 4]) {
    page.room.hand.turn = 0;
    page.open(tap({ sheet: "bet" }));
    page.pick(tap({ n: price }));
    await page.bet();
    assert.equal(page.data.sheet, "");
    assert.equal(page.data.hand.turn, 1);
  }
  page.room.hand.turn = 0;
  page.room.hand.round = 2;
  page.open(tap({ sheet: "duels" }));
  await page.action(tap({ action: "startDuel" }));
  assert.equal(page.data.sheet, "compare");
  page.select(tap({ n: 2 }));
  await page.compare();
  assert.deepEqual(
    sent.map((c) => c.action),
    ["call", "raise", "startDuel", "compare"],
  );
  assert.equal(sent.at(-1).target, 2);
  assert.equal(sent.at(-1).price, undefined);
});

test("两局汇总、含喜钱的净分、分钱尾差和麻将战绩海报使用同一份结算", () => {
  const r = game(3);
  const players = r.hand.players.map((p, i) => ({
    ...p,
    net: [-1.5, 3, -1.5][i],
    bonus: [-5, 10, -5][i],
    won: i === 1,
  }));
  const hand = { ...r.hand, players, turn: -1, winners: [1] };
  r.hand = hand;
  r.records = [hand, { ...hand, number: 2 }];
  const data = project(r);
  assert.equal(data.hand.next, "牌友2");
  assert.equal(data.totals[0].bonus, 20);
  assert.equal(data.totals[0].net, 6);
  assert.equal(data.totals[0].baseText, "-14");
  const rows = preview(
    data.totals.map((p) => ({ ...p, net: p.net / 2 })),
    1,
  );
  assert.deepEqual(
    rows.map((p) => p.amount),
    [3, -1, -2],
  );
  r.hand = null;
  r.final = {
    rows: preview(data.totals, 10),
    transfers: [{ fromParticipantId: "1", toParticipantId: "2", amountCents: 30 }],
    cents: 10,
  };
  const final = project(r).final;
  const model = buildPosterModel({
    room: final.posterRoom,
    settlementRows: final.rows,
    settlementTransfers: final.transfers,
    settlementRateText: final.rateText,
  });
  assert.equal(model.rows[0].name, "牌友1");
  assert.equal(model.rows[0].amountText, "+¥0.60");
  assert.match(final.statement, /牌友0 → 牌友1 ¥0.30/);
});

test("入口使用主包彩色图标，牌桌首屏资源全部来自当前分包，各模板单独导入片段", () => {
  const cfg = require("../project.config.json").packOptions;
  const icon = "assets/icons/battle-cards.webp";
  assert.equal(fs.readFileSync(path.join(root, icon)).toString("ascii", 8, 12), "WEBP");
  for (const file of ["pages/index/panel.wxml", "templates/discover-entry.wxml"]) {
    assert.ok(read(file).includes("/" + icon));
  }
  const css = read("templates/discover-entry.wxss");
  for (const theme of ["theme-winter", "theme-new-year", "role-skin", "festive"])
    assert.ok(css.includes("." + theme + " .battle-entry"));
  assert.ok(cfg.include.some((x) => x.value === "packages/three-card/art" && x.type === "folder"));
  const h = project(game(8)).hand;
  for (const name of [
    ...h.players.map((p) => p.image),
    "../art/share.webp",
    "../art/blue-table.svg",
    "../art/card.webp",
    "../art/pot.webp",
    "../art/chip.webp",
  ]) {
    const file = path.join(root, table, name);
    assert.ok(fs.statSync(file).size > 1000, name);
    assert.ok(!cfg.ignore.some((x) => file.startsWith(path.join(root, x.value))));
  }
  for (const file of ["index.wxml", "sheets.wxml"])
    assert.match(read(table + file), /<import src="\.\/fragments\.wxml"/);
  assert.match(read(table + "index.wxml"), /open-type="share"/);
});
