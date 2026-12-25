const { assetUrl, currentCachedAsset, loadAsset } = require("../../../utils/online-assets");

const defaults = {
  audioOn: true, effects: true, speech: true, clipVol: 72, callVol: 88,
  speaker: "女声", lang: "川麻用语", joined: false, mic: false, silent: false,
};
const dialect = ["1", "11", "21", "hu", "self", "start", "end", "pass", "tick", "play"];
const kongLines = {
  kong: ["ming", "scming"],
  add: ["add", "scadd"],
  dark: ["dark", "rain"],
};

// Delays and gains follow the prototype. Each contact, wind and water layer
// gets an independent channel so the tile impact never cuts the weather short.
function cues(kind, n, seat, settings = defaults) {
  const result = [];
  if (!settings.audioOn || settings.mic) return result;
  const local = settings.lang === "川麻用语";
  const male = settings.speaker === "男声";
  function add(key, gain, delay, channel) {
    const speech = channel === "voice";
    if (!(speech ? settings.speech : settings.effects)) return;
    const volume = gain * (speech ? settings.callVol : settings.clipVol) / 100 * (settings.joined ? .76 : 1);
    if (volume > 0 && assetUrl(key)) result.push({ key, channel, delay, volume: Math.min(1, volume) });
  }
  function say(word, delay = 0, gain = .96) {
    if (!word) return;
    const line = kongLines[word]?.[local ? 1 : 0] ||
      (local && dialect.includes(String(word)) ? "sc" : "") + word;
    add("sichuan/" + (male ? "m-" : "f-") + line + ".mp3", gain, delay, "voice");
  }
  function fx(id, gain, delay = 0) { add("sichuan/s-" + id + ".mp3", gain, delay, id); }
  switch (kind) {
    case "kong":
      fx("gust", .56); fx("kong", .83, 148); say(kind, 83);
      break;
    case "dark":
      fx("rain", .45); fx("turn", .71, 63); fx("kong", .85, 171); fx("shower", .74, 222); say(kind, 83);
      break;
    case "add":
      fx("draw", .41); fx("swirl", .39, 18); fx("drop", .82, 222); fx("gust", .28, 280); say(kind, 83);
      break;
    case "pung":
      fx("pung", .82); fx("swirl", .41, 55); say(kind, 89);
      break;
    case "hu":
      fx("turn", .57); fx("strike", .36, 134); say(kind, 103);
      break;
    case "self":
      fx("draw", .59); fx("sparks", .37, 164); say(kind, 128);
      break;
    case "two":
    case "three":
      fx("reveal", .82); fx("two", .52, 210); say(kind === "three" ? "hu" : "two", 89);
      break;
    case "moon":
    case "bloom":
      fx("reveal", .82); fx(kind, .52, kind === "moon" ? 120 : 118);
      say("hu", 92); say(kind, male ? 790 : 861);
      break;
    case "drop":
      fx("drop", .94, seat ? 0 : 249); say(n, seat ? 138 : 155, .94);
      break;
    case "draw":
      fx("draw", .53);
      if (!seat) say(n, 82, .86);
      break;
    case "pick": fx("pick", .44); break;
    case "pass": say("pass"); fx("draw", .58, 397); break;
    case "swap": fx("shuffle", .63); say("swap", 280); break;
    case "shuffle": fx("shuffle", .66); break;
    case "lack": fx("draw", .54); say("lack", 80); break;
    case "lack0":
    case "lack1":
    case "lack2": fx("pick", .72); say(kind, 66); break;
    case "end":
    case "wash": fx("gong", .36); say(kind, 192); break;
    case "tick": add("three-card/clock.mp3", .48, 0, "clock"); say("tick", 130); break;
    case "voice": say(n); break;
    case "play":
    case "start": say(kind); break;
    case "chat":
    case "sticker":
      if (settings.silent) break;
      add("three-card/chat-pop.mp3", .24, 0, "chat");
      if (kind === "sticker") {
        if (n === 5) say("sc105", 60);
      } else if (n >= 201 && n <= 209) {
        say("sc" + ({ 201: 101, 202: 102, 207: 104 }[n] || n), 90);
      } else if (n) say("q" + n, 92, .87);
      break;
  }
  return result;
}

class TableAudio {
  constructor() {
    this.settings = { ...defaults };
    this.active = new Map();
    this.pending = new Set();
  }

  configure(options) {
    if (!options || !Object.keys(defaults).some(k => k in options && this.settings[k] !== options[k])) return;
    this.stop();
    this.settings = { ...this.settings, ...options };
    this.preload();
  }

  // Leave download slots for tiles and avatars, especially on the first visit.
  async preload() {
    if (!wx.createInnerAudioContext || !this.settings.audioOn || this.settings.mic) return;
    const batch = this.batch = {};
    const keys = new Set();
    for (const kind of ["pick", "draw", "drop", "swap", "lack", "pung", "hu", "self", "kong", "dark", "add"]) {
      for (const cue of cues(kind, 0, 0, this.settings)) keys.add(cue.key);
    }
    for (let n = 1; n <= 29; n++) {
      if (n % 10 === 0) continue;
      for (const cue of cues("voice", n, 0, this.settings)) keys.add(cue.key);
    }
    for (const key of keys) {
      if (batch !== this.batch || !await loadAsset(key)) return;
    }
  }

  release(channel) {
    const player = this.active.get(channel);
    if (!player) return;
    this.active.delete(channel);
    try { player.stop(); } catch { /* Already ended. */ }
    try { player.destroy(); } catch { /* Native context already released. */ }
  }

  stop() {
    this.batch = null;
    this.clearPlayback();
  }

  clearPlayback() {
    for (const job of this.pending) clearTimeout(job.timer);
    this.pending.clear();
    for (const channel of this.active.keys()) this.release(channel);
  }

  play(kind, n, seat) {
    if (!wx.createInnerAudioContext) return;
    const list = cues(kind, n, seat, this.settings);
    if (!list.length) return;
    // Picking and drawing are often part of the preceding action.
    if (!["pick", "draw", "chat", "sticker"].includes(kind)) this.clearPlayback();
    for (const job of this.pending) {
      if (list.some(cue => cue.channel === job.channel)) {
        clearTimeout(job.timer);
        this.pending.delete(job);
      }
    }
    for (const cue of list) this.prepare(cue);
  }

  async prepare({ key, delay, channel, volume }) {
    const job = { channel };
    const url = assetUrl(key);
    const target = Date.now() + delay;
    this.pending.add(job);
    const src = currentCachedAsset(key) || await loadAsset(key);
    const run = () => {
      if (!this.pending.delete(job) || !src || assetUrl(key) !== url || Date.now() - target > 450) return;
      this.release(channel);
      try {
        const player = wx.createInnerAudioContext({ useWebAudioImplement: true });
        this.active.set(channel, player);
        const done = () => { if (this.active.get(channel) === player) this.release(channel); };
        let started = false;
        const start = () => {
          if (started || this.active.get(channel) !== player) return;
          if (Date.now() - target > 450) return done();
          started = true;
          try { player.play(); } catch { done(); }
        };
        player.volume = volume;
        player.onError(done);
        player.onEnded?.(done);
        player.onCanplay?.(start);
        player.src = src;
        if (!player.onCanplay) start();
      } catch { this.release(channel); }
    };
    if (!this.pending.has(job)) return;
    const wait = target - Date.now();
    if (wait > 0) job.timer = setTimeout(run, wait);
    else run();
  }
}

module.exports = { cues, defaults, TableAudio };
