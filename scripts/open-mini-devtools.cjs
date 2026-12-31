// macOS 上微信开发者工具可能卡在文稿目录的文件监听初始化。只将入口移到临时目录。
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const usage = "node scripts/open-mini-devtools.cjs [--auto-port 9420]";
const projectConfigs = new Set(["project.config.json", "project.private.config.json"]);
const codeFile = /\.(?:[cm]?js|ts|json|wxml|wxss|wxs|md)$|^LICENSE(?:\.txt)?$/i;
const inlineMedia = /data:\s*(?:image|audio|video|font)\/[\w.+-]+(?:;[^,"'\s)]*)?,\s*[^"'\s)\x60]|(?:<|%3c)svg(?:\s|%20|>)/i;

function createEntry(source, tempRoot = os.tmpdir()) {
  const root = fs.realpathSync(source);
  const temp = fs.realpathSync(tempRoot);
  if (temp === root || temp.startsWith(root + path.sep)) throw new Error("请将 TMPDIR 设在小程序目录外");
  const config = path.join(root, "project.config.json");
  if (!fs.lstatSync(config).isFile()) throw new Error("项目配置必须是普通文件");
  const { packOptions } = JSON.parse(fs.readFileSync(config, "utf8"));
  const ignored = new Set(["tests", ...(packOptions?.ignore || [])
    .filter(item => item.type === "file" || item.type === "folder")
    .map(item => path.normalize(item.value).replace(/\/$/, ""))]);

  // mkdtemp 创建私有目录。旧窗口可能有尚未保存的编辑，每次都用全新入口。
  const entry = fs.mkdtempSync(path.join(temp, "funbox-mini-"));
  function linkDirectory(dir) {
    for (const item of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
      const name = path.join(dir, item.name);
      if (item.name.startsWith(".") || item.name === "README.md" || ignored.has(name)) continue;
      const from = path.join(root, name);
      const to = path.join(entry, name);
      if (item.isDirectory()) {
        fs.mkdirSync(to);
        linkDirectory(name);
        continue;
      }
      if (!item.isFile() || !codeFile.test(item.name)) throw new Error("请检查小程序中的非源码文件或符号链接 " + name);
      // 开发者工具可能重写启动条件和项目设置，不能通过硬链接改回仓库。
      if (projectConfigs.has(name)) fs.copyFileSync(from, to);
      else fs.linkSync(from, to);
      const text = fs.readFileSync(to, "utf8");
      if (text.includes("\0") || inlineMedia.test(text)) throw new Error("发现二进制内容或内联媒体 " + name);
    }
  }
  try {
    linkDirectory("");
    return entry;
  } catch (error) {
    fs.rmSync(entry, { recursive: true, force: true });
    if (error.code === "EXDEV") throw new Error("无法跨盘建立硬链接，请将 TMPDIR 设在与原工程同一卷的私有目录");
    throw error;
  }
}

function command(args) {
  if (!args.length) return ["open"];
  const [flag, port] = args;
  if (args.length === 2 && flag === "--auto-port" && /^[1-9]\d{0,4}$/.test(port) && Number(port) <= 65535) {
    return ["auto", "--auto-port", port];
  }
  throw new Error(usage);
}

function main(args) {
  if (args.length === 1 && args[0] === "--help") return console.log(usage);
  const options = command(args);
  const cli = process.env.WECHAT_DEVTOOLS_CLI || "/Applications/wechatwebdevtools.app/Contents/MacOS/cli";
  fs.accessSync(cli, fs.constants.X_OK);
  const source = path.resolve(__dirname, "../miniprogram");
  const entry = createEntry(source);
  console.log("开发者工具临时入口", entry);
  console.log("源码为硬链接，改动可能同步到仓库。请只在原工程编辑", source);
  console.log("新增、删除或替换文件后请重新运行本命令，使用新窗口。");
  const result = spawnSync(cli, [...options, "--project", entry], { stdio: "inherit" });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
}

if (require.main === module) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

module.exports = { createEntry, command };
