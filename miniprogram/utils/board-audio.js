const { assetUrl, currentCachedAsset, loadAsset } = require("./online-assets");

const MAX_PLAYERS = 5;
const MAX_DELAY = 450;

// The two games share all cues except Xiangqi captures and checks.
function keyFor(cue) {
  return (cue === "capture" || cue === "check" ? "xiangqi/" : "gomoku/") + cue + ".mp3";
}

function createBoardAudio(gameId) {
  const chess = gameId === "xiangqi" || gameId === "junqi";
  const pool = new Map();
  let disposed = false;
  let request = 0;

  function release(item) {
    if (pool.get(item.src) !== item) return;
    pool.delete(item.src);
    try { item.player.destroy(); } catch { /* Native context already gone. */ }
  }

  function start(item) {
    if (pool.get(item.src) !== item || item.pending == null) return;
    const at = item.pending;
    item.pending = null;
    if (Date.now() - at > MAX_DELAY) return;
    try {
      if (item.played) item.player.seek(0);
      item.player.play();
      item.played = true;
    } catch { release(item); }
  }

  // Never swap src on a live context. Map insertion order tracks recent use.
  function playFile(src, at) {
    let item = pool.get(src);
    if (item) {
      pool.delete(src);
      pool.set(src, item);
      item.pending = at;
      if (item.ready) start(item);
      return;
    }
    if (pool.size >= MAX_PLAYERS) release(pool.values().next().value);
    try {
      const player = wx.createInnerAudioContext({ useWebAudioImplement: true });
      item = { player, src, pending: at, ready: !player.onCanplay };
      pool.set(src, item);
      player.onError(() => release(item));
      player.volume = chess ? 0.65 : 0.6;
      player.onCanplay?.(() => {
        item.ready = true;
        start(item);
      });
      player.src = src;
      if (item.ready) start(item);
    } catch { if (item) release(item); }
  }

  async function play(cue = "move") {
    if (disposed || !wx.createInnerAudioContext) return;
    const key = keyFor(cue);
    const url = assetUrl(key);
    if (!url) return;
    const id = ++request, at = Date.now();
    const src = currentCachedAsset(key) || await loadAsset(key);
    // A newer move, mute or leaving the table invalidates outstanding requests.
    if (src && request === id && url === assetUrl(key) && Date.now() - at <= MAX_DELAY) playFile(src, at);
  }

  function preload() {
    if (disposed || !wx.createInnerAudioContext) return;
    const cues = ["pick", "move", "start"];
    if (chess) cues.push("capture", "check");
    return Promise.all(cues.map(cue => loadAsset(keyFor(cue))));
  }

  function stop() {
    request++;
    for (const item of pool.values()) {
      item.pending = null;
      try { item.player.stop(); } catch { release(item); }
      if (!item.ready) release(item);
    }
  }

  function destroy() {
    disposed = true;
    request++;
    for (const item of pool.values()) release(item);
  }

  return { play, preload, stop, destroy };
}

module.exports = { createBoardAudio };
