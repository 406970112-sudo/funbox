const { openRealtimeSocket } = require("../../../utils/score-realtime");
const { openVoiceHTTP } = require("./voice-http");
const { VoicePlayer, startCapture, stopCapture, dictating } = require("./voice-media");

const toast = (title) => wx.showToast({ title, icon: "none" });
const volumeKey = "funbox.table.voice.volume";
const call = (name, options = {}) =>
  new Promise((resolve, reject) => wx[name]({ ...options, success: resolve, fail: reject }));
const terminalErrors = ["score_not_found", "score_action_forbidden", "score_invalid_input", "unauthorized",
  "mini_feature_maintenance", "mini_feature_restricted", "rate_limited", "voice_session_closed"];
const closeSocket = (socket) => {
  try { socket?.close({ code: 1000 }); } catch { /* already closed */ }
};

// The white icon labels the action. The dark member icon shows the current mic state.
const micButtons = {
  off: { label: "只听", action: "开麦", icon: 3, statusIcon: 8 },
  opening: { label: "开麦中", action: "取消开麦", icon: 11, statusIcon: 11 },
  on: { label: "已开麦", action: "闭麦", icon: 3, statusIcon: 7 },
};

function systemMicDenied() {
  try { return wx.getAppAuthorizeSetting?.()?.microphoneAuthorized === "denied"; }
  catch { return false; } // Older clients can still request scope.record.
}

function micError(error) {
  const message = error?.errMsg || error?.message || "";
  if (error?.errno === 112 || /not declared.*privacy/i.test(message)) return "小程序隐私指引未声明麦克风";
  if (systemMicDenied()) return "请在手机设置中允许微信使用麦克风";
  if (/privacy|隐私/i.test(message)) return "同意隐私指引后才能开麦";
  if (/auth|permission|权限/i.test(message)) return "未授权麦克风，可再次点击开麦";
  if (/stalled/i.test(message)) return "录音中断，轻点重新开麦";
  if (/timeout/i.test(message)) return "录音超时，请重新开麦";
  if (/busy|occupied|占用/i.test(message)) return "麦克风被占用，请稍后重试";
  return "未能开麦，请稍后重试";
}

async function allowMic(current, typing = false, partner) {
  const { authSetting } = await call("getSetting");
  if (!current()) return false;
  const permission = authSetting?.["scope.record"];
  const system = systemMicDenied();
  if (system || permission === false) {
    const action = typing ? "点输入框的麦克风" : "点开麦";
    const { confirm } = await call("showModal", {
      title: "麦克风权限已关闭",
      content: (system ? "请在手机设置中允许微信使用麦克风" : "请在小程序设置中允许使用麦克风") + "，返回对局后再" + action + "。",
      cancelText: typing ? "继续打字" : "继续只听", confirmText: "去设置", confirmColor: "#2d5bff",
    });
    if (!current() || !confirm) return false;
    if (system && !wx.openAppAuthorizeSetting) toast("请在手机设置中允许微信使用麦克风");
    else await call(system ? "openAppAuthorizeSetting" : "openSetting");
    return false;
  }
  if (!permission && !typing) {
    const { confirm } = await call("showModal", {
      title: "允许使用麦克风？",
      content: "开麦后，" + (partner ? "已加入语音的" + partner : "同桌已加入语音的牌友") + "能听到你说话。你可以随时闭麦。",
      cancelText: "继续只听", confirmText: "允许开麦", confirmColor: "#2d5bff",
    });
    if (!current() || !confirm) return false;
  }
  // Privacy consent may be requested again after the privacy guide changes.
  if (wx.requirePrivacyAuthorize) await call("requirePrivacyAuthorize");
  if (!current()) return false;
  if (!permission) await call("authorize", { scope: "scope.record" });
  return true;
}

class TableVoice {
  constructor(page) {
    this.page = page;
    this.volume = 100;
    try {
      const value = wx.getStorageSync(volumeKey);
      if (Number.isFinite(value) && value >= 50 && value <= 200) this.volume = value;
    } catch { /* use the default volume */ }
    this.muted = new Set();
    this.speaking = new Map();
    this.members = [];
    this.network = ({ isConnected }) => {
      if (!this.wanted || this.paused) return;
      if (!isConnected) this.reset();
      else if (!this.link) this.connect();
    };
    this.interrupt = () => this.closeMic();
    this.resumeAudio = () => this.player?.resume();
  }

  // A version-only heartbeat omits the hand. Only the full snapshot decides
  // whether this is still the same table and the same admission epoch.
  observe(room, count = 0) {
    const key = room.hand && !room.viewer && !room.final && !room.voiceDisabled ? [room.roomId || room.code, room.voiceEpoch || 0, room.members[room.me].id].join("/") : "";
    // A direct rematch keeps the connection but can append new seats.
    const resized = this.size !== room.members.length;
    this.size = room.members.length;
    if (key !== this.key) {
      this.dismissGuide();
      this.guide = null;
      if (this.wanted) this.leave();
      this.key = key;
      this.me = room.me;
    } else if (resized && this.joined) {
      // The new seat's voice roster can arrive before the table update.
      this.applyRoster();
    }
    if (!this.joined && (this.count !== count || this.paused)) {
      this.count = count;
      this.render();
    }
    if (this.paused && key) this.connect();
  }

  // Both tables already tick while visible. Wait for a quiet turn before
  // claiming, and never restart the five-second window when joining voice.
  guideTick() {
    const { data, room, api } = this.page;
    if (!this.key || !data.voiceAvailable || data.mode !== "table" || !room?.hand) return;
    if (this.guide && !this.guide.ready && !data.voiceGuide) return;
    if (room.hand.turn < 0 || room.hand.turn === room.me || data.sheet || data.duel ||
        data.moreOpen || data.chatOpen || data.chatQuickOpen || data.voicePanel || data.voiceHint ||
        data.chatDanmaku?.length || data.chatBubbles?.[room.me]) {
      if (data.voiceGuide) this.dismissGuide();
      return;
    }
    if (data.voiceGuide || data.banners?.length || data.voice.connecting || data.voice.opening) return;
    if (!this.guide) return this.claimGuide(api, room);
    this.guide.ready = false;
    this.page.setData({ voiceGuide: true });
    this.guideTimer = setTimeout(() => this.dismissGuide(), 5000);
  }

  async claimGuide(api, room) {
    const claim = this.guide = { ready: false };
    const seq = this.page.seq;
    let result;
    try {
      result = await api.send({ action: "voiceGuide", code: room.code, voiceEpoch: room.voiceEpoch || 0 });
    } catch {
      return; // Never guess eligibility offline or retry on every clock tick.
    }
    if (!result?.show || claim !== this.guide || !this.page.live(seq) || this.page.api !== api) return;
    claim.ready = true;
    this.guideTick();
  }

  dismissGuide() {
    clearTimeout(this.guideTimer);
    if (this.page.data.voiceGuide) this.page.setData({ voiceGuide: false });
  }

  render() {
    const speaking = {};
    this.speaking.forEach((_, seat) => { speaking[seat] = true; });
    const list = this.members.map(({ seat, mic }) => ({
      seat, mic: seat === this.me ? !!this.mic : mic,
      muted: seat !== this.me && (this.all || this.muted.has(seat)),
      speaking: !!speaking[seat],
    }));
    const count = this.joined ? list.length : this.count || 0;
    const micButton = this.opening ? micButtons.opening : this.mic ? micButtons.on : micButtons.off;
    this.page.audio?.duck?.(this.joined, this.speaking.size > 0);
    this.page.setData({
      voice: {
        count, list, speaking, joined: !!this.joined, mic: !!this.mic, all: !!this.all,
        volume: this.volume, quiet: !!this.quiet,
        micButton: this.all && micButton === micButtons.off ? { ...micButton, label: "已闭麦" } : micButton,
        mutedCount: list.filter(p => p.muted).length,
        opening: !!this.opening, connecting: !!this.wanted && !this.joined,
        retrying: !!this.restoring || this.attempt > 0,
      },
    });
  }

  setVolume(value) {
    if (!Number.isFinite(value) || !this.joined) return;
    this.volume = Math.min(200, Math.max(50, Math.round(value)));
    this.player.setVolume(this.volume / 100);
    this.render();
    try { wx.setStorageSync(volumeKey, this.volume); } catch { /* session only */ }
  }

  tapRoom() {
    if (!this.key || !this.page.room?.hand || !this.page.live()) return;
    if (this.joined) {
      this.dismissGuide();
      return this.page.setData({ voicePanel: true, moreOpen: false, chatQuickOpen: false, voiceHint: "" });
    }
    if (this.page.data.moreOpen) this.page.setData({ moreOpen: false });
    if (this.wanted) return this.leave();
    if (!wx.createWebAudioContext || !wx.connectSocket) return toast("当前微信版本不支持语音，请更新微信");
    this.wanted = true;
    this.useHTTP = false;
    this.attempt = 0;
    wx.onNetworkStatusChange?.(this.network);
    this.connect();
  }

  async connect() {
    if (!this.wanted || !this.key || !this.page.live()) return;
    this.paused = false;
    clearTimeout(this.retry);
    this.retry = null;
    const link = this.link = { pendingOns: 0 };
    const current = () => this.link === link;
    const fail = (e) => { if (current()) this.disconnected(e); };
    try {
      this.player = new VoicePlayer();
      this.player.setVolume(this.volume / 100);
    } catch {
      this.leave();
      return toast("当前设备无法播放房间语音");
    }
    wx.onAudioInterruptionBegin?.(this.interrupt);
    wx.onAudioInterruptionEnd?.(this.resumeAudio);
    this.render();
    this.timeout = setTimeout(fail, 10000);
    try {
      const { code, voiceEpoch } = this.page.room;
      const { ticket } = await this.page.api.send({ action: "voice", code, voiceEpoch: voiceEpoch || 0 });
      if (!current()) return;
      if (!ticket || !this.page.live()) return this.leave();
      const receive = ({ data }) => {
        if (!current()) return;
        if (!this.page.live()) return this.leave();
        this.last = Date.now();
        if (typeof data !== "string") return this.listen(data);
        if (data === "pong") {
          link.pingAt = 0;
          return;
        }
        let members;
        try { members = JSON.parse(data); } catch { return fail(); }
        if (!Array.isArray(members) || !members.some(p => p?.seat === this.me)) return fail();
        this.roster(members);
      };
      if (this.useHTTP) {
        link.socket = openVoiceHTTP(ticket, receive, fail, this.page.api.voicePath);
        return;
      }
      link.tryingSocket = true;
      clearTimeout(this.timeout);
      this.timeout = setTimeout(fail, this.page.data.online ? 6000 : 3000);
      const socket = openRealtimeSocket(ticket, fail);
      if (!current()) return closeSocket(socket);
      link.socket = socket;
      socket.onError(fail);
      socket.onClose(fail);
      socket.onMessage(receive);
    } catch (e) {
      fail(e);
    }
  }

  roster(members) {
    if (!this.joined) {
      clearTimeout(this.timeout);
      this.joined = true;
      this.attempt = 0;
      this.pulse = setInterval(() => {
        const now = Date.now();
        const link = this.link;
        if (!link) return;
        // WebSocket pongs follow all previously uploaded audio. Incoming
        // speech by itself cannot establish that uploads still work.
        if (now - this.last > 9000 || (link.pingAt && now - link.pingAt > 6000)) {
          this.disconnected({ code: "voice_timeout" });
        } else if (!this.useHTTP && !link.pingAt) {
          link.pingAt = now;
          this.send("ping");
        }
      }, 4000);
      if (this.restoring) {
        this.page.setData({ voiceHint: "语音已恢复，麦克风已关闭" });
        this.hintTimer = setTimeout(() => this.dismissHint(), 1900);
      }
      this.restoring = true;
    }
    this.lastRoster = members;
    if (!this.useHTTP) {
      // Ordered WS snapshots can acknowledge an earlier on/off cycle. Only
      // count false -> true transitions, never duplicate member updates.
      const link = this.link;
      const on = members.some(p => p?.seat === this.me && p.mic);
      if (on && !link.serverMic && link.pendingOns > 0) {
        link.pendingOns--;
        if (!link.pendingOns) this.confirmMic(this.capture);
      }
      link.serverMic = on;
    }
    this.applyRoster();
  }

  applyRoster() {
    this.members = this.lastRoster.filter(p => Number.isInteger(p?.seat) && p.seat >= 0 && p.seat < this.size)
      .sort((a, b) => (a.seat === this.me ? -1 : b.seat === this.me ? 1 : a.seat - b.seat));
    for (let i = 0; i < this.size; i++) {
      if (i !== this.me && !this.members.some(p => p.seat === i && p.mic)) this.silence(i);
    }
    this.render();
  }

  send(data, success) {
    const link = this.link;
    if (!this.joined || !link?.socket) return;
    const fail = () => { if (link === this.link) this.disconnected(); };
    try { link.socket.send({ data, fail, success }); } catch { fail(); }
  }

  listen(data) {
    if (!this.joined || this.all || !data || data.byteLength < 2 || data.byteLength > 1025) return;
    const bytes = new Uint8Array(data);
    const seat = bytes[0];
    if (dictating() || this.muted.has(seat) || seat === this.me || !this.members.some(p => p.seat === seat && p.mic)) return;
    try {
      if (this.player.play(seat, bytes.subarray(1))) this.talk(seat);
    } catch {
      this.leave();
      toast("播放语音失败，请重新加入");
    }
  }

  talk(seat) {
    const was = this.speaking.get(seat);
    clearTimeout(was);
    this.speaking.set(seat, setTimeout(() => {
      this.speaking.delete(seat);
      this.render();
    }, 450));
    if (was === undefined) this.render();
  }

  silence(seat) {
    this.player?.silence(seat);
    clearTimeout(this.speaking.get(seat));
    this.speaking.delete(seat);
  }

  toggleSeat(seat) {
    if (!this.joined || seat === this.me || !this.members.some(p => p.seat === seat)) return;
    if (this.all) return toast("请先恢复收听");
    if (this.muted.has(seat)) this.muted.delete(seat);
    else {
      this.muted.add(seat);
      this.silence(seat);
    }
    this.render();
  }

  toggleAll() {
    if (!this.joined) return;
    this.all = !this.all;
    if (this.all) this.members.forEach(p => { if (p.seat !== this.me) this.silence(p.seat); });
    this.render();
  }

  dismissHint() {
    clearTimeout(this.hintTimer);
    if (this.page.data.voiceHint) this.page.setData({ voiceHint: "" });
  }

  async toggleMic() {
    if (!this.joined) return;
    this.dismissGuide();
    this.dismissHint();
    if (this.mic || this.opening) return this.closeMic();
    if (dictating() || this.page.chatDictation) return toast("语音输入结束后再开麦");
    if (!wx.getRecorderManager) return toast("当前设备只能收听");
    const request = this.opening = {};
    const current = () => this.opening === request && this.joined && this.page.live();
    this.render();
    try {
      if (!(await allowMic(current, false, this.page.data.partner)) || !current()) return;
      this.openRecorder(false);
    } catch (error) {
      if (current()) {
        this.closeMic();
        toast(micError(error));
      }
    } finally {
      if (this.opening === request && !this.capture) this.closeMic();
    }
  }

  confirmMic(capture) {
    if (!capture?.announced || this.capture !== capture || !this.opening) return;
    clearTimeout(capture.confirmTimer);
    this.opening = null;
    this.mic = true;
    this.render();
  }

  openRecorder(retrying) {
    let lastSound = -Infinity, previous, quietSince = Date.now();
    const capture = this.capture = {
      start: () => {
        if (this.capture !== capture || !this.joined || !this.opening) return stopCapture(capture);
        if (!this.page.live()) return this.leave();
        this.player.setMicActive(true);
        capture.announced = true;
        quietSince = Date.now();
        capture.confirmTimer = setTimeout(() => {
          if (this.capture !== capture || !this.opening) return;
          toast("开麦未确认，正在重连");
          this.disconnected({ code: "voice_timeout" });
        }, 3500);
        // HTTPS confirms via its ordered POST. SocketTask.send success is
        // local only, so wait for the server roster on WebSocket.
        if (!this.useHTTP) this.link.pendingOns++;
        this.send("on", this.useHTTP ? () => this.confirmMic(capture) : undefined);
      },
      frame: ({ bytes, audible, rms }) => {
        if (this.capture !== capture || !capture.announced) return;
        if (!this.page.live()) return this.leave();
        const now = Date.now();
        if (audible) {
          lastSound = quietSince = now;
          if (this.quiet) {
            this.quiet = false;
            this.render();
          }
          if (this.mic) this.talk(this.me);
        } else if (!this.quiet && now - quietSince > 6000) {
          this.quiet = true;
          this.render();
        }
        // Keep one leading 64 ms frame for soft consonants and a short
        // release for word endings. Never replay a frame across a restart.
        if (now - lastSound < 280) {
          if (previous && now - previous.at < 120) this.send(previous.data);
          previous = null;
          if (this.capture === capture) this.send(bytes.buffer);
        } else previous = rms > 0 ? { at: now, data: bytes.buffer } : null;
      },
      end: (error) => {
        if (this.capture !== capture) return;
        if (!retrying && error?.message === "recorder stalled" && this.mic && this.page.live()) {
          // A silent PCM frame is healthy. Only a missing native callback
          // can retry, once, during the same authorized foreground session.
          this.mic = this.quiet = false;
          this.opening = {};
          this.silence(this.me);
          this.send("off");
          if (this.capture !== capture) return;
          this.render();
          return this.openRecorder(true);
        }
        this.closeMic();
        toast(error ? micError(error) : "麦克风已关闭，轻点重新开麦");
      },
    };
    try {
      this.page.audio?.setMicActive(true);
      startCapture(capture);
    } catch (error) {
      capture.end(error);
    }
  }

  closeMic() {
    const capture = this.capture;
    this.mic = this.quiet = false;
    this.opening = null;
    this.capture = null;
    if (capture) {
      clearTimeout(capture.confirmTimer);
      stopCapture(capture);
      this.player?.setMicActive(false);
      this.page.audio?.setMicActive(false, this.page.live());
    }
    this.silence(this.me);
    if (capture?.announced) this.send("off");
    this.render();
  }

  reset() {
    this.dismissGuide();
    const link = this.link;
    this.link = null;
    if (this.joined) this.count = Math.max(0, this.members.length - 1);
    this.joined = false;
    this.lastRoster = null;
    this.members = [];
    this.dismissHint();
    clearInterval(this.pulse);
    clearTimeout(this.timeout);
    clearTimeout(this.retry);
    this.retry = null;
    if (link) {
      wx.offAudioInterruptionBegin?.(this.interrupt);
      wx.offAudioInterruptionEnd?.(this.resumeAudio);
    }
    this.player?.close();
    this.player = null;
    closeSocket(link?.socket);
    this.speaking.forEach(timer => clearTimeout(timer));
    this.speaking.clear();
    this.closeMic();
    if (this.page.data.voicePanel) this.page.setData({ voicePanel: false });
  }

  disconnected(error) {
    const code = error?.code;
    if ([4001, 4002].includes(code) || terminalErrors.includes(code) || this.attempt >= 4) {
      this.leave();
      if (code === 4001) return toast("语音已在另一台设备加入");
      if (code === "rate_limited") return toast("语音连接频繁，请稍后重试");
      toast("语音已断开");
      return;
    }
    // A successful table refresh only proves HTTPS works. The socket ticket
    // may already have been consumed, so the fallback gets a fresh one.
    if (this.link?.tryingSocket && (!this.joined || !this.page.data.online || code === "voice_timeout") && wx.request) {
      this.useHTTP = true;
      this.reset();
      return this.connect();
    }
    this.reset();
    this.retry = setTimeout(() => this.connect(), 1000 * 2 ** this.attempt++);
  }

  pause() {
    this.dismissGuide();
    this.guide = null;
    if (!this.wanted) return;
    this.paused = true;
    this.reset();
  }

  leave() {
    if (this.wanted) wx.offNetworkStatusChange?.(this.network);
    this.paused = this.wanted = this.all = this.restoring = false;
    this.muted.clear();
    this.reset();
  }
}

module.exports = { TableVoice, allowMic };
