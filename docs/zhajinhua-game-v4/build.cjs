// 从工作区的实际小程序构建隔离的体验工程。只写入指定的新目录。
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const assert = require("node:assert/strict");
const miniAssetSource = require("../../frontend/scripts/mini-asset-source.cjs");
const root = path.resolve(__dirname, "../../miniprogram");
const compiler =
  process.env.WCC_DIR ||
  "/Applications/wechatwebdevtools.app/Contents/Resources/app.asar.unpacked/node_modules/wcc-exec";
const source = (p) => fs.readFileSync(path.join(root, p), "utf8");
const read = (p) => fs.readFileSync(path.join(__dirname, p), "utf8");
const route = "packages/three-card/table/index";
const components = ["fb-snow", "fb-confetti", "fb-toast", "fb-new-year", "fb-festival", "fb-asset", "score-poster-sheet"];
function build(out) {
  fs.mkdirSync(out, { recursive: true });
  const target = path.join(out, "miniprogram");
  fs.mkdirSync(target);
  const dest = (file) => path.join(target, file);
  const write = (file, value) => {
    fs.mkdirSync(path.dirname(dest(file)), { recursive: true });
    fs.writeFileSync(dest(file), typeof value === "string" ? value : JSON.stringify(value, null, 2));
  };
  const original = p => p.startsWith("assets/") ? miniAssetSource(p.slice("assets/".length)) : path.join(root, p);
  const copy = (p) => fs.cpSync(original(p), dest(p), { recursive: true });
  copy("packages/three-card");
  copy("assets/three-card");
  copy("assets/avatars");
  for (const key of components) copy("components/" + key);
  copy("libs/qrcode");
  for (const name of [
    "battle-cards.png",
    "dealer-crown.png",
    "room-avatar.jpg",
    "keyboard.png",
    "scan.png",
    "scan-white.png",
    "funbox-logo.png",
  ])
    copy("assets/icons/" + name);
  for (const name of [
    "room-create", "room-mode-tabs", "score-scan", "template-state", "lobby-host-actions", "room-members", "battle-avatar",
  ])
    copy("templates/" + name + ".wxml");
  const imports = new Set();
  function styles(p) {
    if (imports.has(p)) return;
    imports.add(p);
    copy(p);
    for (const m of source(p).matchAll(/@import\s+["']([^"']+)["']/g)) styles(path.join(path.dirname(p), m[1]));
  }
  styles("app.wxss");
  styles(route + ".wxss");
  for (const name of [
    "battle-link",
    "battle-api",
    "avatar-presets",
    "profile-avatar",
    "template-host",
    "template-contract",
    "template-catalog",
    "template-defaults",
    "ui-motion",
    "haptics",
    "theme",
    "role-themes",
    "festivals",
    "score-qr",
    "score-session",
    "score-visuals",
    "room-create",
    "room-members",
    "sheet-motion",
    "score-format",
    "score-poster",
  ])
    copy("utils/" + name + ".js");

  // 只替换外部数据来源，不替换页面、组件、动画、模板投影或任何游戏按钮。
  for (const f of [
    "zhajinhua-game-v1/engine",
    "zhajinhua-game-v3/hand",
    "zhajinhua-game-v3/ledger",
    "zhajinhua-game-v3/poster",
  ]) {
    write(f + ".js", read("../" + f + ".js").replaceAll("../../miniprogram/utils/", "../utils/"));
  }
  write("demo/room.js", read("room.js"));
  // 演示工程离线运行，以同一批源文件模拟已下载的资源。
  write("utils/online-assets.js", `
    exports.assetUrl = exports.cachedAsset = exports.currentCachedAsset = key => key ? "/assets/" + key : "";
    exports.loadAsset = async key => exports.assetUrl(key);
    exports.subscribeAssets = () => () => {};
  `);
  write("config/index.js", 'module.exports={API_BASE_URL:"",ACCESS_TOKEN_STORAGE_KEY:"local-demo-account"};');
  write("utils/discover-entries.js", "exports.recordRecentTool=()=>{};");
  write(
    "utils/auth.js",
    `
    const user = {id:"standalone-demo",displayName:"小北",presetAvatarPath:"/assets/icons/room-avatar.jpg"};
    exports.getAccessToken = () => wx.getStorageSync("demoGuest") ? "" : "local";
    exports.getStoredUser = () => user;
  `,
  );
  write(
    "utils/request.js",
    `
    const demo = require("../demo/room").createDemo();
    exports.demo = demo;
    exports.request = async ({path,data}) => {
      if (path === "/miniprogram/theme") return {defaultTheme:"default"};
      if (!path.startsWith("/miniprogram/three-card?")) throw Error("仅支持本地演示");
      return demo.send(data);
    };
  `,
  );
  write(
    "utils/score-realtime.js",
    'exports.connectScoreRealtime = options => require("./request").demo.watch(options); exports.openRealtimeSocket = () => wx.connectSocket();',
  );
  write(
    "utils/template-runtime.js",
    `
    const {defaults} = require("./template-contract");
    exports.createRuntime = (page,key,placement,hooks) => {
      let visible = false;
      return {
        show(){ visible=true; hooks.load({spec:defaults[key],revision:1}); },
        live(){ return visible; },
        hide(){ visible=false; hooks.onClear("inactive",""); }
      };
    };
  `,
  );
  write(
    "app.js",
    `App({onLaunch(){
    wx.removeStorageSync("funbox.three-card.last.standalone-demo");

  }});`,
  );
  write(
    "pages/auth/index.js",
    `Page({onLoad(){
    const guest = wx.getStorageSync("demoGuest");
    wx.showModal({title:"仅切换演示身份",content:guest?"切换到模拟账号「小北」？":"切换到游客身份？",
      success(res){if(res.confirm) wx.setStorageSync("demoGuest",!guest);},
      complete(){wx.navigateBack();}
    });
  }});`,
  );
  write("pages/auth/index.wxml", "<view/>");
  write("pages/auth/index.json", { navigationBarTitleText: "演示身份" });
  write("pages/index/index.js", 'Page({onLoad(){wx.reLaunch({url:"/' + route + '"});}});');
  write("pages/index/index.wxml", "<view/>");
  const config = JSON.parse(source("app.json"));
  const usingComponents = Object.fromEntries(
    components.filter((k) => config.usingComponents[k]).map((k) => [k, config.usingComponents[k]]),
  );
  write("app.json", {
    pages: [route, "pages/auth/index", "pages/index/index"],
    window: config.window,
    usingComponents,
    lazyCodeLoading: "requiredComponents",
  });
  const project = JSON.parse(source("project.config.json"));
  write("project.config.json", {
    ...project,
    projectname: "funbox-three-card-demo",
    packOptions: {
      include: ["assets/avatars", "assets/three-card"].map(value => ({ type: "folder", value })),
      ignore: [],
    },
  });
  const files = fs.readdirSync(target, { recursive: true }).filter((f) => fs.statSync(dest(f)).isFile());
  const originals = files.filter((f) =>
    ["packages/", "components/", "templates/", "assets/", "app.wxss"].some((prefix) =>
      f.startsWith(prefix),
    ),
  );
  for (const f of originals) assert.deepEqual(fs.readFileSync(dest(f)), fs.readFileSync(original(f)), f);
  console.log(originals.length, "份原页面、组件、模板、样式和资源通过逐字节核对");
  const compile = (bin, ext) =>
    execFileSync(
      path.join(compiler, bin),
      files.filter((p) => p.endsWith(ext)).map((f) => "./" + f),
      { cwd: target, encoding: "utf8", maxBuffer: 8 * 1024 * 1024 },
    );
  const wxml = compile("wcc", ".wxml");
  compile("wcsc", ".wxss");
  console.log("WXML / WXSS 编译通过", target);
  if (!fs.existsSync(path.join(__dirname, "browser.js"))) return;
  const load = (file) => fs.readFileSync(dest(file), "utf8");
  const css = (name) =>
    load(name).replace(/@import\s+["']([^"']+)["'];/g, (_, file) => css(path.join(path.dirname(name), file)));
  const stylesheets = ["app", route, ...components.map((c) => "components/" + c + "/index")].map((f) =>
    css(f + ".wxss"),
  );
  const assets = {};
  const modules = [];
  for (const f of files) {
    if (f.endsWith(".mp3")) assets["/" + f] = "data:audio/mpeg;base64," + fs.readFileSync(dest(f)).toString("base64");
    if (/\.(png|jpg)$/.test(f))
      assets["/" + f] =
        "data:image/" +
        (f.endsWith(".png") ? "png" : "jpeg") +
        ";base64," +
        fs.readFileSync(dest(f)).toString("base64");
    if (f.endsWith(".js"))
      modules.push(JSON.stringify(f.slice(0, -3)) + ": function(require,module,exports){\n" + load(f) + "\n}");
  }
  const data = JSON.stringify({
    assets,
    stylesheets,
    route,
    components,
    nav: JSON.parse(source(route + ".json")),
  });
  const script =
    `(function(){\n${wxml}\n})();\nconst bundle=${data}, modules={${modules.join(",\n")}};\n` + read("browser.js");
  const html = read("stage.html").replace("/*APP*/", () => script.replace(/<\/script/gi, "<\\/script"));
  const page = path.join(out, "index.html");
  fs.writeFileSync(
    page,
    html.replace("</head>", () => "<!--" + load("libs/qrcode/LICENSE") + "-->\n</head>"),
  );
  console.log("离线网页", page);
}
if (require.main === module) {
  if (!process.argv[2]) throw Error("请指定一个新输出目录");
  build(path.resolve(process.argv[2]));
}
module.exports = build;
