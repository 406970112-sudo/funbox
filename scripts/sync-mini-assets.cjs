// Run manually when changing media. Website builds never modify the client.
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { ASSET_BASE_URL } = require("../miniprogram/config");

const root = path.resolve(__dirname, "..");
const client = path.join(root, "miniprogram");
const dist = path.join(root, "frontend/dist");
execFileSync(process.execPath, [path.join(root, "frontend/scripts/build-mini-assets.mjs"), dist], { stdio: "inherit" });
const { files } = JSON.parse(fs.readFileSync(path.join(dist, "miniprogram/manifest.json"), "utf8"));

// Style sheets cannot call assetUrl at runtime. Pin their URLs to this build.
const updates = new Map();
for (const file of fs.readdirSync(client, { recursive: true })) {
  if (!file.endsWith(".wxss")) continue;
  const location = path.join(client, file);
  const before = fs.readFileSync(location, "utf8");
  const after = before.replace(/https:\/\/xwhub\.cn\/miniprogram\/([a-z0-9-]+\/[a-z0-9-]+)(?:\.[a-f0-9]{40})?\.(png|jpg)\b/g,
    (_, name, ext) => {
      const digest = files[name + "." + ext];
      if (!digest) throw new Error("Unknown background in " + file + ": " + name);
      return ASSET_BASE_URL + "/" + name + "." + digest + "." + ext;
    });
  if (before !== after) updates.set(location, after);
}
for (const [file, css] of updates) fs.writeFileSync(file, css);
fs.writeFileSync(path.join(client, "config/asset-seed.js"),
  "// First-launch versions. Later releases are discovered via manifest.json.\nmodule.exports = " +
  JSON.stringify(files, null, 2) + ";\n");
console.log("Updated first-launch versions and " + updates.size + " stylesheets.");
