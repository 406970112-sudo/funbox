const { cachedAsset } = require("../../../utils/online-assets");

module.exports = {
  poster() {
    const { final, self, accountInitial, avatarUrl, avatarFallbackUrl } = this.data;
    const patch = { posterOpen: true };
    // 本地副本必须匹配入座时的账号图片。旧房间没有头像地址，仍可使用本机资料。
    const winner = final.rows[0];
    const frame = this.data.art.champion;
    if (frame) patch["final.posterRoom.battle.frame"] = frame;
    const portrait = winner && cachedAsset(winner.presetKey);
    if (portrait) patch[winner.photo ? "final.posterRoom.battle.fallback" : "final.posterRoom.battle.avatar"] = portrait;
    if (avatarUrl && winner?.id === self.id && (!winner.avatarUrl || avatarFallbackUrl === winner.image)) {
      patch["final.posterRoom.battle.avatar"] = avatarUrl;
      patch["final.posterRoom.battle.fallback"] = avatarFallbackUrl || winner.image;
      patch["final.posterRoom.battle.initial"] = accountInitial;
    }
    this.setData(patch);
  },
  closePoster() {
    this.setData({ posterOpen: false });
  },
};
