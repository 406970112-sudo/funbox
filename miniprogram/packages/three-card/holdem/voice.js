const { TableVoice } = require("../table/voice");

// The relay can revoke the old roster before the table update arrives.
// Keep only the listener's seat identity, never the old transport or mic.
class HoldemVoice extends TableVoice {
  disconnected(error) {
    if (error?.code === "voice_session_replaced") return super.disconnected({ code: 4001 });
    if (error?.code === "voice_session_revoked") error = { code: 4002 };
    if (this.wanted && this.seat && error?.code === 4002) {
      this.restore = this.seat;
      super.leave();
      return;
    }
    super.disconnected(error);
  }

  leave() {
    this.restore = null;
    super.leave();
  }

  observe(room, count) {
    const { roomId, memberId, voiceEpoch } = room;
    const eligible = room.hand && !room.viewer && !room.final && room.chatEnabled && !room.voiceDisabled &&
      memberId && room.members[room.me]?.id === memberId && !room.leaving?.includes(memberId);
    const prior = this.wanted ? this.seat : this.restore;
    const sameSeat = eligible && prior && prior.roomId === roomId && prior.memberId === memberId;
    if (!sameSeat) this.restore = null;
    this.seat = eligible ? { roomId, memberId, voiceEpoch } : null;
    super.observe(eligible ? room : { ...room, hand: null, members: room.members || [] }, count);
    if (sameSeat && voiceEpoch > prior.voiceEpoch && !this.wanted && this.page.live()) {
      this.restore = null;
      wx.showToast({ title: "同桌成员有变，正在恢复只听", icon: "none" });
      this.tapRoom();
    }
  }
}

module.exports = { HoldemVoice };
