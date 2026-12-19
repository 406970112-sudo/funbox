const { withTemplate } = require("../../../utils/template-host");
const { boardPage } = require("../../../utils/board-page");
const links = require("../../../utils/gomoku-link");
const { localGame } = require("../match");
const { play } = require("./play");
const { cells, axis } = require("./board");

Page(withTemplate("game.gomoku", boardPage({
  gameId: "gomoku", gameTitle: "五子棋", links, localGame, play, cells, axis,
})));
