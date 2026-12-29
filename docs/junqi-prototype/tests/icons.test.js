const test = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");

const read = name => readFileSync(join(__dirname, "../miniprogram", name), "utf8");
const page = read("packages/junqi/table/index.wxml");
const sheets = read("packages/junqi/table/sheets.wxml");

test("棋桌、布阵和好友局使用棋类图标，音效、棋谱和悔棋随状态切换", () => {
  for (const fragment of [page, sheets, read("lobby/sheets.wxml")]) {
    assert.match(fragment, /<import src="\/templates\/board-icon\.wxml"/);
    assert.doesNotMatch(fragment, /class="(?:flag-icon|icon revert|log-icon|icon bulb|axis-icon|speaker|dots)\b/);
  }
  const controls = {
    undoDeploy: "undo", shuffle: "dice", undo: "undo", hint: "bulb", draw: "draw",
    openLiveReview: "list", toggleSound: "sound ? 'volume' : 'mute'",
  };
  for (const [event, key] of Object.entries(controls)) {
    const buttons = page.match(new RegExp('bindtap="' + event + '"[^>]*>[\\s\\S]*?</button>', "g")) || [];
    assert.equal(buttons.length, event === "openLiveReview" ? 2 : 1, event);
    for (const button of buttons) assert.ok(button.includes("kind:" + (key.includes("?") ? key : "'" + key + "'")), event);
  }
  assert.match(page, /data-sheet="settings"><template is="board-icon" data="{{kind:'more'}}"/);
  assert.match(page, /disabled="{{!canUndo}}" bindtap="undo"/);
});

test("对局设置逐行显示图标，军棋扩展与公共图标均无需下载", () => {
  const rows = sheets.slice(sheets.indexOf('class="sheet-page settings-list"'), sheets.indexOf('class="sheet-page confirm-copy"'));
  const kinds = [...rows.matchAll(/<(label|button)\b[^>]*>([\s\S]*?)<\/\1>/g)]
    .map(([, , contents]) => contents.match(/<template is="board-icon" data="{{kind:'(\w+)'}}"/)?.[1]);
  assert.deepEqual(kinds, ["confirm","grid","gift","mute","fast","edit","volume","effects","vibration","book","restart","home"]);
  assert.match(sheets, /data-action="resign"[^>]*><template is="board-icon" data="{{kind:'flag'}}"/);
  const styles = read("templates/board-icon.wxss") + read("packages/junqi/table/icons.wxss");
  assert.doesNotMatch(styles + read("templates/board-icon.wxml"), /url\(|<(?:image|fb-asset)\b/);
  assert.match(read("templates/board-ui.wxss"), /@import ".\/board-icon.wxss"/);
  assert.match(read("packages/junqi/table/index.wxss"), /@import ".\/icons.wxss"/);
  for (const [, k] of (page + sheets).matchAll(/kind:'(\w+)'/g)) {
    assert.ok(styles.includes(".board-icon-" + k + " .board-icon-base"), k);
  }
});
