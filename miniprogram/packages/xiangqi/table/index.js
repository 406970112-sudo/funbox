const { withTemplate } = require("../../../utils/template-host");
const { boardPage } = require("../../../utils/board-page");
const links = require("../../../utils/xiangqi-link");
const { localGame } = require("../match");
const { play } = require("./play");

Page(withTemplate("game.xiangqi", boardPage({
  gameId: "xiangqi", gameTitle: "象棋", links, localGame, play,
})));
