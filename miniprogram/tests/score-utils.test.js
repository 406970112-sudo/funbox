const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { assetUrl } = require("../utils/online-assets");
const miniAssetSource = require("../../frontend/scripts/mini-asset-source.cjs");

const {
  buildHistoryItems,
  formatCNY,
  formatDistance,
  formatScore,
  parsePoints,
  parseYuanToCents,
} = require("../utils/score-format");
const { buildInviteContent, extractInviteToken } = require("../utils/invite");
const QRCode = require("../libs/qrcode");

test("money conversion uses integer cents", () => {
  assert.equal(parseYuanToCents("1"), 100);
  assert.equal(parseYuanToCents("0.01"), 1);
  assert.equal(parseYuanToCents("12.34"), 1234);
  assert.equal(parseYuanToCents("0"), null);
  assert.equal(parseYuanToCents("1.234"), null);
  assert.equal(formatCNY(1234), "12.34 金币");
  assert.equal(formatCNY(0), "0.00 金币");
  assert.equal(formatCNY(-1), "-0.01 金币");
  assert.equal(formatCNY(parseYuanToCents("0.1")), "0.10 金币");
  assert.equal(formatCNY(parseYuanToCents("1")), "1.00 金币");
});

test("settlement inputs and presets show a conversion rate and one coin unit", () => {
  for (const file of [
    "pages/score/room/index.wxml",
    "pages/score/poker-room/index.wxml",
    "packages/three-card/table/sheets.wxml",
  ]) {
    const template = fs.readFileSync(path.join(__dirname, "..", file), "utf8");
    assert.match(template, /换算比例/);
    assert.match(template, /金币\s*\/\s*分/);
    assert.doesNotMatch(template, /[¥￥元]/);
    if (file !== "pages/score/room/index.wxml") assert.ok(template.includes("{{item}} 金币"));
  }
});

test("score formatting reflects room rules", () => {
  assert.equal(formatScore(5), "+5");
  assert.equal(formatScore(-3), "-3");
  assert.equal(parsePoints("10"), 10);
  assert.equal(parsePoints("0"), null);
  assert.equal(formatDistance(1560), "1.6 公里");
});

test("invite parsing supports share paths and raw tokens", () => {
  const token = "eyJhbGciOiJIUzI1NiJ9.payload.signature";
  assert.equal(extractInviteToken(buildInviteContent(token)), token);
  assert.equal(extractInviteToken(`https://example.test/room?invite=${encodeURIComponent(token)}`), token);
  assert.equal(extractInviteToken(token), token);
  assert.equal(extractInviteToken("not-an-invite"), "");
});

test("local QR encoder produces a scannable module matrix", () => {
  const qr = new QRCode(0, QRCode.QRErrorCorrectLevel.M);
  qr.addData(buildInviteContent("a.b.c"));
  qr.make();
  const count = qr.getModuleCount();
  assert.ok(count >= 21);
  assert.equal(qr.isDark(0, 0), true);
  assert.equal(qr.isDark(1, 1), false);
  assert.equal(qr.isDark(0, count - 1), true);
});

test("mini program registers scoring pages without requesting location access", () => {
  const root = path.resolve(__dirname, "..");
  const config = JSON.parse(fs.readFileSync(path.join(root, "app.json"), "utf8"));
  for (const page of [
    "pages/index/index",
    "pages/discover/index",
    "pages/profile/index",
    "pages/game-history/index",
    "pages/auth/index",
    "pages/feedback/index",
  ]) {
    if (page === "pages/game-history/index") {
      assert.ok(config.subPackages.some(p => p.root === "pages/game-history" && p.pages.includes("index")));
    } else if (page === "pages/feedback/index") {
      assert.ok(config.subPackages.some(p => p.root === "pages/feedback" && p.pages.includes("index")));
    } else assert.ok(config.pages.includes(page));
    for (const extension of ["js", "json", "wxml", "wxss"]) {
      assert.equal(fs.existsSync(path.join(root, `${page}.${extension}`)), true, `${page}.${extension}`);
    }
  }
  const score = config.subPackages.find(pkg => pkg.root === "pages/score");
  assert.ok(score && !config.pages.some(page => page.startsWith("pages/score/")));
  for (const name of ["mahjong", "general", "room", "mahjong-handover", "poker", "poker-room"]) {
    assert.ok(score.pages.includes(name + "/index"), name);
    for (const extension of ["js", "json", "wxml", "wxss"]) {
      assert.ok(fs.existsSync(path.join(root, score.root, name, "index." + extension)), name + "." + extension);
    }
  }
  const profile = config.subPackages.find(pkg => pkg.root === "pages/profile-settings");
  assert.ok(profile.pages.includes("index"));
  for (const extension of ["js", "json", "wxml", "wxss"]) {
    assert.ok(fs.existsSync(path.join(root, profile.root, "index." + extension)));
  }
  assert.deepEqual(config.tabBar.list.map((item) => [item.pagePath, item.text]), [
    ["pages/index/index", "首页"],
    ["pages/discover/index", "发现"],
    ["pages/profile/index", "我的"],
  ]);
  assert.equal(config.tabBar.custom, true);
  for (const extension of ["js", "json", "wxml", "wxss"]) {
    assert.equal(fs.existsSync(path.join(root, `custom-tab-bar/index.${extension}`)), true, `custom-tab-bar/index.${extension}`);
  }
  const { TAB_LIST } = require("../utils/tab-navigation");
  for (const [index, item] of config.tabBar.list.entries()) {
    assert.ok(!item.iconPath && !item.selectedIconPath);
    const tab = TAB_LIST[index];
    assert.equal(tab.pagePath, "/" + item.pagePath);
    for (const key of [tab.iconPath, tab.selectedIconPath]) {
      assert.ok(assetUrl(key) && fs.existsSync(miniAssetSource(key)), key);
    }
  }
  assert.equal((config.requiredPrivateInfos || []).includes("getLocation"), false);
  assert.equal(Object.hasOwn(config.permission || {}, "scope.userLocation"), false);
});

test("recent game history maps the current participant, result, type and time", () => {
  const items = buildHistoryItems([{
    id: "room-1",
    name: "周五麻将",
    gameType: "mahjong",
    settledAt: "2026-10-29T08:30:00Z",
    selfParticipantId: "participant-2",
    participants: [
      { id: "participant-1", displayName: "房主", totalPoints: -8, amountCents: -800 },
      { id: "participant-2", displayName: "小李", totalPoints: 8, amountCents: 800 },
    ],
  }]);
  assert.equal(items.length, 1);
  assert.equal(items[0].gameTypeText, "麻将");
  assert.equal(items[0].participantsText, "房主、小李");
  assert.equal(items[0].scoreText, "+8 分");
  assert.equal(items[0].amountText, "8.00 金币");
  assert.equal(items[0].resultClass, "result-win");
  assert.notEqual(items[0].timeText, "时间未知");
});

test("mahjong creation only explains when to set a rate and active scoring has no rate or cap", () => {
  const root = path.resolve(__dirname, "..");
  const createTemplate = fs.readFileSync(path.join(root, "pages/score/mahjong/index.wxml"), "utf8");
  const fields = fs.readFileSync(path.join(root, "templates/room-create.wxml"), "utf8");
  const roomTemplate = fs.readFileSync(path.join(root, "pages/score/room/index.wxml"), "utf8");

  assert.doesNotMatch(createTemplate, /封顶|room-rule-field|data-field="rate"/);
  assert.match(createTemplate, /is="room-score-info" data="{{mahjong:true}}"/);
  const info = fields.split('name="room-score-info"')[1].split('</template>')[0];
  assert.match(info, /换算比例.*散场时设置/);
  assert.doesNotMatch(info, /封顶|input|button|bindtap/);
  assert.doesNotMatch(roomTemplate, /封顶|rateText|capText/);
  const activeTemplate = roomTemplate.split('<block wx:elif="{{room.status === \'active\'}}">')[1].split('<block wx:elif="{{room.status === \'settled\'}}">')[0];
  assert.doesNotMatch(activeTemplate, /换算比例|settlementRateText/);
  assert.equal((roomTemplate.match(/换算比例/g) || []).length, 2);
  assert.match(roomTemplate, /hostRoomPassword/);
  assert.match(fields, /房主昵称/);
  assert.match(roomTemplate, /登录并绑定/);
});

test("active rooms expose top-bar settlement for hosts, remove draft undo and tug bars, and use queshen/podium styling", () => {
  const root = path.resolve(__dirname, "..", "pages/score/room");
  const template = fs.readFileSync(path.join(root, "index.wxml"), "utf8");
  const menu = fs.readFileSync(path.join(root, "controls.wxml"), "utf8");
  const style = fs.readFileSync(path.join(root, "controls.wxss"), "utf8");
  assert.match(template, /class="score-dock .*?bindtap="submitGifts"/s);
  assert.match(template, /bindtap="openPanel" data-panel="manage"/);
  assert.match(template, /wx:if="\{\{isHost\}\}" class="live-settle-btn .*?catchtap="handleHeaderSettlementTap"/);
  assert.match(menu, /isHost && .*?class="settle-button" bindtap="openSettlement"/);
  assert.doesNotMatch(template, /undoGiftDraft|退一步/);
  assert.doesNotMatch(template, /tug-track|领跑/);
  assert.match(template, /queshen-card/);
  assert.match(template, /雀神/);
  assert.match(template, /podium-tier-/);
  assert.match(style, /\.score-dock\s*\{[^}]*position:\s*fixed;[^}]*env\(safe-area-inset-bottom\)/s);
});

test("the room nickname has an online default avatar underneath the optional profile image", () => {
  const root = path.resolve(__dirname, "..");
  const fields = fs.readFileSync(path.join(root, "templates/room-create.wxml"), "utf8");
  const key = "avatars/cat.jpg";
  const fallback = fields.indexOf('src="' + key + '"');
  assert.ok(fallback >= 0 && fallback < fields.indexOf('src="{{avatarUrl}}"'));
  assert.match(fields, /<fb-asset\b[^>]*src="avatars\/cat\.jpg" fallback="avatars\/panda\.jpg"/);
  assert.match(fields, /data-src="{{avatarUrl}}".*binderror="handleAvatarError"/);
  assert.ok(!fs.existsSync(path.join(root, "assets", key)));
  assert.ok(assetUrl(key));
  const jpeg = fs.readFileSync(miniAssetSource(key));
  assert.equal(jpeg.readUInt16BE(0), 0xffd8);
  assert.equal(jpeg.readUInt16BE(jpeg.length - 2), 0xffd9);
});

test("mahjong room creation uses friend-room defaults and has no password confirmation", () => {
  const root = path.resolve(__dirname, "..");
  const createScript = fs.readFileSync(path.join(root, "utils/score-entry-base.js"), "utf8");
  const fields = fs.readFileSync(path.join(root, "templates/room-create.wxml"), "utf8");

  assert.match(createScript, /roomName:\s*"老友局"/);
  assert.match(createScript, /roomPassword:\s*"666666"/);
  assert.doesNotMatch(createScript, /confirmPassword/);
  assert.doesNotMatch(fields, /确认密码|confirmPassword/);
  for (const page of ["mahjong", "general", "poker"]) {
    const createTemplate = fs.readFileSync(path.join(root, "pages/score", page, "index.wxml"), "utf8");
    assert.match(createTemplate, /is="room-create-info".*name:roomName, nickname:hostNickname, password:roomPassword/);
    assert.match(createTemplate, /is="room-create-editor"/);
    assert.doesNotMatch(createTemplate, /确认密码|confirmPassword/);
  }
  for (const key of ["roomName", "hostNickname", "roomPassword"]) {
    assert.match(fields, new RegExp('data-field="[^"]*' + key + '[^"]*" bindtap="beginInlineEdit"'));
  }
});
