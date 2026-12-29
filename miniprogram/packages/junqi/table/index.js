const { withTemplate } = require("../../../utils/template-host");
const { boardPage } = require("../../../utils/board-page");
const links = require("../../../utils/junqi-link");
const rules = require("../match");
const { play, initial } = require("./play");

Page(withTemplate("game.junqi", boardPage({
  gameId: "junqi", gameTitle: "军棋", links, rules, play, initial,
  chapters: [
    { title: "怎样获胜", body: "夺取对方军旗，或让对方无棋可走。连续 60 手没有交战或翻棋，判为和棋。" },
    { title: "军衔从大到小", scale: true, body: "司令 ＞ 军长 ＞ 师长 ＞ 旅长 ＞ 团长\n＞ 营长 ＞ 连长 ＞ 排长 ＞ 工兵" },
    { title: "交战与排雷", body: "大吃小，同级同归于尽。工兵可以排雷，其他军官碰雷阵亡。炸弹与对方棋子同毁，炸到军旗仍算夺旗。司令阵亡，己方军旗亮出。" },
    { title: "布阵", body: "军旗放在底线两个大本营之一，地雷限最后两排，炸弹不能放第一排。点两枚己方棋子互换位置。行营开局留空，进入大本营后不能再移动。双方确认布阵后才开始计时。" },
    { title: "暗棋、明棋与翻棋", body: "暗棋看不到对方身份，交战后存活的棋子会亮明。明棋在确认布阵后全部亮出。翻棋双方颜色预先分配，所有棋子混排，轮到你时可翻开任意一枚，或移动已翻开的己方棋子。翻棋的大本营视作普通站点。" },
    { title: "公路、铁路与行营", body: "军旗和地雷不能动。细线公路每次走一格。黑白相间的铁路可直行多格，不能越子，工兵还可以在铁路上转弯。行营里的棋子不会被攻击。跨越山界只能走左、中、右三条铁路。" },
  ],
})));
