const { withTemplate } = require("../../../utils/template-host");
const { boardPage } = require("../../../utils/board-page");
const links = require("../../../utils/gomoku-link");
const rules = require("../match");
const { play } = require("./play");
const { editRoomToken } = require("./join");
const { cells, axis } = require("./board");

Page(withTemplate("game.gomoku", boardPage({
  gameId: "gomoku", gameTitle: "五子棋", links, rules, play: { ...play, editRoomToken }, cells, axis,
  chapters: [
    { title: "预选与落子", body: "点空位预选，再点同一位置或按「确认落子」。点其他空位可以换位置。关闭「落子前先确认」后，点一次直接落子。" },
    { title: "放大棋盘", body: "点「放大」后可拖动棋盘，点「全盘」恢复。" },
    { title: "五连与胜负", body: "双方轮流在 15 × 15 个交叉点上落子。横、竖、斜线连续五子及以上获胜，无禁手。棋盘下满无人获胜则和棋。" },
  ],
})));
