// Run from a release checkout. Check the actual GET responses the mini program
// will use, since the web server can answer a missing media URL with index.html.
const { createHash } = require("node:crypto");
const { readFileSync } = require("node:fs");
const source = require("../frontend/scripts/mini-asset-source.cjs");
const { ASSET_BASE_URL, API_BASE_URL } = require("../miniprogram/config");
const seed = require("../miniprogram/config/asset-seed");
const { systemAvatarIds } = require("../miniprogram/utils/avatar-presets");
const { assetUrl } = require("../miniprogram/utils/online-assets");

const contentTypes = { png: "image/png", jpg: "image/jpeg", mp3: "audio/mpeg" };
const sha1 = data => createHash("sha1").update(data).digest("hex");

async function fetchMedia(url, type) {
  const response = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(30000) });
  const mime = (response.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  if (response.status !== 200 || mime !== type) {
    await response.body?.cancel();
    throw new Error(`${url} returned HTTP ${response.status} ${mime || "(no type)"}, expected HTTP 200 ${type}`);
  }
  return Buffer.from(await response.arrayBuffer());
}

async function download(url, type) {
  // A transient connection failure should not discard a long full-library check.
  for (let attempt = 1; ; attempt++) {
    try {
      return await fetchMedia(url, type);
    } catch (error) {
      if (error.name !== "TimeoutError" && !error.cause?.code) throw error;
      if (attempt === 3) throw new Error(url + ": " + error.message, { cause: error });
      console.warn("Retrying " + url + " after " + error.message);
    }
  }
}

async function verifyMedia(group, base = ASSET_BASE_URL) {
  const keys = group === "listening" ? ["illustrations/listening-entry.png"]
    : group === "junqi" ? [
      "xiangqi/cup.png", "xiangqi/capture.mp3", "xiangqi/check.mp3", "share/share-tools.jpg",
      "icons/scan-clay.png", "icons/keyboard-clay.png", "three-card/chat-pop.mp3",
      ...Object.keys(seed).filter(key => key.startsWith("table-props/")),
    ]
    : Object.keys(seed).filter(key => group === "all" || key.split("/")[0] === group);
  if (!keys.length) throw new Error("Unknown media group: " + group);
  if (["gomoku", "xiangqi", "junqi"].includes(group)) {
    keys.push(...systemAvatarIds().map(id => "avatars/" + id + ".jpg"));
  }
  if (group === "xiangqi" || group === "junqi") {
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
  const workers = Array.from({ length: group === "all" ? 8 : 4 }, async () => {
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

async function verifyListening() {
  const root = API_BASE_URL + "/miniprogram";
  const checks = {
    entry: async () => {
      const page = JSON.parse(await download(root + "/page-entry/media.listening?contract=3&placement=discover", "application/json"));
      if (page.pageKey !== "media.listening" || page.access !== "visible" || !page.spec) throw new Error("Listening is unavailable in Discover");
    },
    books: async () => {
      const books = JSON.parse(await download(root + "/media/books?page=1", "application/json"));
      if (!Array.isArray(books.items) || !books.items[0]?.id) throw new Error("No books returned");
    },
    icon: () => verifyMedia("listening"),
    stream: async () => {
      // An unknown ticket must reach the Go handler without fetching a real chapter.
      const url = ASSET_BASE_URL + "/library/streams/00000000-0000-0000-0000-000000000000.m4a";
      const response = await fetch(url, { cache: "no-store", redirect: "manual", signal: AbortSignal.timeout(15000) });
      await response.body?.cancel();
      if (response.status !== 410) throw new Error(`Unknown ticket returned HTTP ${response.status}, expected 410`);
    },
  };
  const names = Object.keys(checks);
  const results = await Promise.allSettled(names.map(name => checks[name]()));
  const errors = results.flatMap((result, i) =>
    result.status === "rejected" ? [names[i] + ": " + result.reason.message] : []);
  if (errors.length) throw new Error(errors.join("\n"));
}

if (require.main === module) {
  const [group = "zombie"] = process.argv.slice(2);
  const fallback = new URL(new URL(ASSET_BASE_URL).pathname, API_BASE_URL).href;
  (async () => {
    if (group === "listening") {
      await verifyListening();
      console.log("Verified listening entry, book list, icon and stream routing");
      return;
    }
    for (const base of new Set([ASSET_BASE_URL, fallback])) {
      const { count, bytes } = await verifyMedia(group, base);
      console.log(`Verified ${count} files (${bytes} bytes) for ${group} at ${base}`);
    }
  })().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
module.exports = { verifyMedia, verifyListening };
