const { request } = require("../../../utils/request");

// 微信菜单的添加动作不一定触发 onShow。复用牌桌时钟，本地检测，只有状态改变才上报。
function current(page, visit) {
  const r = page.room;
  return page.matchGuide === visit && page.live() && visit.token === page.api.token &&
    page.api.current() && r?.match && (r.roomId || r.chatId) === visit.id && !r.match.done;
}
function checkAdded() {
  return new Promise((resolve, reject) => wx.checkIsAddedToMyMiniProgram({
    success: result => typeof result?.added === "boolean" ? resolve(result.added) : reject(),
    fail: reject,
  }));
}
const guideMethods = {
  stopMatchGuide() {
    this.matchGuide = null;
    clearTimeout(this.rewardNoticeTimer);
    if (this.data.matchRewardNotice) this.setData({matchRewardNotice:null});
  },
  async tickMatch() {
    const room = this.room;
    if (!room?.match || !room.hand || room.match.done || !this.api?.token ||
        typeof wx.checkIsAddedToMyMiniProgram !== "function") return;
    const me = room.match.players[room.matchId], id = room.roomId || room.chatId;
    if (!id || !me || me.exit || me.leaving || me.reward || !this.live()) return;
    const token = this.api.token;
    if (this.matchGuide?.id !== id || this.matchGuide.token !== token) {
      this.matchGuide = {id,token,reported:null,next:0,failures:0};
    }
    const visit = this.matchGuide;
    if (visit.done || visit.busy || Date.now() < visit.next) return;
    visit.busy = true;
    visit.next = Date.now() + 2000;
    try {
      const added = await checkAdded();
      if (!current(this,visit) || visit.reported === added) return;
      const response = await request({path:"/miniprogram/points/add-guide", method:"POST", bearerToken:token,
        data:{placement:"points",added,game:this.data.holdem?"holdem":"battle",roomId:id,code:room.code}});
      if (!current(this,visit)) return;
      const result = typeof response === "string" ? JSON.parse(response) : response;
      if (typeof result?.claimed !== "boolean") throw Error("Invalid reward status");
      visit.reported = added;
      visit.failures = 0;
      visit.done = result.claimed;
      // 桌上余额只从房间版本读取，避免奖励和同时发生的下注或消费相互覆盖。
      if (result.claimed && added) return this.sync();
    } catch (err) {
      if (err?.statusCode && err.statusCode < 500 && err.statusCode !== 429) visit.done = true;
      else visit.next = Date.now() + Math.min(30000,2000 * ++visit.failures);
    } finally {
      visit.busy = false;
    }
  },
  showMatchReward(gain, available) {
    clearTimeout(this.rewardNoticeTimer);
    this.setData({matchRewardNotice:{gain,available}});
    this.rewardNoticeTimer = setTimeout(()=>this.setData({matchRewardNotice:null}),3000);
  },
};
module.exports = { guideMethods };
