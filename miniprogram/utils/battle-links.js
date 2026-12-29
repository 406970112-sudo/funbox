// Keep the same game order for a manual join after the score service reports a miss.
const links = {
  threeCard: require("./battle-link"),
  holdem: require("./holdem-link"),
  gomoku: require("./gomoku-link"),
  xiangqi: require("./xiangqi-link"),
  junqi: require("./junqi-link"),
  sichuan: require("./sichuan-link"),
  sangong: require("./sangong-link"),
  joker: require("./joker-link"),
};
const games = Object.keys(links);
const byPage = new Map(games.map(game => ["game." + game, links[game]]));

function gameTitle(game) {
  return require("./template-catalog").find(page => page.key === "game." + game)?.title || "好友对战";
}

function resumePath(game, room) {
  return links[game].resumePath(room.code, room.roomId);
}

module.exports = { games, byPage, gameTitle, resumePath };
