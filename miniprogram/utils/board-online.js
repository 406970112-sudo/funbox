const { connectScoreRealtime } = require("./score-realtime");
const { saveRecentBattleRoom, clearRecentScoreRoom, saveHostRoomPassword, getHostRoomPassword } = require("./score-session");
const { errorText, requestId } = require("./battle-api");
const { drawScoreQRCode, writeQrImageFile, removeQrImageFile } = require("./score-qr");
const { cachedAsset, assetUrl } = require("./online-assets");
const messages = {
  score_invalid_state: "棋局已变化，请重新确认",
  score_invalid_input: "请检查房间信息或落子位置",
  score_version_conflict: "棋局已更新，请重新确认",
};

function savedRoom(api) {
  const last = wx.getStorageSync(api.storage);
  if (last?.idleUntil && last.idleUntil <= Date.now()) return "";
  return last && /^\d{6}$/.test(last.code) ? last.code : "";
}

function forget(api, code) {
  clearRecentScoreRoom(code);
  if (wx.getStorageSync(api.storage)?.code === code) wx.removeStorageSync(api.storage);
}

function canInvite(g) {
  return g?.phase === "waiting" && g.me === 0 && g.members.length === 1 && !!g.invite;
}

function boardOnline(gameId, gameTitle, links) {
  return {
    talkReady(heartbeat) {
      const g = this.game;
      if (!g?.code || g.voiceEpoch == null || !this.live() || this.data.disconnected || g.phase === "result") return;
      this.selectComponent?.("#roomTalk")?.connectRoom?.(this, this.api, {
        game: gameId, code: g.code, epoch: g.voiceEpoch, me: g.me, members: g.members, heartbeat: heartbeat === true,
        playing: g.phase === "playing", voiceCount: g.voiceCount || 0,
        turn: this.data.active === 0 ? g.me : 1 - g.me, step: g.moves.length + 1,
      });
    },
    stopNetwork() {
      this.selectComponent?.("#roomTalk")?.suspendTalk?.();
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
        onInvalidate: (version, sequence, chatSequence) => {
          if (current() && chatSequence) this.selectComponent?.("#roomTalk")?.sync?.(chatSequence);
          if (current() && sequence) this.selectComponent?.("#propStage")?.pull?.(sequence);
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
        const next = Math.min(limit, g.offer?.until || Infinity, g.idleUntil || Infinity);
        ms = Math.max(300, Math.min(ms, next - this.now() + 100));
      }
      this.poll = setTimeout(() => this.sync(), ms);
    },

    sync() {
      if (!this.live() || !this.game?.code || this.data.ended) return;
      if (this.data.busy || this.syncing) { this.needSync = true; return; }
      return this.command("sync");
    },

    respond(e) {
      const g = this.game;
      const { version, yes } = e.currentTarget.dataset;
      if (!g?.offer || g.offer.by === g.me || Number(version) !== g.version ||
          this.now() >= g.offer.until || (g.phase === "playing" && g.seconds && this.now() >= g.startedAt + g.seconds * 1000)) return;
      return this.command("respond", { yes: yes === "yes" });
    },

    async command(action, extra = {}) {
      const { api, epoch, game } = this;
      if (!this.live(epoch) || !api.current() || this.data.busy) return;
      if ((action === "rematch" || (action === "respond" && extra.yes && game?.offer?.action === "rematch")) &&
          !this.canStartGame()) return;
      const reading = action === "sync";
      if (!reading && (this.data.disconnected || this.data.ended || this.data.pendingPoint >= 0)) return;
      if (game?.offer && ["undo", "draw", "rematch"].includes(action)) return;
      const code = extra.code || game?.code || "";
      const payload = { action, code, version: game?.version || 0, ...extra };
      if (reading && game?.voiceEpoch != null) payload.voiceEpoch = game.voiceEpoch;
      if (!reading) {
        const patch = { busy: true, error: "" };
        if (action === "move") {
          // An older poll cannot confirm a move submitted after that poll started.
          this.syncing = null;
          patch.pendingPoint = gameId === "xiangqi" ? extra.point % 100 : extra.point;
          patch.pendingFrom = gameId === "xiangqi" ? Math.floor(extra.point / 100) : -1;
          if (patch.pendingFrom >= 0) {
            const piece = this.data.cells.find(c => c.id === patch.pendingFrom);
            patch.pendingGlyph = piece?.glyph || "";
            patch.pendingSide = piece?.side || "";
          }
        }
        this.setData(patch);
        if (action === "create") {
          const key = JSON.stringify(payload);
          if (this.creation?.key !== key) this.creation = { key, id: requestId() };
          payload.requestId = this.creation.id;
        }
      } else this.syncing = payload;
      if (reading && this.data.disconnected) this.setData({ retrying: true });
      if (reading && !game) this.setData({ busy: true });
      const active = () => this.live(epoch) && api.current() &&
        (!game || this.game?.code === code) && (!reading || this.syncing === payload);
      try {
        const room = await api.send(payload);
        if (!active() || (this.game && room.version < this.game.version)) return;
        if (room.left) return this.roomClosed(code, action !== "leave");
        // An unchanged sync omits the board, but may include an updated voice count.
        const unchanged = reading && this.game && room.code === this.game.code && room.version === this.game.version;
        if (!room.phase && (!unchanged || !Number.isFinite(room.now))) throw Error("Missing room state");
        this.clockOffset = room.now - Date.now();
        if (reading && game?.phase === "playing") this.selectComponent?.("#propStage")?.pull?.();
        if (this.data.disconnected || this.data.pendingPoint >= 0) {
          this.setData({ disconnected: false, pendingPoint: -1, pendingFrom: -1 });
        }
        // A polling response can arrive between the two taps or while a sheet is open.
        if (unchanged) {
          game.voiceCount = room.voiceCount || 0;
          // 回前台或断线恢复时，版本未变也需要重新启用道具。
          if (game.phase === "playing") this.updateProps?.(game, this.data.active === 0, true);
          this.talkReady(true);
          return;
        }
        this.creation = null;
        if (action === "create") saveHostRoomPassword(api.storage + "." + room.code, payload.password);
        if (room.phase === "result") forget(api, room.code);
        else {
          wx.setStorageSync(api.storage, { code: room.code, tracked: true,
            idleUntil: room.idleUntil ? room.idleUntil - this.clockOffset : 0 });
          saveRecentBattleRoom(room, gameId);
        }
        if (!canInvite(room) || game?.invite !== room.invite) this.releaseQr();
        if (room.phase === "waiting") {
          this.setData({
            code: room.code, roomTitle: room.title, owner: room.me === 0,
            roomPassword: room.me === 0 ? getHostRoomPassword(api.storage + "." + room.code) : "",
            roomFirst: room.first === "random" ? "随机先手" : room.first === "host" ? "房主先手" : "好友先手",
            roomLimit: room.seconds ? "每手 " + room.seconds + " 秒" : "不限时",
          });
        }
        this.setData({ error: "", errorField: "", ended: false, joinCode: "", joinPassword: "" });
        this.showGame(room);
        this.watchRoom();
      } catch (error) {
        if (!active()) return;
        if (error.code === "mini_feature_restricted" || error.code === "mini_feature_maintenance" || error.statusCode === 401) {
          return this.retryTemplate(error);
        }
        if (reading && (error.statusCode === 404 || error.statusCode === 403)) {
          return this.roomClosed(code, true);
        }
        // Leave the real board and selection untouched until we know whether the server committed.
        const rejected = error.statusCode >= 400 && error.statusCode < 500 && error.statusCode !== 408;
        const uncertainMove = action === "move" && !rejected && !error.code?.startsWith("score_");
        if (action === "move" && !uncertainMove) this.setData({ pendingPoint: -1, pendingFrom: -1 });
        if (game && (reading || uncertainMove)) {
          this.selectComponent?.("#roomTalk")?.suspendTalk?.();
          this.setData({ disconnected: true, sheet: "", confirmation: null });
          if (this.data.liveReview) this.closeLiveReview();
          // The clock stops updating props while offline. Release the retry area now.
          if (game.phase === "playing") {
            this.updateProps?.(this.game, this.data.active === 0, true);
          }
        } else {
          const message = messages[error.code] || errorText(error);
          if (game) this.toast(message);
          else {
            const fields = { score_room_password_invalid: "joinPassword", score_nickname_conflict: "draft.name", score_not_found: "joinCode" };
            const errorField = this.data.sheet === "join" ? fields[error.code] || "" : "";
            const expired = this.data.sheet === "invite" && error.code === "score_not_found";
            this.setData({ errorField, error: expired ? "邀请已失效，请向房主重新获取" : message });
          }
        }
        if (!reading && game) this.needSync = true;
      } finally {
        if (this.live(epoch)) {
          if (reading && this.syncing === payload) {
            this.syncing = null;
            if (this.data.retrying) this.setData({ retrying: false });
          }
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
        this.setData({ ended: true, sheet: "", confirmation: null, offer: null, disconnected: false, retrying: false, resultNotice: "好友已离开，仍可复盘" });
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

    copyCode() {
      if (!this.game?.code) return;
      const password = this.game.me === 0 && this.data.roomPassword;
      wx.setClipboardData({
        data: password ? "房间码 " + this.game.code + " 密码 " + password : this.game.code,
        success: () => { if (this.live()) this.toast(password ? "已复制房间码和密码" : "已复制房间码"); },
        fail: () => { if (this.live()) this.toast("复制失败，请手动复制"); },
      });
    },

    previewQr() {
      if (!this.live() || !canInvite(this.game)) return;
      if (this.data.localQr) this.drawLocalQr();
      else return this.fetchQr();
    },

    qrError(e) {
      if (e.currentTarget.dataset.src !== this.data.qrPath || !canInvite(this.game)) return;
      this.releaseQr();
      this.setData({ localQr: true }, () => this.drawLocalQr());
    },

    showQr() {
      if (!canInvite(this.game) || this.data.disconnected) return;
      this.setData({ sheet: "qr" }, () => this.drawLocalQr());
      return this.fetchQr();
    },

    drawLocalQr() {
      if (!canInvite(this.game) || !this.data.localQr || !wx.createCanvasContext) return;
      const path = links.invitePath(this.game.invite, this._tplPlacement);
      // Both invite paths take 45 modules including the quiet zone.
      // Keep module boundaries at integer pixels on both canvases.
      if (this.data.sheet === "qr") drawScoreQRCode(this, "chess-invite", path, 225);
      else if (!this.data.sheet) drawScoreQRCode(this, "chess-preview", path, 90);
    },

    async fetchQr() {
      if (!canInvite(this.game) || this.qrTask || this.data.qrPath || this.data.localQr) return;
      const game = this.game;
      const task = this.qrTask = {};
      const current = () => this.live() && this.qrTask === task && canInvite(this.game) && this.game.invite === game.invite && this.game.code === game.code;
      try {
        const res = await this.api.send({ action: "qr", code: game.code });
        if (!current()) return;
        if (!res.imageBase64) throw Error("Missing invitation image");
        const file = await writeQrImageFile(res.imageBase64, gameId + "-" + game.code, res.mediaType);
        if (current()) this.setData({ qrPath: file });
        else removeQrImageFile(file);
      } catch (err) {
        if (!current()) return;
        if (err.code === "mini_feature_restricted" || err.code === "mini_feature_maintenance") return this.retryTemplate(err);
        this.setData({ localQr: true }, () => { if (current()) this.drawLocalQr(); });
      }
    },

    onShareAppMessage() {
      const invite = canInvite(this.game) ? this.game.invite : "";
      const cover = gameId === "junqi" ? "share/share-tools.jpg" : gameId + "/invite.jpg";
      return {
        imageUrl: cachedAsset(cover) || assetUrl(cover),
        title: "来【你的功能盒】下" + gameTitle + "，" + (invite ? "点击免密加入「" + this.game.title + "」" : "约好友对战，也能和小橘练一局"),
        path: invite ? links.invitePath(invite, this._tplPlacement) : links.page + "?from=" + this._tplPlacement,
      };
    },
  };
}
module.exports = { boardOnline, savedRoom };
