const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { buildPosterModel, drawPosterOnCanvas } = require("../utils/score-poster");
const { assetUrl } = require("../utils/online-assets");
const { project, preview } = require("../packages/three-card/table/view");

function fixture(names = ["小芸", "阿哲", "小北"]) {
  const players = names.map((name, i) => ({
    id: i + 1, avatar: [1, 2, 0][i], avatarPreset: ["tulip", "bear", "panda"][i], name, net: [37, -12, -25][i], bonus: 0,
  }));
  const { final } = project({
    me: 2, members: players, title: "周末好友局", records: [{ number: 1, players, winners: [0] }],
    final: {
      rows: preview(players, 100), cents: 100,
      transfers: [{ fromParticipantId: 2, toParticipantId: 1, amountCents: 1200 }],
    },
  });
  return { room: final.posterRoom, settlementRows: final.rows, settlementTransfers: final.transfers, settlementRateText: final.rateText };
}

function drawing() {
  const noop = () => {};
  const gradient = () => ({ addColorStop: noop });
  return {
    text: [], images: [],
    createLinearGradient: gradient, createRadialGradient: gradient,
    measureText: str => ({ width: str.length * 18 }),
    fillText(str) { this.text.push(str); },
    drawImage(image) { this.images.push(image.src); },
    scale: noop, beginPath: noop, closePath: noop, arc: noop, arcTo: noop, fill: noop, fillRect: noop,
    moveTo: noop, lineTo: noop, bezierCurveTo: noop, stroke: noop, save: noop, restore: noop, clip: noop,
  };
}

function mountPoster(t) {
  const path = require.resolve("../components/score-poster-sheet/index");
  let def;
  global.Component = component => { def = component; };
  global.wx = {};
  delete require.cache[path];
  require(path);
  t.after(() => { delete require.cache[path]; delete global.Component; delete global.wx; });
  return {
    ...def.methods, data: { ...def.data }, properties: { visible: true, ...fixture() },
    setData(patch, done) { Object.assign(this.data, patch); done?.(); },
  };
}

function mockPosterCanvas(sheet) {
  const files = [], shared = [], saved = [];
  const canvas = {
    getContext() { return (this.ctx = drawing()); },
    createImage() {
      return { width: 180, height: 180, set src(src) { this.path = src; this.onload(); }, get src() { return this.path; } };
    },
  };
  sheet.createSelectorQuery = () => ({
    select() { return this; }, fields() { return this; }, exec(fn) { fn([{ node: canvas }]); },
  });
  wx.canvasToTempFilePath = opts => {
    files.push(opts);
    opts.success({ tempFilePath: "wxfile://poster-" + files.length + ".png" });
  };
  wx.showShareImageMenu = ({ path }) => shared.push(path);
  wx.saveImageToPhotosAlbum = ({ filePath, success }) => { saved.push(filePath); success(); };
  return { files, shared, saved, canvas };
}

test("三种主题用预览原图转发和保存，隐藏金币、积分流向后不复用上一张图", async t => {
  const sheet = mountPoster(t);
  const { files, shared, saved, canvas } = mockPosterCanvas(sheet);
  const logo = assetUrl("brand/funbox-logo.png");
  const downloads = [];
  let cachedLogo;
  wx.env = { USER_DATA_PATH: "wxfile://usr" };
  wx.downloadFile = ({ url, success }) => {
    downloads.push(url);
    success({ statusCode: 200, tempFilePath: "wxfile://tmp/logo.png" });
  };
  wx.setStorageSync = () => {};
  wx.getFileSystemManager = () => ({
    getFileInfo({ success }) { success({ digest: logo.split(".").at(-2) }); },
    copyFileSync(_, dest) { cachedLogo = dest; },
    accessSync(file) { assert.equal(file, cachedLogo); },
  });
  const markup = fs.readFileSync(require.resolve("../components/score-poster-sheet/index.wxml"), "utf8");
  assert.match(markup, /<fb-asset\b[^>]*src="brand\/funbox-logo.png"[^>]*>[\s\S]*>盒<\/text>/);
  assert.match(markup, /class="poster-image" src="{{previewFile}}"/);
  assert.match(markup, /wx:if="{{model && model.championTitle}}"/);
  assert.match(markup, /aria-label="{{model.mvp \? model.championTitle/);
  assert.match(markup, /显示积分流向/);
  assert.ok(markup.includes("积分流向（共 ' + model.totalTransferCount + ' 条）"));
  assert.match(markup, /积分流向 · 本场无记录/);
  sheet.rebuildModel();
  for (const index of [0, 1, 2]) {
    sheet.selectTheme({ currentTarget: { dataset: { index } } });
    await sheet._drawing;
    const { ctx } = canvas;
    assert.equal(sheet.data.themeKey, ["blue", "gold", "dark"][index]);
    assert.equal(ctx.text.filter(text => text === "赌神").length, 1);
    assert.doesNotMatch(ctx.text.join(""), /[♠\uFE0E\uFE0F]/, "徽章黑桃不依赖字体或变体选择符");
    assert.ok(!ctx.text.some(text => text === "榜" || text.includes("榜首")));
    assert.ok(ctx.text.includes("+37.00 金币") && ctx.text.includes("+37 分"));
    assert.ok(ctx.text.some(text => text.includes("1分 = 1.00 金币")));
    assert.ok(ctx.text.includes("积分流向（共 1 条）"));
    assert.ok(ctx.text.includes("12.00 金币"));
    assert.ok(!ctx.text.some(text => /[¥￥]/.test(text)));
    assert.ok(ctx.images.includes(assetUrl("avatars/tulip.jpg")));
    assert.ok(ctx.images.includes(assetUrl("three-card/champion.png")));
    assert.deepEqual(downloads, [logo]);
    assert.ok(cachedLogo && ctx.images.includes(cachedLogo));
    assert.equal(files[index].destWidth, 1500);
    assert.equal(files[index].destHeight, sheet.data.model.height * 2);
    const previewFile = sheet.data.previewFile;
    await sheet.sharePoster();
    await sheet.savePoster();
    assert.equal(files.length, index + 1);
    assert.equal(shared[index], previewFile);
    assert.equal(saved[index], previewFile);
  }
  sheet.toggleTransfers();
  await sheet._drawing;
  assert.ok(!canvas.ctx.text.some(text => text.includes("积分流向")));
  sheet.toggleMoney();
  assert.equal(sheet.data.previewFile, "");
  await sheet._drawing;
  assert.ok(!canvas.ctx.text.some(text => /金币|[¥￥]/.test(text)));
  assert.ok(canvas.ctx.text.includes("赌神") && canvas.ctx.text.includes("+37 分"));
  await sheet.sharePoster();
  await sheet.savePoster();
  assert.equal(shared.at(-1), "wxfile://poster-5.png");
  assert.equal(saved.at(-1), shared.at(-1));
});

test("战绩图绘制房名、昵称和积分流向时跳过变体选择符，省略长昵称时保留完整字符", () => {
  const sample = fixture(["牌友小王🐨你好", "阿哲♣\uFE0E", "小北"]);
  sample.room.name = "周末局♥\uFE0F";
  const model = buildPosterModel(sample);
  const ctx = drawing();
  drawPosterOnCanvas(ctx, model);
  assert.ok(ctx.text.includes("周末局♥"));
  assert.ok(ctx.text.includes("阿哲♣"));
  assert.ok(ctx.text.includes("牌友小王🐨你好") && ctx.text.includes("牌友小王…"));
  assert.ok(ctx.text.includes("阿哲♣  →  牌友小王🐨你好"));
  assert.doesNotMatch(ctx.text.join(""), /[\uFE0E\uFE0F\uD800-\uDFFF]/u);
  assert.equal(model.roomTitle, "周末局♥\uFE0F");
});

test("迟到的海报不能覆盖隐私选项，生成失败能重试，头像失效按账号图片、首字回退", async t => {
  const sheet = mountPoster(t);
  let complete;
  sheet.renderToTempFile = () => new Promise(resolve => { complete = resolve; });
  sheet.rebuildModel();
  await Promise.resolve();
  sheet.renderToTempFile = async () => { throw new Error("canvas_unavailable"); };
  sheet.toggleMoney();
  complete("stale.png");
  await sheet._drawing;
  assert.equal(sheet.data.previewFile, "");
  assert.ok(sheet.data.previewFailed);
  sheet.renderToTempFile = async () => "score.png";
  sheet.rebuildModel();
  await sheet._drawing;
  assert.equal(sheet.data.previewFile, "score.png");
  sheet.previewImageError({ currentTarget: { dataset: { src: "stale.png" } } });
  assert.equal(sheet.data.previewFile, "score.png");
  const { model } = sheet.data;
  Object.assign(model.battle, { avatar: "expired", fallback: "account.jpg", initial: "林" });
  sheet.loadCanvasImage = async (_, src) => src === "account.jpg" ? { src } : null;
  assert.equal((await sheet.loadPosterAssets({}, model)).avatarImage.src, "account.jpg");
  const ctx = drawing();
  drawPosterOnCanvas(ctx, model, "blue");
  assert.ok(ctx.text.includes("林") && ctx.text.includes("赌神"));
});

test("通用记分保留本场榜首和原有版式", () => {
  const sample = fixture();
  const model = buildPosterModel({ ...sample, room: { ...sample.room, gameType: "generic" } });
  assert.equal(model.battle, undefined);
  const ctx = drawing();
  drawPosterOnCanvas(ctx, model);
  assert.ok(ctx.text.includes("榜") && ctx.text.includes("本场榜首"));
  assert.doesNotMatch(ctx.text.join(""), /雀神|赌神/);
});

test("通用记分首启时品牌图下载超时，仍能用文字标记导出战报", async t => {
  const sheet = mountPoster(t);
  const { canvas, files } = mockPosterCanvas(sheet);
  sheet.properties.room = { gameType: "generic", name: "老友局" };
  let pending;
  wx.downloadFile = options => { pending = options; };
  let expire;
  const schedule = setTimeout;
  t.mock.method(global, "setTimeout", (fn, delay, ...args) => {
    if (delay !== 1500) return schedule(fn, delay, ...args);
    expire = fn;
  });
  sheet.rebuildModel();
  const file = sheet.posterFile();
  assert.equal(pending.url, assetUrl("brand/funbox-logo.png"));
  expire();
  assert.equal(await file, "wxfile://poster-1.png");
  assert.ok(canvas.ctx.text.includes("盒"));
  pending.fail({ errMsg: "timeout" });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(files.length, 1);
});

test("长昵称和大额金币同时出现时保留双方和积分流向", () => {
  const ctx = drawing();
  const amountText = "123456789012.00 金币";
  drawPosterOnCanvas(ctx, buildPosterModel({
    room: { gameType: "mahjong" },
    settlementTransfers: [{ fromName: "甲".repeat(18), toName: "乙".repeat(18), amountText }],
  }));
  assert.ok(ctx.text.some(line => /^甲+…  →  乙+…$/.test(line)));
  assert.ok(ctx.text.includes(amountText));
});

for (const [gameType, title, tag] of [
  ["mahjong", "雀神", "麻将记分"],
  ["zhajinhua", "赌神", "炸金花记分"],
]) {
  const room = { gameType, name: "老友局" };
  const settlementRows = [
    { name: "陈鸿", totalPoints: -20, amountCents: -2000, amountText: "-20.00 金币" },
    { name: "陈", totalPoints: 20, amountCents: 2000, amountText: "20.00 金币" },
  ];
  test(`${tag}按净分排名，三种主题和仅晒积分都突出${title}，不依赖对战分包`, async t => {
    const sheet = mountPoster(t);
    sheet.properties = { visible: true, room, settlementRows, settlementRateText: "1.00 金币" };
    const { canvas, files, shared, saved } = mockPosterCanvas(sheet);
    const loaded = [];
    wx.downloadFile = ({ url, fail }) => { loaded.push(url); fail({ errMsg: "offline" }); };
    sheet.rebuildModel();
    for (const index of [0, 1, 2]) {
      sheet.selectTheme({ currentTarget: { dataset: { index } } });
      await sheet._drawing;
      const { model } = sheet.data;
      const { ctx } = canvas;
      assert.equal(files[index].width, undefined);
      assert.equal(files[index].destWidth, 1500);
      assert.equal(files[index].destHeight, canvas.height);
      assert.equal(model.battle, undefined);
      assert.equal(model.mvp.name, "陈");
      assert.deepEqual(model.rows.map(r => r.totalPoints), [20, -20]);
      assert.equal(settlementRows[0].name, "陈鸿");
      assert.ok(ctx.text.includes(tag + " · 已结算"));
      assert.equal(ctx.text.filter(text => text === title).length, 1);
      assert.ok(!ctx.text.includes("榜") && !ctx.text.includes("本场榜首"));
      assert.ok(ctx.text.includes("+20 分") && ctx.text.includes("+20.00 金币"));
      assert.ok(ctx.text.includes("积分流向 · 本场无记录"));
      assert.equal(ctx.text.includes("中"), gameType === "mahjong");
    }
    sheet.toggleMoney();
    await sheet._drawing;
    assert.ok(canvas.ctx.text.includes(title) && canvas.ctx.text.includes("+20 分"));
    assert.doesNotMatch(canvas.ctx.text.join(""), /金币|积分流向/);
    assert.deepEqual([...new Set(loaded)], [assetUrl("brand/funbox-logo.png")]);
    assert.ok(canvas.ctx.text.includes("盒"), "冷启动断网时战报仍保留品牌标记");
    await sheet.sharePoster();
    await sheet.savePoster();
    assert.equal(files.length, 4);
    assert.equal(shared[0], "wxfile://poster-4.png");
    assert.equal(saved[0], sheet.data.previewFile);
    assert.equal(saved[0], shared[0]);
  });

  test(`${tag}先排名再截取前十二位，同分只授一人，全平不授`, () => {
    const rows = Array.from({ length: 12 }, () => ({ totalPoints: -1 }));
    rows.push({ name: "先入座", totalPoints: 6 }, { name: "后入座", totalPoints: 6 });
    const model = buildPosterModel({ room, settlementRows: rows });
    assert.equal(model.rows.length, 12);
    assert.equal(model.mvp.name, "先入座");
    const tied = drawing();
    drawPosterOnCanvas(tied, model);
    assert.equal(tied.text.filter(text => text === title).length, 1);
    const flat = buildPosterModel({ room, settlementRows: [{ totalPoints: 0 }, { totalPoints: 0 }] });
    assert.equal(flat.mvp, null);
    const ctx = drawing();
    drawPosterOnCanvas(ctx, flat);
    assert.doesNotMatch(ctx.text.join(""), /雀神|赌神|榜首/);
  });
}

test("四川麻将普通场和积分赛只晒净分与名次，按已给名次展示雀神，匿名海报不含身份信息", () => {
  for (const pointsMatch of [false, true]) {
    const input = fixture();
    Object.assign(input.room, { gameType: "sichuan", pointsMatch, handCount: 3 });
    input.settlementRows = [
      { rank: 1, name: "阿明", totalPoints: pointsMatch ? 1879 : 6, net: pointsMatch ? -6 : 6, scoreText: "1879" },
      { rank: 2, name: "小何", totalPoints: pointsMatch ? 1833 : -6, net: pointsMatch ? 6 : -6, scoreText: "1833" },
    ];
    const model = buildPosterModel(input);
    assert.equal(model.gameTag, pointsMatch ? "四川麻将 · 积分赛" : "四川麻将 · 已结算");
    assert.equal(model.mvp.name, "阿明");
    assert.equal(model.mvp.primaryValue, pointsMatch ? "-6 分" : "+6 分");
    assert.match(model.metaLine, /共 3 局/);
    assert.equal(model.showTransfersBox, false);
    assert.equal(model.totalTransferCount, 0);
    assert.doesNotMatch(JSON.stringify(model), /金币|1879|1833|amountCents|amountText/);
    for (const theme of ["blue", "gold", "dark"]) {
      const ctx = drawing();
      drawPosterOnCanvas(ctx, model, theme);
      assert.ok(ctx.text.includes("雀神"));
      assert.doesNotMatch(ctx.text.join(""), /赌神|金币|积分流向/);
    }
    input.room.anonymous = true;
    const anonymous = buildPosterModel(input);
    assert.doesNotMatch(JSON.stringify(anonymous), /阿明|小何|周末|avatars/);
    assert.equal(anonymous.mvp.name, "玩家 1");
  }
});

test("积分赛战报保留余额排名，切成匿名时立即撤下原图，转发和保存使用同一张新图", async t => {
  const sheet = mountPoster(t);
  const { canvas, shared, saved } = mockPosterCanvas(sheet);
  Object.assign(sheet.properties.room, { pointsMatch: true, handCount: 3, anonymous: false });
  sheet.properties.settlementRows = [
    { rank: 1, name: "明明", totalPoints: -12 },
    { rank: 2, name: "悠悠", totalPoints: 12 },
  ];
  sheet.rebuildModel();
  await sheet._drawing;
  assert.ok(canvas.ctx.text.includes("炸金花 · 积分赛"));
  assert.ok(canvas.ctx.text.includes("明明") && canvas.ctx.text.includes("-12 分"));
  assert.doesNotMatch(canvas.ctx.text.join(""), /金币|积分流向|余额|道具/);
  const first = sheet.data.previewFile;
  sheet.triggerEvent = (event, detail) => {
    assert.equal(event, "anonymous");
    assert.equal(detail.value, true);
    assert.equal(sheet.data.previewFile, "");
    sheet.properties.room = { name: "炸金花战报", gameType: "zhajinhua", pointsMatch: true, anonymous: true, handCount: 3 };
    sheet.properties.settlementRows = sheet.properties.settlementRows.map((p, i) => ({ ...p, name: "玩家 " + (i + 1) }));
    sheet.rebuildModel();
  };
  sheet.toggleAnonymous();
  assert.throws(() => sheet.posterFile(), /poster_not_ready/);
  await sheet._drawing;
  assert.notEqual(first, sheet.data.previewFile);
  assert.doesNotMatch(canvas.ctx.text.join(""), /金币|积分流向|明明|悠悠|周末/);
  assert.ok(canvas.ctx.text.includes("玩家 1"));
  assert.ok(!canvas.ctx.images.some(src => src.includes("avatars")));
  await sheet.sharePoster();
  await sheet.savePoster();
  assert.deepEqual(shared, [sheet.data.previewFile]);
  assert.deepEqual(saved, shared);
});
