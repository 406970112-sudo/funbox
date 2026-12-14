const base = require("../../../utils/score-entry-base");

Page({
  ...base,
  data: { ...base.data, managed: false, gameType: "generic", roomName: "周末好友局" },
  onLoad(options = {}) {
    base.onLoad.call(this, options);
    this.setData({managed:options.managed === "1"});
  },
  setScoringMode(event) {
    if (!this.data.creating) this.setData({managed:event.currentTarget.dataset.mode === "managed"});
  },
  buildCreateInput() {
    return {
      name: this.data.roomName.trim(),
      displayName: this.data.hostNickname.trim(),
      password: this.data.roomPassword,
      scene: "generic",
      gameType: "generic",
      maxPlayers: 0,
      ...(this.data.managed ? {scoringMode:"managed"} : {}),
    };
  },
});
