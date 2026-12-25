const { withTemplate } = require("../../../utils/template-host");
const { boardPage } = require("../../../utils/board-page");
const links = require("../../../utils/xiangqi-link");
const rules = require("../match");
const { play, initial } = require("./play");

Page(withTemplate("game.xiangqi", boardPage({
  gameId: "xiangqi", gameTitle: "象棋", links, rules, play, initial,
  chapters: [
    { title: "选子与走棋", body: "点自己的棋子查看落点，再点目标走棋。点另一枚己方棋子可改选。" },
    { title: "棋子走法", body: "车走直线，马走日，相走田，炮隔一子吃子。马腿、象眼被堵则不能走，相不能过河。兵卒过河可横走，不能后退。" },
    { title: "将军与胜负", body: "将帅和仕士只能在九宫内活动，将帅不能照面。被将军时须先应将。被将死或无棋可走均判负。" },
    { title: "简化判和", body: "同一局面且轮到同一方行棋，第三次出现时判和。连续 120 手（60 回合）没有吃子也判和。末手将死或困毙优先，不单独裁决长将、长捉。" },
  ],
})));
