const { chatMethods, chatData, closed } = require("../table/chat");
const { TableVoice } = require("../table/voice");
const { mediaMethods } = require("../shared/table-tools");
const { watchTableArt } = require("../table/art");
const { resolveAvatarUrl } = require("../../../utils/profile-avatar");

const names = {
  gomoku: "棋友", xiangqi: "棋友", zombie: "队友",
};
function project(state) {
  const { game, code, epoch, me, playing, turn, step } = state;
  const squad = game === "zombie";
  const members = state.members.map((p, seat) => {
    const identity = { name: p.name, id: seat + 1, seat, i: seat };
    if (squad) return { ...identity, sprite: p.src, spriteStyle: p.css };
    const image = resolveAvatarUrl(p.avatarUrl);
    return { ...identity, photo: !!image, image, presetKey: seat ? "avatars/girl-braids.jpg" : "icons/room-avatar.jpg" };
  });
  const myTurn = playing && !squad && turn === me;
  const statusText = !playing ? members.length < 2 ? "等待好友加入" :
    squad ? state.ready ? "小队已就绪" : "等待队友准备" : me ? "等房主开局" : "可以开局了" :
    squad ? "双人小队 · 搜索电台" : myTurn ? game === "gomoku" ? "轮到你落子" : "轮到你走棋" :
    (members[turn]?.name || "棋友") + " 思考中";
  return {
    code, roomId: game + "/" + code, voiceEpoch: epoch, me, members, talkGame: game,
    chatEnabled: true, hand: playing ? { turn } : null,
    pulse: { lobby: !playing, myTurn, statusText, handNumber: step || 0, unit: "手" },
  };
}

// Loaded asynchronously from the poker subpackage. Room credentials stay on
// the owning page. The component only receives its existing send capability.
Component({
  properties: {
    left: { type: null, value: null },
    progress: Number,
    blocked: Boolean,
  },
  data: {
    ...chatData, art: {}, failedAvatars: {}, members: [], talkGame: "", online: true,
    voice: { count: 0, list: [], speaking: {} }, voicePanel: false, voiceHint: "",
    mode: "lobby", quickStyle: "", stageStyle: "",
  },
  lifetimes: {
    attached() {
      this.seq = 0;
      this.chat = new TableVoice(this);
      this.stopArt = watchTableArt(this, {}, ["tools", "icons", "chat", "chatShock", "chatFaces"]);
      this.setData({ voiceAvailable: !!(wx.connectSocket && wx.createWebAudioContext) });
    },
    ready() { this.triggerEvent("talkready"); },
    detached() {
      this.suspendTalk();
      this.stopArt?.();
      this.owner = this.api = this.room = null;
    },
  },
  pageLifetimes: {
    resize() { this.pageResized(); },
  },
  observers: {
    blocked(value) {
      if (!value || !this.active) return;
      this.cancelChatDictation();
      this.setData({ ...closed, voicePanel: false });
    },
    "voice.speaking"(speaking) {
      if (this.owner && !this.owner._tplDisposed && this.data.talkGame !== "zombie") {
        this.owner.setData({ talkSpeaking: speaking || {} });
      }
    },
    chatDraft(text) {
      if (this.owner && this.messageKey) this.owner.talkDraft = { key: this.messageKey, text };
    },
    chatQuickOpen(open) {
      if (!open) return;
      wx.nextTick(() => this.placeDock());
    },
  },
  methods: {
    ...chatMethods,
    ...mediaMethods,
    noop() {},
    live(seq = this.seq) {
      return this.active && this.seq === seq && !!this.owner && !this.owner._tplDisposed &&
        (this.data.talkGame === "zombie" ? this.owner.visible && this.owner.room?.paired :
          this.owner.live() && this.api.current() && this.owner.game?.code === this.room.code);
    },
    pageResized() {
      if (!this.active) return;
      if (this.data.chatQuickOpen) this.placeDock();
      if (this.data.squad && this.data.mode === "table") {
        const { w, h, bottom } = this.owner.data.box;
        this.setData({ stageStyle: "width:" + w + "px;height:" + h + "px;margin-top:" + (-bottom / 2) + "px" });
      }
    },
    connectRoom(owner, api, state) {
      if (!this.chat || !state.members[state.me]) return;
      const { game, playing, voiceCount, me } = state;
      const squad = game === "zombie";
      const room = project(state);
      const prior = this.room;
      const fresh = !prior || prior.roomId !== room.roomId || prior.voiceEpoch !== room.voiceEpoch || prior.me !== me;
      if (fresh && prior) this.suspendTalk();
      const resume = !this.active;
      this.active = true;
      this.owner = owner;
      this.room = room;
      this.api = api;
      this.offset = owner.clockOffset || 0;
      this.audio = {
        setMicActive: on => {
          owner.talkMic = on;
          if (on) owner.audio?.stop();
          if (squad && !owner._tplDisposed && owner.pref) owner.configureAudio();
        },
      };
      const patch = {
        talkGame: game, partner: names[game], squad, mode: playing ? "table" : "lobby",
        members: room.members, self: room.members[me], me, count: room.members.length,
        chatReplyChips: !playing ? ["等我一下", "我准备好了", "可以开啦"] :
          squad ? ["跟紧我", "我来掩护", "集合！"] : ["好棋！", "让我想想", "再来一局"],
      };
      const draft = owner.talkDraft;
      this.observeTableChat(room, null, patch, resume);
      if (fresh && draft?.key === this.messageKey && draft.text) {
        patch.chatDraft = draft.text;
        patch.chatCanSend = !!draft.text.trim();
        patch.chatLength = Array.from(draft.text).length;
      }
      if (room.pulse.myTurn && owner.data.offer && !owner.data.offer.mine) Object.assign(patch, closed);
      this.setData(patch);
      if (squad && playing) this.pageResized();
      this.chat.observe(room, voiceCount ?? this.chat.count);
      if (resume || fresh) this.sync(0, true);
      else if (state.heartbeat) this.sync();
    },
    suspendTalk() {
      if (!this.active) return;
      this.active = false;
      this.seq++;
      clearTimeout(this.poll);
      this.reading = null;
      this.catchUp = false;
      this.pauseTableChat();
      this.chat.leave();
    },
    async sync(sequence = 0, history = false) {
      if (!this.live() || sequence && sequence <= this.data.chatLast) return;
      if (this.reading) { this.catchUp = true; return; }
      const seq = this.seq;
      const { code, voiceEpoch } = this.room;
      const request = this.reading = { action: "chatSync", code, voiceEpoch, chatAfter: this.data.chatLast };
      clearTimeout(this.poll);
      let retry = false;
      try {
        const result = await this.api.send(request);
        if (!this.live(seq)) return;
        const patch = {};
        this.observeTableChat(this.room, result.messages, patch, history);
        this.setData(patch);
        if (result.voiceCount != null) this.chat.observe(this.room, result.voiceCount);
      } catch (e) {
        if (!this.live(seq)) return;
        if (["score_not_found", "score_action_forbidden", "mini_feature_restricted", "mini_feature_maintenance"].includes(e.code)) {
          this.suspendTalk();
          this.owner.sync?.();
          return;
        }
        retry = true;
      } finally {
        if (this.reading === request) {
          this.reading = null;
          const again = this.catchUp;
          this.catchUp = false;
          if (this.live(seq) && (again || retry || this.data.squad)) {
            this.poll = setTimeout(() => this.sync(), again ? 60 : retry ? 3000 : 12000);
          }
        }
      }
    },
    placeDock() {
      if (!this.active || !this.data.chatQuickOpen) return;
      const q = this.createSelectorQuery();
      q.select(this.data.mode === "lobby" ? ".lobby-chat-speed" : ".chat-quick-trigger").boundingClientRect();
      q.select(".chat-quick-dock").boundingClientRect();
      q.exec(([button, dock]) => {
        if (!button || !dock || !this.active || !this.data.chatQuickOpen) return;
        const { windowWidth: w, windowHeight: h } = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync();
        const x = button.left + button.width / 2;
        const left = Math.max(10, Math.min(w - dock.width - 10, x - dock.width / 2));
        const down = button.top < dock.height + 12;
        const top = down ? Math.min(h - dock.height - 10, button.bottom + 9) : button.top - dock.height - 5;
        this.setData({ dockBelow: down, quickStyle: "left:" + left + "px;top:" + top + "px;--tip:" + (x - left) + "px" });
      });
    },
  },
});
