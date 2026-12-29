const { chatData, chatMethods } = require("../../table/chat");
const { watchTableArt } = require("../../table/art");
const { TableVoice } = require("../../table/voice");
const { mediaMethods } = require("../../shared/table-tools");

const data = {
  ...chatData,
  art: {}, failedAvatars: {}, banners: [], voiceAvailable: false, voicePanel: false,
  voice: { count: 0, list: [], speaking: {} }, voiceGuide: false, voiceHint: "",
};

const methods = {
  ...chatMethods,
  ...mediaMethods,
  noop() {},
  openChatReactions(e) {
    if (!this.room || this.data.roomBusy) return;
    if (!this.data.chatReady) return this.toast("当前无法互动");
    if (!this.selectComponent?.("#propStage")?.sync) return this.toast("互动道具正在加载，请稍后再试");
    return chatMethods.openChatReactions.call(this, e);
  },
  socialLoad() {
    this.chat = new TableVoice(this);
  },
  socialObserve(room, response, patch, resuming) {
    if (!this.stopRoomArt) {
      this.stopRoomArt = watchTableArt(this, {}, ["tools", "icons", "chat", "chatShock", "chatFaces", "chatBluff"]);
    }
    // 在另一台设备退赛后仍能查看排名，但必须断开当前设备的收音和麦克风。
    this.chat.observe(room.chatEnabled ? room : { ...room, voiceDisabled: true }, response.voiceCount || 0);
    this.observeTableChat(room, response.messages, patch, resuming);
    patch.voiceAvailable = !!(room.chatEnabled && room.hand && !room.voiceDisabled && wx.connectSocket && wx.createWebAudioContext);
  },
  socialPause() {
    this.stopRoomArt?.();
    this.stopRoomArt = null;
    this.hideProps();
    this.pauseTableChat();
    this.chat.pause();
  },
  socialEnd() {
    this.stopRoomArt?.();
    this.stopRoomArt = null;
    this.hideProps();
    this.chat.leave();
    return { ...this.resetTableChat(), voiceAvailable: false, voicePanel: false, failedAvatars: {} };
  },
};

module.exports = { data, methods };
