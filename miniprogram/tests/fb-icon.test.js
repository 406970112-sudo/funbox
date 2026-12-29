const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { execFileSync } = require("node:child_process");

const root = path.join(__dirname, "..");
const read = file => fs.readFileSync(path.join(root, file), "utf8");
const icon = "components/fb-icon/index";
const compilers = process.env.WCC_DIR ||
  "/Applications/wechatwebdevtools.app/Contents/Resources/app.asar.unpacked/node_modules/wcc-exec";
const wcc = path.join(compilers, process.platform === "win32" ? "wcc.exe" : "wcc");

function iconNames() {
  const names = new Set();
  for (const file of fs.readdirSync(root, { recursive: true })) {
    if (!file.endsWith(".wxml")) continue;
    for (const [, name] of read(file).matchAll(/<fb-icon\b[^>]*?\bname="([^"]+)"/g)) {
      if (!name.includes("{{")) names.add(name);
      // 三元表达式中的比较值（例如 playing）不是图标名。
      else for (const [, variant] of name.matchAll(/[?:]\s*'([^']+)'/g)) names.add(variant);
    }
  }
  return names;
}

test("共享图标按名称和状态解析，线上素材在未加载时有独立占位", {
  skip: !fs.existsSync(wcc) && "需要微信开发者工具的 wcc",
}, () => {
  assert.equal(require("../app.json").usingComponents["fb-icon"], "/" + icon);
  const file = "./" + icon + ".wxml";
  const runtime = { window: {}, console };
  vm.runInNewContext(execFileSync(wcc, [file], { cwd: root, encoding: "utf8" }), runtime);
  const render = runtime.$gwx(file);
  let component;
  vm.runInNewContext(read(icon + ".js"), { Component: spec => { component = spec; } });
  const clone = vm.runInContext("JSON.parse", runtime);
  const symbols = read("components/fb-icon/symbols.wxss");
  const board = read("templates/board-icon.wxss");
  const sheet = read(icon + ".wxss");
  const assets = { keyboard: "icons/keyboard-clay.png", users: "workbench/users.png" };
  const names = iconNames();
  for (const name of ["keyboard", "users", "volume", "mute", "star", "star-gold", "play", "pause", "leave"]) {
    assert.ok(names.has(name), name);
  }
  for (const name of names) {
    const data = clone(JSON.stringify({ ...component.data, name, size: "18px" }));
    const [wrapper] = render(data, {}, {}).children;
    assert.equal(wrapper.attr.style, "font-size:18px", name);
    assert.equal(wrapper.children.length, 1, name);
    const [body] = wrapper.children;
    if (assets[name]) {
      assert.equal(body.tag, "wx-fb-asset");
      assert.equal(body.attr.src, assets[name]);
      assert.equal(body.attr.fallback, "");
      assert.ok(require("../config/asset-seed")[body.attr.src]);
      assert.ok(sheet.includes("." + body.children[0].attr.class + " {"), name);
    } else if (body.attr.class.includes("board-icon-art")) {
      const shape = body.attr.class.split(" ").at(-1);
      assert.ok(board.includes("." + shape + " .board-icon-base"), name);
    } else {
      const shape = body.children[0].attr.class.split(" ").at(-1);
      assert.match(symbols, new RegExp("\\." + shape + "(?=[\\s:,\\{])"), name);
    }
  }
});

test("听书上下集、快进快退和播放状态继续绑定原来的操作", () => {
  const markup = read("packages/listening/index.wxml");
  const controls = markup.slice(markup.indexOf('class="controls"'), markup.indexOf('class="options"'));
  const buttons = controls.match(/<button\b[\s\S]*?<\/button>/g);
  assert.equal(buttons.length, 5);
  for (const [index, delta, name] of [[0, -1, "prev"], [1, -15, "backward"], [3, 15, "forward"], [4, 1, "next"]]) {
    const button = buttons[index];
    const jump = Math.abs(delta) === 15;
    assert.ok(button.includes('data-step="' + delta + '"'));
    assert.ok(button.includes('bindtap="' + (jump ? "rewind" : "adjacent") + '"'));
    assert.ok(button.includes('name="' + name + '"'));
    if (jump) assert.match(button, />15</);
  }
  assert.match(buttons[2], /bindtap="togglePlay" disabled="{{state === 'loading'}}"/);
  assert.ok(buttons[2].includes("state === 'playing' || state === 'buffering' ? 'pause-white' : 'play-white'"));
  assert.ok(read("packages/fishing/index.wxml").includes("playing ? 'pause-white' : 'play-white'"));
});

test("常用道具、音乐和音效切换后保留图形及文字含义", () => {
  const props = read("components/fb-prop-stage/index.wxml");
  assert.match(props, /catchtap="pin" disabled="{{busy \|\| saved}}"[^>]*>[^]*?saved \? 'star-gold' : 'star'/);
  const game = read("packages/zombie/game/index.wxml");
  assert.ok(game.includes("music ? 'note' : 'note-off'"));
  assert.ok(game.includes("sound ? 'volume' : 'mute'"));
  assert.ok(read("packages/panda/index.wxml").includes("music || effects ? 'volume' : 'mute'"));
  assert.match(read("packages/paws/index.wxml"), /data-go="pause"[^>]*>\s*<fb-icon name="pause"/);
});
