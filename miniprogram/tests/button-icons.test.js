const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

test("好友页的加号在按钮内独立居中，不使用微信原生按钮的边框层绘制竖线", () => {
  const base = path.join(__dirname, "../packages/friends/index/index");
  const markup = fs.readFileSync(base + ".wxml", "utf8");
  const css = fs.readFileSync(base + ".wxss", "utf8");
  assert.doesNotMatch(css, /\.plus::?after\b/);
  assert.match(markup, /<button\b[^>]*class="plus"[^>]*data-name="more"[^>]*>\s*<view class="plus-mark"/);
  const button = css.match(/\.plus\s*\{([^}]*)\}/)[1];
  assert.match(button, /display:\s*flex/);
  assert.match(button, /align-items:\s*center/);
  assert.match(button, /justify-content:\s*center/);
  const strokes = css.match(/\.plus-mark,\s*\.plus-mark::after\s*\{([^}]*)\}/)[1];
  assert.match(strokes, /width:\s*38rpx/);
  assert.match(strokes, /height:\s*6rpx/);
  const vertical = css.match(/(?:^|\})\s*\.plus-mark::after\s*\{([^}]*)\}/m)[1];
  assert.match(vertical, /content:\s*["']{2}/);
  assert.match(vertical, /transform:\s*rotate\(90deg\)/);
});

test("分享页游戏和表情的右箭头旋转后仍在按钮裁切范围内", () => {
  const css = fs.readFileSync(path.join(__dirname, "../packages/friends/share/index.wxss"), "utf8");
  const arrow = css.match(/\.next\s*\{([^}]*)\}/)[1];
  const rpx = key => Number(arrow.match(new RegExp(key + ":\\s*([\\d.]+)rpx"))?.[1] || 0);
  // 正方形旋转 45° 后，尖端会超出原边界半个对角线与半个边长的差值。
  const side = rpx("width") + rpx("border-right");
  assert.ok(side > 0 && rpx("margin-right") >= side * (Math.SQRT2 - 1) / 2, "箭头尖端超出右边界");
});

test("人情簿选项的勾绕自身中心旋转，避免微信按钮默认的左上角原点", () => {
  const css = fs.readFileSync(path.join(__dirname, "../packages/gift-ledger/shared.wxss"), "utf8");
  const check = css.match(/\.option-row\.on::after\s*\{([^}]*)\}/)[1];
  assert.match(check, /transform-origin:\s*(?:center|50% 50%)/);
});

test("比三公头像的发言气泡不沿用按钮边框的左锚点、双倍高度和缩放", () => {
  const css = fs.readFileSync(path.join(__dirname, "../packages/three-card/sangong/index.wxss"), "utf8");
  const bubble = css.match(/\.portrait\.voice-live::after\s*\{([^}]*)\}/)?.[1] || "";
  assert.match(bubble, /left:\s*auto/);
  assert.match(bubble, /bottom:\s*auto/);
  assert.match(bubble, /height:\s*auto/);
  assert.match(bubble, /transform:\s*none/);
});

test("棋类对局设置和复盘为旋转后的箭头保留显示空间", () => {
  const css = fs.readFileSync(path.join(__dirname, "../templates/board-ui.wxss"), "utf8");
  assert.match(css.match(/\.fields button\s*\{([^}]*)\}/)[1], /overflow:\s*visible/);
  const link = css.match(/\.review-head \.link\s*\{([^}]*)\}/)[1];
  // 6px 的方块加 1.5px 描边，旋转后尖端向右伸出约 1.55px。
  assert.ok(parseFloat(link.match(/padding-right:\s*([\d.]+)px/)?.[1]) >= 2);
});
