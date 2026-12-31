const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createEntry, command } = require("../open-mini-devtools.cjs");

function fixture(t) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "funbox-open-test-"));
  t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
  const root = path.join(temp, "文稿 工作", "miniprogram");
  const write = (name, data) => {
    const file = path.join(root, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, data);
  };
  write("project.config.json", JSON.stringify({
    miniprogramRoot: "./", setting: { urlCheck: true },
    packOptions: { ignore: [{ type: "folder", value: "tests" }, { type: "file", value: "lib/skip.js" }] },
  }));
  write("project.private.config.json", JSON.stringify({ condition: { miniprogram: { current: 2 } } }));
  write("pages/index.js", "Page({})");
  return { root, temp, write, launch: () => createEntry(root, temp) };
}

test("入口只读入本次项目文件，代码共享 inode，开发工具设置保留且隔离", t => {
  const { root, write, launch } = fixture(t);
  const skipped = ["tests/data.js", "README.md", "lib/skip.js", ".DS_Store", ".hidden/value.js"];
  skipped.forEach(name => write(name, "ignored"));
  write("lib/LICENSE.txt", "license");
  const entry = launch();
  assert.equal(fs.statSync(entry).mode & 0o077, 0);
  for (const name of skipped) assert.equal(fs.existsSync(path.join(entry, name)), false);
  for (const name of ["pages/index.js", "lib/LICENSE.txt"]) {
    const src = fs.statSync(path.join(root, name));
    const dest = fs.statSync(path.join(entry, name));
    assert.equal(dest.dev, src.dev);
    assert.equal(dest.ino, src.ino);
  }
  for (const name of ["project.config.json", "project.private.config.json"]) {
    const before = fs.readFileSync(path.join(root, name));
    assert.deepEqual(fs.readFileSync(path.join(entry, name)), before);
    fs.writeFileSync(path.join(entry, name), "{}");
    assert.deepEqual(fs.readFileSync(path.join(root, name)), before);
  }
});

test("重开能跟上原子保存、增删文件，也不覆盖旧窗口的内容", t => {
  const { root, write, launch } = fixture(t);
  write("old.js", "old");
  const first = launch();
  write("new.js", "updated");
  fs.renameSync(path.join(root, "new.js"), path.join(root, "pages/index.js"));
  fs.unlinkSync(path.join(root, "old.js"));
  write("added.js", "added");
  fs.writeFileSync(path.join(first, "pages/index.js"), "previous window");
  const next = launch();
  assert.notEqual(first, next);
  assert.equal(fs.readFileSync(path.join(next, "pages/index.js"), "utf8"), "updated");
  assert.equal(fs.readFileSync(path.join(first, "pages/index.js"), "utf8"), "previous window");
  assert.equal(fs.existsSync(path.join(next, "old.js")), false);
  assert.equal(fs.existsSync(path.join(next, "added.js")), true);
});

test("拒绝本地美术、符号链接和写入工程内部，失败不残留半成品", t => {
  const { root, temp, write, launch } = fixture(t);
  assert.throws(() => createEntry(root, root), /TMPDIR/);
  write("test.png", "placeholder");
  assert.throws(launch, /test\.png/);
  fs.unlinkSync(path.join(root, "test.png"));
  write("bad.js", "binary\0");
  assert.throws(launch, /二进制/);
  write("bad.js", 'const image = "data:image/png;base64,placeholder"');
  assert.throws(launch, /内联媒体/);
  fs.unlinkSync(path.join(root, "bad.js"));
  fs.symlinkSync("pages/index.js", path.join(root, "alias.js"));
  assert.throws(launch, /alias\.js/);
  assert.equal(fs.readdirSync(temp).length, 1);
  assert.equal(fs.statSync(path.join(root, "pages/index.js")).nlink, 1);
});

test("只支持打开项目和显式指定自动化端口，无上传或任意转发", () => {
  assert.deepEqual(command([]), ["open"]);
  assert.deepEqual(command(["--auto-port", "9420"]), ["auto", "--auto-port", "9420"]);
  for (const args of [["upload"], ["--project", "/tmp"], ["--auto-port"], ["--auto-port", "0"],
    ["--auto-port", "65536"], ["--auto-port", "42", "--upload"]]) {
    assert.throws(() => command(args), /open-mini-devtools/);
  }
});
