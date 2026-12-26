const { assetUrl, cachedAsset, loadAsset } = require("./online-assets");

function extractInviteToken(value) {
  const text = String(value == null ? "" : value).trim();
  if (!text) return "";
  const queryMatch = text.match(/[?&]invite=([^&#]+)/i);
  if (queryMatch) {
    try {
      return decodeURIComponent(queryMatch[1]);
    } catch (error) {
      return queryMatch[1];
    }
  }
  if (/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(text)) {
    return text;
  }
  return "";
}

function extractInviteScene(value) {
  const text = String(value == null ? "" : value).trim();
  if (!text) return "";
  const sceneMatch = text.match(/(?:^|[?&])scene=([^&#]+)/i);
  if (sceneMatch) {
    try {
      return decodeURIComponent(sceneMatch[1]);
    } catch (error) {
      return sceneMatch[1];
    }
  }
  return "";
}

function buildInviteContent(inviteToken) {
  return `/pages/score/room/index?invite=${encodeURIComponent(inviteToken)}`;
}

const SCORE_CARDS = {
  mahjong: { label: "麻将记分", cover: "score-invites/mahjong.jpg" },
  zhajinhua: { label: "炸金花记分", cover: "score-invites/poker.jpg" },
  generic: { label: "通用记分", cover: "score-invites/general.jpg" },
};

function preloadScoreCover(gameType) {
  return loadAsset((SCORE_CARDS[gameType] || SCORE_CARDS.mahjong).cover);
}

function buildScoreShare(gameType, { roomName, inviteToken, handover }) {
  const { label, cover } = SCORE_CARDS[gameType] || SCORE_CARDS.mahjong;
  const imageUrl = cachedAsset(cover) || assetUrl(cover);
  const title = `【你的功能盒】${label}`;
  if (handover) {
    return { title: `${title}\n邀请你接手「${roomName}」的${handover.wind}位`, path: handover.path, imageUrl };
  }
  if (inviteToken) {
    const target = roomName ? `「${roomName}」` : "房间";
    return { title: `${title}\n邀请你加入${target}`, path: buildInviteContent(inviteToken), imageUrl };
  }
  const path = gameType === "zhajinhua" ? "/pages/score/poker/index" : "/pages/index/index";
  return { title, path, imageUrl };
}

function isMahjongHandoverScene(scene) {
  // Ordinary invitation scenes contain only the 22-character random token.
  return /^h_[A-Za-z0-9_-]{22}$/.test(scene);
}

module.exports = {
  buildInviteContent,
  buildScoreShare,
  preloadScoreCover,
  extractInviteScene,
  extractInviteToken,
  isMahjongHandoverScene,
};
