const { resolveAvatarUrl } = require("../../../utils/profile-avatar");
const { drawScoreQRCode, writeQrImageFile, removeQrImageFile } = require("../../../utils/score-qr");
const haptics = require("../../../utils/haptics");
const dataset = e => e.currentTarget.dataset;
const gateError = e => ["mini_feature_maintenance", "mini_feature_restricted", "unauthorized"].includes(e.code);
const lobbyInvite = (r) =>
  r && r.me === 0 && !r.hand && !r.final && r.members.length < r.limit ? r.invite || "" : "";

function needsOpenEntry(action, fields) {
  return ["create", "join", "start", "rematch"].includes(action) ||
    (fields.yes && ["ready", "readyNext", "respond", "waitReply"].includes(action));
}

const mediaMethods = {
  handleSeatAvatarError(event) {
    const { id, src, temp } = dataset(event);
    const member = this.data.members?.find(p => p.id === Number(id));
    if (!this.active || !src || (member && member.image !== src)) return;
    const prior = this.data.failedAvatars[id];
    const save = path => this.setData({ failedAvatars: { ...this.data.failedAvatars, [id]: { src, path } } });
    if (prior?.src === src) {
      if (temp && prior.path === temp) save("");
      return;
    }
    save("");
    // A transient <image> error should not replace the photo for the whole game.
    if (!src.startsWith(resolveAvatarUrl("/avatars/")) || !wx.downloadFile) return;
    const seq = this.seq;
    wx.downloadFile({
      url: src, timeout: 10000,
      success: ({ statusCode, tempFilePath }) => {
        if (statusCode === 200 && tempFilePath && this.live(seq) && this.data.failedAvatars[id]?.src === src) {
          save(tempFilePath);
        }
      },
      fail() {},
    });
  },
  voiceArtError(e) {
    const { src } = dataset(e);
    const { art } = this.data;
    if (!this.active || !src) return;
    const key = ["tools", "icons"].find(name => art[name] === src);
    if (key) this.setData({ art: { ...art, [key]: "" } });
  },
  voiceMain() {
    if (this.data.voicePanel) return;
    return this.data.voice.joined ? this.voiceMic() : this.voiceRoom();
  },
  voiceManage() {
    if (this.data.voice.joined) this.voiceRoom();
  },
  voiceRoom() { this.chat.tapRoom(); },
  voiceMic() { return this.chat.toggleMic(); },
  voiceVolume(e) { this.chat.setVolume(e.detail.value); },
  voiceAll() { this.chat.toggleAll(); },
  voiceSeat(e) { this.chat.toggleSeat(Number(dataset(e).seat)); },
  voiceExit() { this.chat.leave(); },
  voiceDismiss() { this.setData({ voicePanel: false }); },
  voiceDrag(e) { this.voiceStart = e.touches[0].clientY; },
  voiceDrop(e) {
    if (e.changedTouches[0].clientY - this.voiceStart > 36) this.voiceDismiss();
  },
  tapTable() {
    haptics.tapLight();
    this.audio?.tap();
  },
  toggleAudio(e) {
    if (this.data.mode !== "table") return;
    const { key, value } = dataset(e);
    this.audio.setOption(key, value ?? e.detail.value);
    this.setData({ audioSettings: this.audio.settings });
    haptics.tapLight();
  },
};

function inviteMethods(invitePath) {
  return {
    releaseCode() {
      this.qrRequest = null;
      removeQrImageFile(this.data.qrImage);
    },
    async loadInviteCode() {
      const invite = lobbyInvite(this.room);
      if (!invite || this.data.qrImage) return;
      const seq = this.seq;
      if (this.qrRequest?.seq === seq) return;
      const code = this.room.code;
      const request = { seq };
      this.qrRequest = request;
      const current = () => this.qrRequest === request && this.live(seq) && lobbyInvite(this.room) === invite;
      this.setData({ qrLocal: false, qrFailed: false });
      try {
        const result = await this.api.send({ action: "qr", code });
        if (!current()) return;
        if (!result.imageBase64) return this.useLocalCode();
        const file = await writeQrImageFile(result.imageBase64, "battle-" + code, result.mediaType);
        if (!current()) return removeQrImageFile(file);
        this.setData({ qrImage: file });
      } catch (e) {
        if (!current()) return;
        if (gateError(e)) return this.retryTemplate(e);
        this.useLocalCode();
      } finally {
        if (this.qrRequest === request) this.qrRequest = null;
      }
    },
    useLocalCode(event) {
      if (!lobbyInvite(this.room) || (event && event.currentTarget.dataset.src !== this.data.qrImage)) return;
      this.releaseCode();
      this.setData({ qrImage: "", qrLocal: true }, () => this.drawLocalCode());
    },
    drawLocalCode() {
      const invite = lobbyInvite(this.room);
      const { sheet, qrLocal } = this.data;
      if (!invite || !qrLocal || (sheet && sheet !== "qr")) return;
      try {
        // Keep the fallback canvas available even when the WeChat code service is offline.
        drawScoreQRCode(this, sheet ? "battleCode" : "battlePreview", invitePath(invite, this._tplPlacement), sheet ? 225 : 90);
      } catch {
        this.setData({ qrLocal: false, qrFailed: true });
      }
    },
    qr() {
      if (lobbyInvite(this.room)) this.setData({ sheet: "qr" }, () => this.drawLocalCode());
    },
  };
}

module.exports = { lobbyInvite, mediaMethods, inviteMethods, needsOpenEntry };
