const { connectScoreRealtime } = require("./score-realtime");
const { saveRecentBattleRoom, clearRecentScoreRoom, saveHostRoomPassword, getHostRoomPassword } = require("./score-session");
const { errorText, requestId } = require("./battle-api");
const { drawScoreQRCode, writeQrImageFile, removeQrImageFile } = require("./score-qr");
const messages = {
  score_invalid_state: "棋局已变化，请重新确认",
  score_invalid_input: "请检查房间信息或落子位置",
  score_version_conflict: "棋局已更新，请重新确认",
};

function savedRoom(api) {
  const last = wx.getStorageSync(api.storage);
  return last && /^\d{6}$/.test(last.code) ? last.code : "";
}

function forget(api, code) {
  clearRecentScoreRoom(code);
  if (savedRoom(api) === code) wx.removeStorageSync(api.storage);
}

function boardOnline(gameId, gameTitle, links) {
  return {
    stopNetwork() {
      clearTimeout(this.poll);
      this.stopWatch?.();
      this.stopWatch = null;
      this.connected = false;
      this.syncing = null;
      this.needSync = false;
      this.releaseQr();
    },

    watchRoom() {
      if (!this.game?.code || this.data.ended || this.stopWatch || !wx.connectSocket) return;
      const { api, epoch } = this;
      const code = this.game.code;
      const current = () => this.live(epoch) && this.game?.code === code;
      this.stopWatch = connectScoreRealtime({
        roomId: code, eventType: gameId + ".updated",
        issueTicket: async () => (await api.send({ action: "ticket", code })).ticket,
        onInvalidate: version => {
          if (current() && version > this.game.version) this.sync();
        },
        onStatus: status => {
          if (!current()) return;
          this.connected = status === "online";
          if (this.connected) this.sync();
          else this.queueSync();
        },
      });
    },

    queueSync(delay) {
      clearTimeout(this.poll);
      const g = this.game;
      if (!this.live() || !g?.code || g.left || this.data.ended) return;
      let ms = delay || (this.connected ? 12000 : 2000);
      if (!delay) {
        const limit = g.phase === "playing" && g.seconds ? g.startedAt + g.seconds * 1000 : Infinity;
        const next = Math.min(limit, g.offer?.until || Infinity, g.idleUntil);
        ms = Math.max(300, Math.min(ms, next - this.now() + 100));
      }
      this.poll = setTimeout(() => this.sync(), ms);
    },

    sync() {
      if (!this.live() || !this.game?.code || this.data.ended) return;
      if (this.data.busy || this.syncing) { this.needSync = true; return; }
      return this.command("sync");
    },

    async command(action, extra = {}) {
      const { api, epoch, game } = this;
      if (!this.live(epoch) || !api.current() || this.data.busy) return;
      const reading = action === "sync";
      const code = extra.code || game?.code || "";
      const payload = { action, code, version: game?.version || 0, ...extra };
      if (!reading) {
        this.setData({ busy: true, error: "" });
        if (action === "create") {
          const key = JSON.stringify(payload);
          if (this.creation?.key !== key) this.creation = { key, id: requestId() };
          payload.requestId = this.creation.id;
        }
      } else this.syncing = payload;
      if (reading && !game) this.setData({ busy: true });
      const active = () => this.live(epoch) && api.current() &&
        (!game || this.game?.code === code) && (!reading || this.syncing === payload);
      try {
        const room = await api.send(payload);
        if (!active() || (this.game && room.version < this.game.version)) return;
        if (room.left) return this.roomClosed(code, action !== "leave");
        this.clockOffset = room.now - Date.now();
        if (this.data.disconnected) this.setData({ disconnected: false });
        // A polling response can arrive between the two taps or while a sheet is open.
        if (!room.phase || (reading && this.game && room.version === this.game.version)) return;
        this.creation = null;
        if (action === "create") saveHostRoomPassword(api.storage + "." + room.code, payload.password);
        if (room.phase === "result") forget(api, room.code);
        else {
          wx.setStorageSync(api.storage, { code: room.code, tracked: true });
          saveRecentBattleRoom(room, gameId);
        }
        if (!room.invite || game?.invite !== room.invite) this.releaseQr();
        if (game?.offer && game.offer.by === game.me && !room.offer &&
            game.phase === room.phase && game.round === room.round && game.moves.length === room.moves.length) {
          this.toast(room.now >= game.offer.until ? "申请已过期" : "好友拒绝了申请");
        }
        if (room.phase === "waiting") {
          this.setData({
            code: room.code, roomTitle: room.title, owner: room.me === 0,
            roomPassword: room.me === 0 ? getHostRoomPassword(api.storage + "." + room.code) : "",
            roomFirst: room.first === "random" ? "随机先手" : room.first === "host" ? "房主先手" : "好友先手",
            roomLimit: room.seconds ? "每手 " + room.seconds + " 秒" : "不限时",
          });
        }
        const keepSheet = room.phase === "playing" && ["settings", "rules"].includes(this.data.sheet);
        this.setData({ sheet: keepSheet ? this.data.sheet : "", error: "", ended: false, joinCode: "", joinPassword: "" });
        this.showGame(room);
        this.watchRoom();
      } catch (error) {
        if (!active()) return;
        if (error.code === "mini_feature_restricted" || error.code === "mini_feature_maintenance" || error.statusCode === 401) {
          this.stopNetwork();
          return this.retryTemplate();
        }
        if (reading && (error.statusCode === 404 || error.statusCode === 403)) {
          return this.roomClosed(code, true);
        }
        if (reading && game) {
          this.setData({ disconnected: true });
        } else {
          const message = messages[error.code] || errorText(error);
          if (game) this.toast(message);
          else this.setData({ error: message });
        }
        if (!reading && game) this.needSync = true;
      } finally {
        if (this.live(epoch)) {
          if (reading && this.syncing === payload) this.syncing = null;
          if (!reading || !game) this.setData({ busy: false });
          if (this.needSync && !this.syncing && !this.data.busy) {
            this.needSync = false;
            this.queueSync(60);
          } else if (!this.syncing) this.queueSync(this.data.disconnected ? 3000 : 0);
        }
      }
    },

    roomClosed(code, notify) {
      forget(this.api, code);
      this.stopNetwork();
      if (notify && this.game?.phase === "result") {
        this.game.offer = null;
        this.setData({ ended: true, offer: null, disconnected: false });
        this.toast("好友已离开，仍可复盘");
        return;
      }
      this.toEntry();
      if (notify) this.toast("房间已关闭或已过期");
    },

    resume() {
      if (this.data.resumeCode && !this.data.busy) return this.command("sync", { code: this.data.resumeCode });
    },

    releaseQr() {
      this.qrTask = null;
      removeQrImageFile(this.data.qrPath);
      if (!this._tplDisposed && (this.data.qrPath || this.data.localQr)) this.setData({ qrPath: "", localQr: false });
    },

    showQr() {
      if (!this.game?.invite) return;
      this.setData({ sheet: "qr" }, () => this.drawLocalQr());
      return this.fetchQr();
    },

    drawLocalQr() {
      if (!this.game?.invite || !this.data.localQr || !wx.createCanvasContext) return;
      const path = links.invitePath(this.game.invite, this._tplPlacement);
      // The Xiangqi invite path takes 45 modules including the quiet zone.
      // Keep module boundaries at integer pixels on both canvases.
      if (this.data.sheet === "qr") drawScoreQRCode(this, "chess-invite", path, gameId === "xiangqi" ? 225 : 220);
      else if (this.previewQr) drawScoreQRCode(this, "chess-preview", path, 90);
    },

    async fetchQr() {
      if (!this.game?.invite || this.qrTask || this.data.qrPath || this.data.localQr) return;
      const game = this.game;
      const task = this.qrTask = {};
      const current = () => this.live() && this.qrTask === task && this.game === game;
      try {
        const res = await this.api.send({ action: "qr", code: game.code });
        if (!current()) return;
        if (!res.imageBase64) throw Error("Missing invitation image");
        const file = await writeQrImageFile(res.imageBase64, gameId + "-" + game.code, res.mediaType);
        if (current()) this.setData({ qrPath: file });
        else removeQrImageFile(file);
      } catch (err) {
        if (!current()) return;
        if (err.code === "mini_feature_restricted" || err.code === "mini_feature_maintenance") return this.retryTemplate();
        this.setData({ localQr: true }, () => { if (current()) this.drawLocalQr(); });
      }
    },

    onShareAppMessage() {
      const invite = this.game?.invite;
      return {
        imageUrl: gameId === "xiangqi" ? "/packages/xiangqi/art/pieces.png" : "/packages/gomoku/art/invite.jpg",
        title: "来【你的功能盒】下" + gameTitle + "，" + (invite ? "点击免密加入「" + this.game.title + "」" : "约好友对战，也能和小橘练一局"),
        path: invite ? links.invitePath(invite, this._tplPlacement) : links.page + "?from=" + this._tplPlacement,
      };
    },
  };
}
module.exports = { boardOnline, savedRoom };
