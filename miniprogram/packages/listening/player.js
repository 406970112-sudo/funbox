const { ASSET_BASE_URL } = require("../../config/index");
const { MODES, summary, chapter, clock } = require("./records");

const STALL_MS = 25000;

// Exactly one foreground player. A new context per source keeps callbacks from a
// previous track (including late onEnded) from advancing the current playlist.
class Player {
  constructor(library, settings, update, save) {
    this.library = library;
    this.settings = settings;
    this.update = update;
    this.save = save;
    this.request = 0;
    this.state = "idle";
  }

  get episode() { return this.album?.episodes[this.index]; }

  get skips() {
    return this.settings.skips.find(row => row.id === this.album.id) || { head: 0, tail: 0 };
  }

  status(state, audioError = "") {
    this.state = state;
    this.update({ state, audioError });
  }

  tick() {
    const seconds = Math.floor(this.position);
    this.update({
      position: seconds, duration: this.duration, elapsed: clock(seconds),
      remaining: this.duration ? "−" + clock(this.duration - seconds) : "--:--",
    });
  }

  checkpoint({ fromSeek = false } = {}) {
    // Only an explicit seek may update history after releasing the audio
    // context, and only if this chapter actually started playing.
    if (!this.played && !(fromSeek && this.chapterPlayed)) return;
    this.savedAt = Date.now();
    this.save({
      book: summary(this.album), episode: this.episode,
      time: Math.floor(this.position), duration: this.duration, updatedAt: this.savedAt,
    });
  }

  // A pause, hide or network error can occur between two time updates. Never
  // let the native clock resetting to zero overwrite a saved resume point.
  capture() {
    if (!this.audio || !this.played || this.state === "paused") return;
    let time;
    try { time = this.audio.currentTime; } catch { return; }
    if (Number.isFinite(time) && time > this.position && !this.seeking(time)) {
      this.position = time;
      this.tick();
      return true;
    }
  }

  release() {
    ++this.request;
    clearTimeout(this.watchdog);
    this.watchdog = null;
    const audio = this.audio;
    this.audio = null;
    this.played = false;
    this.seekUntil = 0;
    if (!audio) return;
    try { audio.destroy(); } catch { /* already released by WeChat */ }
  }

  fail(message) {
    this.checkpoint();
    this.release();
    this.status("error", message || "音频加载失败，请重试或切换章节");
  }

  recover(message) {
    if (this.timerExpired()) return;
    if (this.state === "paused") return this.release();
    this.capture();
    // A media ticket can expire while paused or during a range request.
    // Refresh once, preserving the chapter, progress, rate and sleep timer.
    if (this.audio && !this.retried) return this.select(this.album, this.index, this.position, true);
    this.fail(message);
  }

  watch() {
    clearTimeout(this.watchdog);
    const handle = this.watchdog = setTimeout(() => {
      if (handle !== this.watchdog || this.state === "paused" || this.timerExpired()) return;
      if (this.capture()) {
        if (this.state === "buffering") this.status("playing");
        this.checkpoint();
        this.watch();
      } else this.recover("音频加载超时，请重试");
    }, STALL_MS);
  }

  async select(album, index, offset, retried = false) {
    if (!album?.episodes[index] || this.timerExpired()) return;
    this.capture();
    this.checkpoint();
    this.release();
    if (album !== this.album || index !== this.index) this.chapterPlayed = false;
    this.album = album;
    this.index = index;
    this.retried = retried;
    const ep = this.episode;
    this.duration = Math.floor(ep.duration || 0);
    const { head, tail } = this.skips;
    this.position = Number.isFinite(offset) && offset >= 0 ? offset : head;
    if (this.duration && this.position >= this.duration) this.position = 0;
    this.update({ now: summary(album), episodeId: ep.id, nowLabel: chapter(ep) });
    this.tick();
    this.status("loading");
    const request = this.request;
    const active = () => this.request === request;
    this.watch();
    try {
      const { url } = await this.library.play(album.id, ep.id);
      if (!active() || this.timerExpired()) return;
      if (typeof url !== "string" || !url.startsWith(ASSET_BASE_URL + "/")) {
        this.fail("本集暂无可用音源，请换一集试试");
        return;
      }
      const ctx = this.audio = wx.createInnerAudioContext({ useWebAudioImplement: false });
      ctx.onPlay(() => {
        if (!active() || this.timerExpired()) return;
        if (this.state === "paused") return this.release();
        if (this.played && this.state !== "loading") return;
        this.watch();
        this.played = true;
        this.chapterPlayed = true;
        this.status("playing");
        this.checkpoint();
      });
      const paused = () => {
        if (!active() || this.state === "paused") return;
        this.capture();
        clearTimeout(this.watchdog);
        this.checkpoint();
        this.status("paused");
      };
      ctx.onPause(paused);
      ctx.onStop?.(() => {
        if (!active()) return;
        paused();
        this.release();
      });
      ctx.onWaiting?.(() => {
        if (!active() || this.state === "paused" || this.state === "buffering") return;
        this.status("buffering");
      });
      ctx.onTimeUpdate(() => {
        if (!active() || !this.played || this.state === "paused" || this.timerExpired()) return;
        const time = ctx.currentTime;
        if (!Number.isFinite(time) || time < this.position || this.seeking(time)) return;
        const duration = Number.isFinite(ctx.duration) && ctx.duration > 0 ? Math.floor(ctx.duration) : this.duration;
        // A stalled stream may keep firing waiting and time events. Only a
        // moving clock proves playback resumed and renews the timeout.
        const advanced = Math.floor(time) > Math.floor(this.position);
        if (time > this.position && this.state === "buffering") this.status("playing");
        if (advanced) this.watch();
        const changed = advanced || duration !== this.duration;
        this.position = time;
        this.duration = duration;
        if (tail && duration > tail && time >= duration - tail) return this.finish();
        if (!changed) return;
        this.tick();
        if (Date.now() - this.savedAt >= 10000) this.checkpoint();
      });
      ctx.onError(() => { if (active()) return this.recover(); });
      ctx.onEnded(() => { if (active() && this.played && this.state !== "paused") return this.finish(); });
      ctx.startTime = this.position;
      ctx.src = url;
      if (!active()) return;
      if (this.settings.rate !== 1) this.setRate(this.settings.rate);
      ctx.play();
    } catch (err) {
      if (active()) {
        if (this.audio) return this.recover();
        this.fail(err?.message);
      }
    }
  }

  setRate(rate) {
    try {
      if (this.audio) {
        this.audio.playbackRate = rate;
        if (this.audio.playbackRate !== rate) throw new Error();
      }
      this.settings.rate = rate;
      this.update({ rate });
    } catch {
      try { if (this.audio) this.audio.playbackRate = 1; } catch { /* read-only on older clients */ }
      this.settings.rate = 1;
      this.update({ rate: 1 });
      wx.showToast({ title: "当前设备不支持该倍速", icon: "none" });
    }
  }

  toggle() {
    if (!this.album || this.state === "loading") return;
    if (!this.audio) return this.select(this.album, this.index, this.state === "ended" ? undefined : this.position);
    const request = this.request;
    try {
      if (this.state === "paused") {
        this.status("loading");
        this.watch();
        this.audio.play();
      } else {
        this.capture();
        this.checkpoint();
        clearTimeout(this.watchdog);
        this.status("paused");
        this.audio.pause();
      }
    } catch {
      if (request === this.request) return this.recover();
    }
  }

  seeking(time) {
    // After a rewind some devices briefly report the old, higher timestamp.
    if (Date.now() < this.seekUntil && time > this.position + 2) return true;
    this.seekUntil = 0;
    return false;
  }

  seek(position) {
    if (!this.duration || !Number.isFinite(position)) return;
    const time = Math.min(this.duration, Math.max(0, position));
    // Hiding the page and finishing a chapter release the native context.
    // Keep the chosen start time without fetching a stream or playing audio.
    if (!this.audio && (this.state === "paused" || this.state === "ended")) {
      this.position = time;
      if (this.state === "ended" && time < this.duration) this.status("paused");
      this.tick();
      this.checkpoint({ fromSeek: true });
      return;
    }
    if (!this.audio || !this.played) return;
    try {
      this.seekUntil = time < this.position ? Date.now() + 2000 : 0;
      this.position = time;
      const request = this.request;
      this.audio.seek(time);
      if (request !== this.request) return;
      this.tick();
      this.checkpoint();
    } catch { this.fail(); }
  }

  finish() {
    if (this.timerExpired()) return;
    this.position = this.duration || this.position;
    this.tick();
    this.checkpoint();
    this.release();
    const { mode } = this.settings;
    const count = this.album.episodes.length;
    let next = this.index + 1;
    if (mode === MODES[1]) next = this.index;
    if (mode === MODES[2]) next = Math.floor(Math.random() * count);
    if ((this.left && --this.left === 0) || next >= count) {
      this.cancelTimer();
      this.status("ended");
      return;
    }
    if (this.left) this.update({ timerLabel: this.left + " 集后" });
    return this.select(this.album, next);
  }

  cancelTimer() {
    clearInterval(this.timer);
    this.timer = null;
    this.deadline = 0;
    this.left = 0;
    this.update({ timerLabel: "" });
  }

  timerExpired() {
    if (!this.deadline || Date.now() < this.deadline) return false;
    this.suspend();
    return true;
  }

  setTimer(minutes, episodes) {
    this.cancelTimer();
    if (episodes) {
      this.left = episodes;
      this.update({ timerLabel: episodes + " 集后" });
    } else if (minutes) {
      this.deadline = Date.now() + minutes * 60000;
      const refresh = () => {
        if (!this.deadline || this.timerExpired()) return;
        this.update({ timerLabel: clock(Math.ceil((this.deadline - Date.now()) / 1000)) });
      };
      refresh();
      this.timer = setInterval(refresh, 1000);
    }
  }

  suspend() {
    this.capture();
    this.checkpoint();
    this.cancelTimer();
    this.release();
    if (this.album && this.state !== "ended" && this.state !== "error") this.status("paused");
  }

  close() {
    this.suspend();
    this.album = null;
    this.status("idle");
    this.update({ now: null, episodeId: "", nowLabel: "" });
  }
}

module.exports = Player;
