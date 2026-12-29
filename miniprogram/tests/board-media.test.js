const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { imageSize } = require("image-size");
const { PNG } = require("pngjs");
const source = require("../../frontend/scripts/mini-asset-source.cjs");
const seed = require("../config/asset-seed");
const { systemAvatarIds } = require("../utils/avatar-presets");
const { boardAvatars } = require("../utils/board-avatars");

test("新旧房间与人机练习的两张头像和两张备用图都不重复，重进后保持一致", () => {
  const pool = new Set(systemAvatarIds().map(id => "avatars/" + id + ".jpg"));
  const rooms = new Set();
  for (let code = 123400; code < 123500; code++) {
    for (const members of [
      [{}, {}],
      [{ avatarPreset: "girl-braids" }, { avatarPreset: "boy-cap" }],
      [{ avatarPreset: "tulip" }, { avatarPreset: "tulip" }],
      [{ avatarPreset: "tulip" }, { avatarUrl: "/avatars/a.jpg", avatarPreset: "tulip" }],
    ]) {
      const faces = boardAvatars(members, String(code));
      assert.deepEqual(faces, boardAvatars(members, code));
      const keys = faces.flatMap(face => [face.presetKey, face.backupKey]);
      assert.equal(new Set(keys).size, 4);
      for (const key of keys) assert.ok(pool.has(key) && seed[key], key);
      if (members[1].avatarUrl) assert.ok(!keys.includes("avatars/tulip.jpg"));
      if (!members[0].avatarPreset) rooms.add(faces[0].presetKey);
    }
  }
  assert.equal(rooms.size, pool.size);
});

for (const game of ["gomoku", "xiangqi"]) {
  test(game + " 分包不再打包图片与音效，清除旧素材目录的强制包含规则", () => {
    const packagePath = "packages/" + game;
    const files = fs.readdirSync(path.join(__dirname, "..", packagePath), { recursive: true });
    assert.deepEqual(files.filter(file => /\.(png|jpe?g|webp|wav|mp3)$/i.test(file)), []);
    const { include } = require("../project.config.json").packOptions;
    assert.ok(!include.some(({ value }) => value.startsWith(packagePath + "/art")));
  });

  test(game + " 首启可加载透明棋盘和奖杯，邀请图为独立 5:4 JPEG", () => {
    for (const file of ["pieces.png", "cup.png", "invite.jpg"]) {
      const key = game + "/" + file;
      assert.ok(seed[key], key);
      assert.equal(source(key), path.resolve(__dirname, "../../frontend/assets", key));
      const bytes = fs.readFileSync(source(key));
      if (file.endsWith(".jpg")) {
        const { type, width, height } = imageSize(bytes);
        assert.equal(type, "jpg");
        assert.equal(width * 4, height * 5);
        assert.equal(bytes.readUInt16BE(bytes.length - 2), 0xffd9);
      } else {
        const { width, height, data } = PNG.sync.read(bytes);
        assert.equal(width, height);
        assert.ok(width <= 460);
        let clear = 0, visible = 0;
        for (let i = 3; i < data.length; i += 4) {
          if (data[i] < 8) clear++;
          if (data[i] > 240) visible++;
        }
        assert.ok(Math.min(clear, visible) > width * height * 0.2, key);
      }
    }
    assert.ok(seed["gomoku/maple.jpg"]);
    for (const id of systemAvatarIds()) assert.ok(seed["avatars/" + id + ".jpg"]);
    if (game === "xiangqi") {
      assert.ok(seed["xiangqi/disks.png"]);
      const { width, height } = PNG.sync.read(fs.readFileSync(source("xiangqi/disks.png")));
      assert.equal(width, height);
    }
  });
}

const common = ["move", "pick", "start", "hint", "undo", "tick", "on", "win", "loss", "draw"];
test("两棋种共用十种短音，吃子和将军独立，每条均为完整的 64 kbps 单声道 MP3", () => {
  const keys = common.map(name => "gomoku/" + name + ".mp3").concat("xiangqi/check.mp3", "xiangqi/capture.mp3");
  const sounds = Object.keys(seed).filter(key => /^(gomoku|xiangqi)\/.+\.mp3$/.test(key));
  assert.deepEqual(sounds.sort(), keys.sort());
  assert.equal(new Set(keys.map(key => seed[key])).size, keys.length);
  for (const key of keys) {
    const bytes = fs.readFileSync(source(key));
    // MPEG-2 Layer III, 22.05 kHz 与原 PCM 一致。每帧 576 个样本。
    let pos = 0;
    while (pos < bytes.length) {
      assert.equal(bytes.readUInt16BE(pos) & 0xfffe, 0xfff2, key);
      assert.equal(bytes[pos + 2] & 0xfc, 0x80, key);
      assert.equal(bytes[pos + 3] >> 6, 3, key);
      pos += Math.floor(72000 * 64 / 22050) + ((bytes[pos + 2] >> 1) & 1);
    }
    assert.ok(pos > 500 && pos === bytes.length, key);
  }
});
