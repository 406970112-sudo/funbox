// Run from a release checkout. Check the actual GET responses the mini program
// will use, since the web server can answer a missing media URL with index.html.
const { createHash } = require("node:crypto");
const { readFileSync } = require("node:fs");
const source = require("../frontend/scripts/mini-asset-source.cjs");
const { ASSET_BASE_URL, API_BASE_URL } = require("../miniprogram/config");
const seed = require("../miniprogram/config/asset-seed");
const { assetUrl } = require("../miniprogram/utils/online-assets");

const contentTypes = { png: "image/png", jpg: "image/jpeg", mp3: "audio/mpeg" };
const sha1 = data => createHash("sha1").update(data).digest("hex");

async function download(url, type) {
  const response = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(15000) });
  const mime = (response.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  if (response.status !== 200 || mime !== type) {
    await response.body?.cancel();
    throw new Error(`${url} returned HTTP ${response.status} ${mime || "(no type)"}, expected ${type}`);
  }
  return Buffer.from(await response.arrayBuffer());
}

async function verifyMedia(group, base = ASSET_BASE_URL) {
  const keys = Object.keys(seed).filter(key => key.split("/")[0] === group);
  if (!keys.length) throw new Error("Unknown media group: " + group);
  if (group === "gomoku" || group === "xiangqi") {
    keys.push("avatars/cat.jpg", "avatars/girl-braids.jpg");
  }
  if (group === "xiangqi") {
    keys.push("gomoku/maple.jpg", ...Object.keys(seed).filter(key => /^gomoku\/.+\.mp3$/.test(key)));
  }
  if (group === "sichuan") {
    keys.push("points/coin.png", "three-card/clock.mp3", "three-card/chat-pop.mp3");
  }
  if (group === "sangong") {
    keys.push("three-card/chat-pop.mp3");
  }
  const url = base.replace(/\/+$/, "");
  const manifest = await download(url + "/manifest.json?t=" + Date.now(), "application/json");
  const { files } = JSON.parse(manifest);
  const pending = [];
  for (const key of keys) {
    const digest = sha1(readFileSync(source(key)));
    if (seed[key] !== digest) throw new Error("First-launch digest mismatch: " + key);
    if (files?.[key] !== digest) throw new Error("Missing or outdated entry in " + url + "/manifest.json: " + key);
    pending.push({ key, digest, url: assetUrl(key).replace(ASSET_BASE_URL, url) });
  }
  let bytes = 0;
  const workers = Array.from({ length: 4 }, async () => {
    while (pending.length) {
      const item = pending.shift();
      const data = await download(item.url, contentTypes[item.key.split(".").pop()]);
      if (sha1(data) !== item.digest) throw new Error("Downloaded content mismatch: " + item.key);
      bytes += data.length;
    }
  });
  await Promise.all(workers);
  return { count: keys.length, bytes };
}

if (require.main === module) {
  const [group = "zombie"] = process.argv.slice(2);
  const fallback = new URL(new URL(ASSET_BASE_URL).pathname, API_BASE_URL).href;
  (async () => {
    for (const base of new Set([ASSET_BASE_URL, fallback])) {
      const { count, bytes } = await verifyMedia(group, base);
      console.log(`Verified ${count} files (${bytes} bytes) for ${group} at ${base}`);
    }
  })().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
module.exports = { verifyMedia };
