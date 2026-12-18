const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { buildPosterModel, drawPosterOnCanvas } = require("../utils/score-poster");
const { project, preview } = require("../packages/three-card/table/view");

function fixture() {
  const players = ["小芸", "阿哲", "小北"].map((name, i) => ({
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
    moveTo: noop, lineTo: noop, stroke: noop, save: noop, restore: noop, clip: noop,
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

test("三种主题用预览原图转发和保存，隐藏金额、转账建议后不复用上一张图", async t => {
  const sheet = mountPoster(t);
  const files = [], shared = [], saved = [];
  let ctx;
  const canvas = {
    getContext() { return (ctx = drawing()); },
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
  const markup = fs.readFileSync(require.resolve("../components/score-poster-sheet/index.wxml"), "utf8");
  assert.match(markup, /class="battle-image" src="{{battleFile}}"/);
  sheet.rebuildModel();
  for (const index of [0, 1, 2]) {
    sheet.selectTheme({ currentTarget: { dataset: { index } } });
    await sheet._drawing;
    assert.equal(sheet.data.themeKey, ["blue", "gold", "dark"][index]);
    assert.equal(ctx.text.filter(text => text === "赌神").length, 1);
    assert.ok(!ctx.text.some(text => text === "榜" || text.includes("榜首")));
    assert.ok(ctx.text.includes("+37.00 金币") && ctx.text.includes("+37 分"));
    assert.ok(ctx.text.some(text => text.includes("1分 = 1.00 金币")));
    assert.ok(ctx.text.includes("12.00 金币"));
    assert.ok(!ctx.text.some(text => /[¥￥]/.test(text)));
    assert.ok(ctx.images.includes("/packages/three-card/art/tulip.jpg"));
    assert.ok(ctx.images.includes("/packages/three-card/art/champion.png"));
    assert.equal(files[index].destWidth, 1500);
    assert.equal(files[index].destHeight, sheet.data.model.height * 2);
    const previewFile = sheet.data.battleFile;
    await sheet.sharePoster();
    await sheet.savePoster();
    assert.equal(files.length, index + 1);
    assert.equal(shared[index], previewFile);
    assert.equal(saved[index], previewFile);
  }
  sheet.toggleTransfers();
  await sheet._drawing;
  assert.ok(!ctx.text.some(text => text.includes("转账建议")));
  sheet.toggleMoney();
  assert.equal(sheet.data.battleFile, "");
  await sheet._drawing;
  assert.ok(!ctx.text.some(text => /金币|[¥￥]/.test(text)));
  assert.ok(ctx.text.includes("赌神") && ctx.text.includes("+37 分"));
  await sheet.sharePoster();
  await sheet.savePoster();
  assert.equal(shared.at(-1), "wxfile://poster-5.png");
  assert.equal(saved.at(-1), shared.at(-1));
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
  assert.equal(sheet.data.battleFile, "");
  assert.ok(sheet.data.battleFailed);
  sheet.renderToTempFile = async () => "score.png";
  sheet.rebuildModel();
  await sheet._drawing;
  assert.equal(sheet.data.battleFile, "score.png");
  sheet.battleImageError({ currentTarget: { dataset: { src: "stale.png" } } });
  assert.equal(sheet.data.battleFile, "score.png");
  const { model } = sheet.data;
  Object.assign(model.battle, { avatar: "expired", fallback: "account.jpg", initial: "林" });
  sheet.loadCanvasImage = async (_, src) => src === "account.jpg" ? { src } : null;
  assert.equal((await sheet.loadPosterAssets({}, model)).avatarImage.src, "account.jpg");
  const ctx = drawing();
  drawPosterOnCanvas(ctx, model, "blue");
  assert.ok(ctx.text.includes("林") && ctx.text.includes("赌神"));
});

test("麻将、通用和线下扑克记分继续使用各自原有海报", () => {
  const sample = fixture();
  for (const gameType of ["mahjong", "generic", "zhajinhua"]) {
    const room = { gameType, battle: gameType === "zhajinhua" ? undefined : sample.room.battle };
    const model = buildPosterModel({ ...sample, room });
    assert.equal(model.battle, undefined);
    const ctx = drawing();
    drawPosterOnCanvas(ctx, model);
    assert.ok(ctx.text.includes("榜") && ctx.text.includes("本场榜首"));
    assert.ok(!ctx.text.includes("赌神"));
  }
});
