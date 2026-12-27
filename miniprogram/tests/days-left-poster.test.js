const test = require("node:test");
const assert = require("node:assert/strict");
const { makePoster } = require("../packages/days-left/poster");

function drawing() {
  const texts = [];
  const gradient = () => ({ addColorStop() {} });
  const context = new Proxy({
    createRadialGradient: gradient,
    createLinearGradient: gradient,
    measureText(text) { return { width: Array.from(text).length * parseInt(this.font.replace("bold ", ""), 10) }; },
    fillText(text, x, y) { texts.push({ text, x, y }); },
  }, { get: (obj, key) => obj[key] || (() => {}) });
  return { texts, getContext: () => context };
}

const data = { name: "妈妈", text: "生日快乐！\n平安喜乐。", date: "2027 年 2 月 6 日", age: "满 57 岁" };

test("生日贺卡按内容高度导出 PNG，保留换行，隐藏年龄时不绘制年龄", async t => {
  const before = global.wx;
  t.after(() => { global.wx = before; });
  let canvas;
  global.wx = {
    createOffscreenCanvas({ type }) {
      assert.equal(type, "2d");
      canvas = drawing();
      return canvas;
    },
    canvasToTempFilePath(opts) {
      assert.equal(opts.canvas, canvas);
      assert.equal(opts.fileType, "png");
      assert.equal(opts.destWidth, 1080);
      assert.equal(opts.destHeight, canvas.height);
      opts.success({ tempFilePath: "local-temp-file" });
    },
  };
  assert.equal(await makePoster(data), "local-temp-file");
  assert.deepEqual(canvas.texts.map(row => row.text), ["给妈妈", "生日快乐！", "平安喜乐。", data.age, data.date]);
  const height = canvas.height;
  const text = "愿年年岁岁平安健康！".repeat(10);
  await makePoster({ ...data, text, age: "" });
  assert.ok(canvas.height > height);
  assert.equal(canvas.texts.slice(1, -1).map(row => row.text).join(""), text);
  assert.ok(canvas.texts.every(row => row.y > 0 && row.y < canvas.height));
});

test("低版本微信离屏导出失败时改用页面画布，导出失败不能误报成功", async t => {
  const before = global.wx;
  t.after(() => { global.wx = before; });
  const fallback = drawing();
  const page = {
    createSelectorQuery() { return this; },
    select(selector) { assert.equal(selector, "#daysPoster"); return this; },
    node(callback) { callback({ node: fallback }); return this; },
    exec() {},
  };
  global.wx = {
    createOffscreenCanvas: drawing,
    canvasToTempFilePath({canvas, success, fail}) {
      if (canvas === fallback) success({ tempFilePath: "component-temp-file" });
      else fail(new Error("offscreen unavailable"));
    },
  };
  assert.equal(await makePoster(data, page), "component-temp-file");
  await assert.rejects(makePoster(data), /offscreen unavailable/);
  delete global.wx.createOffscreenCanvas;
  global.wx.canvasToTempFilePath = ({success}) => success({});
  await assert.rejects(makePoster(data, page), /导出贺卡失败/);
});
