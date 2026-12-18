// 在原生页面上模拟语音连接和麦克风，输出单文件演示。
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const buildTable = require("../zhajinhua-game-v4/build.cjs");

const read = (name) => fs.readFileSync(path.join(__dirname, name), "utf8");
if (!process.argv[2]) throw Error("请指定输出的 HTML 文件");
const output = path.resolve(process.argv[2]);
if (path.extname(output) !== ".html") throw Error("仅支持生成 .html");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "voice-preview-"));
try {
  buildTable(tmp);
  const table = fs.readFileSync(path.join(tmp, "index.html"), "utf8");
  const art = fs.readFileSync(path.join(__dirname, "../../miniprogram/packages/three-card/art/voice-tools.png")).toString("base64");
  const preview = [
    '<style id="voice-art">.vc-art{display:block;aspect-ratio:1;background:url(data:image/png;base64,' +
      art + ') left center / 200% 100% no-repeat}.vc-art.mic{background-position:right center}</style>',
    read("preview.html"),
    "<script>", read("preview.js"), "</script>",
  ].join("\n");
  fs.mkdirSync(path.dirname(output), {recursive: true});
  fs.writeFileSync(output, table.replace("</body>", () => preview + "\n</body>"));
  console.log("房间语音交互稿", output);
} finally {
  fs.rmSync(tmp, {recursive: true, force: true});
}
