// Keep room credentials in memory until the user confirms the recipient.
// Recipients can only navigate to these native routes, never a URL from a message.
const { getAccessToken } = require("./auth");
const { navigateTo } = require("./page-entry");
const { validateConfirmedEntry } = require("./feature-entries");
const { byPage } = require("./battle-links");
const { buildInviteContent, extractInviteToken } = require("./invite");
const { API_BASE_URL } = require("../config/index");

const gameList = [
  ["gomoku", "五子棋", "points/gomoku.png", "2 人 · 黑棋先行"],
  ["xiangqi", "中国象棋", "points/xiangqi.png", "2 人 · 红方先行"],
  ["threeCard", "炸金花", "points/battle-cards.png", "3～8 人"],
  ["holdem", "德州扑克", "points/holdem.png", "2～6 人"],
  ["sichuan", "四川麻将", "sichuan/entry.png", "4 人 · 血战到底"],
  ["sangong", "比三公", "three-card/pot.png", "3～8 人"],
  ["zombie", "僵尸大作战", "zombie/entry.png", "2 人 · 好友组队"],
].map(([game, title, image, desc]) => ({ game, title, image, desc }));
const sharePath = "/packages/friends/share/index";
const idPattern = /^[a-zA-Z0-9_-]{1,96}$/;
const memePattern = /^(?:online-)?[a-f0-9]{64}$/;
const origin = ["home", "discover", "recent"];
const toast = title => wx.showToast({ title, icon: "none" });
const go = url => navigateTo(wx, { url, fail: () => toast("页面未能打开，请返回重试") });
function placement(id, positions = ["discover"]) {
  const token = getAccessToken();
  return positions.find(value => validateConfirmedEntry(token, { id, placement: value }) === "visible");
}
function recipient(target = {}) {
  const { peerId, groupId } = target;
  if (Boolean(peerId) === Boolean(groupId) || !idPattern.test(peerId || groupId)) return null;
  return groupId ? { groupId: String(groupId) } : { peerId: String(peerId) };
}
function choose(kind, target = {}) {
  const to = recipient(target);
  if (!["meetup", "battle", "game", "meme"].includes(kind) || !to) return toast("请选择好友或群聊");
  if (!require("./friends").available()) return toast("好友功能暂不可用");
  const key = Object.keys(to)[0];
  go(sharePath + "?kind=" + (kind === "battle" ? "game" : kind) + "&" + key + "=" + encodeURIComponent(to[key]));
}
function clientId() {
  return "card-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2);
}
function share(page, card) {
  if (!require("./friends").available()) return toast("好友功能暂不可用");
  if (!card || !cardUrl(card)) return toast("当前邀请不可用，请刷新后再试");
  const token = getAccessToken();
  const stack = getCurrentPages();
  const source = stack.slice(0, -1).reverse().find(p => p._tplKey === "friends.share");
  const target = source?.account === token && source.flow === card.kind ? source.target : null;
  const key = clientId();
  page._friendCard = { token, key, card, target };
  go(sharePath + "?draft=" + key);
}
function takeDraft(key) {
  const pages = getCurrentPages();
  const from = pages[pages.length - 2];
  const draft = from?._friendCard;
  if (!draft || key !== draft.key) return null;
  delete from._friendCard;
  return draft.token === getAccessToken() ? draft : null;
}
function validGameInvite(card) {
  return origin.includes(card.from) && typeof card.invite === "string" &&
    (card.game === "zombie" ? /^[\w-]{32}$/ : /^[\w-]{22}$/).test(card.invite);
}
function invitation(page) {
  const key = page?._tplKey || "";
  if (!page?.data?.tplReady || page.data.busy || page.data.networkSyncing || page.data.offline) return null;
  const game = gameList.find(item => "game." + item.game === key);
  if (!game && !["score.room", "score.pokerRoom"].includes(key)) return null;
  // Use the same live host, phase and seat checks as the WeChat share button.
  const path = page.onShareAppMessage?.({ from: "button" })?.path;
  if (!path) return null;
  if (!game) {
    const room = page.data.room;
    const invite = extractInviteToken(path);
    return room?.id && page.data.isHost && invite ? { kind: "room", roomId: room.id, invite, text: room.name || "记分房" } : null;
  }
  const link = game.game === "zombie" ? { from: page._tplPlacement, invite: path.split("&invite=")[1] } :
    byPage.get(key)?.inviteFrom(path);
  if (!link || !validGameInvite({ ...link, game: game.game })) return null;
  return { kind: "game", game: game.game, ...link, text: game.title + (game.game === "zombie" ? "组队" : "对战") };
}
function memeUrl(id, size = "thumbnail") {
  return memePattern.test(id) ? API_BASE_URL + "/meme-media/" + id + "/" + size : "";
}
function cardUrl(message) {
  const { kind, game, invite, from, meetupId, memeId, caption, captionSize, captionStyle } = message || {};
  if (kind === "game" && validGameInvite(message)) {
    if (game === "zombie") return "/packages/zombie/game/index?from=" + from + "&invite=" + invite;
    return byPage.get("game." + game)?.invitePath(invite, from) || "";
  }
  if (kind === "room" && typeof invite === "string" && invite.length <= 4096 && /^[\w-]+\.[\w-]+\.[\w-]+$/.test(invite)) {
    return buildInviteContent(invite);
  }
  if (["meetup", "recap"].includes(kind) && /^[a-f\d-]{36}$/i.test(meetupId || "")) {
    return "/packages/meetups/detail/index?id=" + meetupId + "&from=discover";
  }
  if (kind === "meme" && memePattern.test(memeId)) {
    if (caption) return "/packages/meme/caption/index?id=" + memeId + "&url=" +
      encodeURIComponent(memeUrl(memeId, "original")) + "&caption=" + encodeURIComponent(Array.from(caption).slice(0, 49).join("")) +
      "&style=" + encodeURIComponent(captionStyle || "banner") + "&size=" + encodeURIComponent(captionSize || 38) + "&from=discover";
    return "/packages/meme/detail/index?id=" + memeId + "&from=discover";
  }
  return "";
}
function openCard(message) {
  const url = cardUrl(message);
  if (!url) return toast("邀请已失效，请联系发送人");
  if (!require("./friends").available()) return toast("好友功能暂不可用");
  go(url);
}
function cardView(message = {}) {
  const { kind, text, game, memeId, caption } = message;
  const info = gameList.find(item => item.game === game);
  const data = kind === "game" && info ? [info.title, info.desc, "查看邀请", info.image] :
    kind === "recap" ? [text || "组局回顾", "查看活动回顾与到场记录", "查看回顾", "illustrations/history-entry.png"] :
    kind === "meetup" ? [text || "好友组局", "打开查看最新报名与候补", "查看组局", "illustrations/meetup-entry.png"] :
    kind === "room" ? [text || "记分房", "线下记分 · 确认后入座", "查看房间", "illustrations/history-entry.png"] :
    kind === "meme" ? [text || "表情包", caption || "查看原图与收藏", caption ? "查看配字" : "打开", ""] :
    ["邀请已失效", "", "暂不可用", ""];
  const [title, subtitle, action, image] = data;
  return { title, subtitle, action, image, memeUrl: kind === "meme" ? memeUrl(memeId) : "" };
}
module.exports = { gameList, placement, recipient, choose, clientId, share, takeDraft, invitation, openCard, cardView, cardUrl };
