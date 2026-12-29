const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const read = file => fs.readFileSync(path.join(__dirname, "..", file), "utf8");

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

test("五子棋和中国象棋的操作栏、复盘与设置共用图标，首屏不依赖图片", () => {
  for (const game of ["gomoku", "xiangqi"]) {
    const page = "packages/" + game + "/table/index";
    const wxml = read(page + ".wxml");
    assert.match(wxml, /include src="\/templates\/board-actions\.wxml"/);
    assert.match(wxml, /include src="\/templates\/board-sheets\.wxml"/);
    assert.match(read(page + ".wxss"), /board-ui\.wxss/);
  }
  for (const file of ["templates/board-actions.wxml", "templates/board-review.wxml", "templates/board-sheets.wxml", "packages/xiangqi/table/index.wxml"]) {
    assert.match(read(file), /import src="\/templates\/board-icon\.wxml"/);
  }
  const icon = read("templates/board-icon.wxml");
  const css = read("templates/board-icon.wxss");
  assert.match(icon, /aria-hidden="true"/);
  assert.doesNotMatch(icon + css, /<(?:fb-asset|image)\b|url\(/);
  assert.match(read("templates/board-ui.wxss"), /@import .*board-icon\.wxss/);
});

test("复盘单步图标与方向一致，回放键跟随播放状态切换，首尾保留禁用条件", () => {
  const review = read("templates/board-review.wxml");
  const transport = review.slice(review.indexOf('class="row transport"'), review.indexOf("<slider"));
  const buttons = transport.match(/<button\b[\s\S]*?<\/button>/g) || [];
  assert.equal(buttons.length, 3);
  const [prev, play, next] = buttons;
  for (const [button, delta, kind, disabled] of [[prev, -1, "prev", "!step"], [next, 1, "next", "step >= count"]]) {
    assert.ok(button.includes(`data-delta="${delta}"`));
    assert.match(button, /bindtap="shift"/);
    assert.ok(button.includes(`disabled="{{${disabled}}}"`));
    assert.ok(button.includes(`kind:'${kind}'`));
  }
  assert.match(play, /bindtap="toggleReplay"/);
  assert.match(play, /disabled="{{!count}}"/);
  assert.match(play, /kind:replaying \? 'pause' : 'play'/);
  for (const button of buttons) assert.match(button, /template is="board-icon"/);
});

test("棋类操作栏按功能和当前状态显示图标，象棋两处棋谱入口一致", () => {
  const actions = read("templates/board-actions.wxml");
  const css = read("templates/board-icon.wxss");
  const icons = {
    undo: "'undo'", draw: "'draw'", hint: "'bulb'", openLiveReview: "'list'",
    toggleSound: "sound ? 'volume' : 'mute'", zoomBoard: "zoom ? 'fit' : 'zoom'", openSheet: "'more'",
  };
  for (const [event, kind] of Object.entries(icons)) {
    const button = actions.match(new RegExp(`bindtap="${event}"[\\s\\S]*?</button>`))?.[0] || "";
    assert.ok(button.includes(`<template is="board-icon" data="{{kind:${kind}}}"`), event);
    for (const [, name] of kind.matchAll(/'([a-z]+)'/g)) {
      assert.ok(css.includes(`.board-icon-${name} .board-icon-base`), name);
    }
  }
  const xiangqi = read("packages/xiangqi/table/index.wxml");
  assert.match(xiangqi, /bindtap="openLiveReview"[^>]*>\s*<template is="board-icon" data="{{kind:'list'}}"/);
});

test("棋类设置各行和认输按钮显示图标，规则页保留棋盘标记", () => {
  const sheet = read("templates/board-sheets.wxml");
  const rows = sheet.slice(sheet.indexOf('<view class="fields">'), sheet.indexOf('class="sheet-page confirm-copy"'));
  const controls = [...rows.matchAll(/<(label|button)\b[^>]*>[\s\S]*?<\/\1>/g)];
  assert.ok(controls.length > 0);
  for (const [row] of controls) {
    assert.match(row, /template is="board-icon"/);
  }
  assert.match(sheet, /class="legend row"><view class="sample-pick"><\/view>预选/);
  assert.match(sheet, /data-action="resign"[^>]*><template is="board-icon"/);
});
