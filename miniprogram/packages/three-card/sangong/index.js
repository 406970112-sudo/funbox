const { withTemplate } = require("../../../utils/template-host");
const { getInitialPageThemeData } = require("../../../utils/theme");
const { roomCreateMethods } = require("../../../utils/room-create");
const { memberMethods } = require("../../../utils/room-members");
const { invitePath } = require("../../../utils/sangong-link");
const { mediaMethods, inviteMethods } = require("../shared/table-tools");
const { matchMethods, matchData } = require("../shared/points-match");
const posterMethods = require("../shared/battle-poster");
const { chatData, chatMethods } = require("../table/chat");
const { banks, caps, kinds, rules, bankFor } = require("./view");
const { effectData, effectMethods } = require("./effects");
const { empty, sessionMethods } = require("./session");
const { playMethods } = require("./play");
const { peekMethods } = require("./peek");
const { comparisonMethods } = require("./comparison");
const { roomMethods } = require("./room");
const { actions } = require("./actions");
const { xModes, initialRates, rateFields, rateMethods } = require("./multipliers");
const { audioMethods } = require("./audio");

Page(
  withTemplate("game.sangong", {
    data: {
      ...getInitialPageThemeData(),
      ...chatData,
      ...matchData,
      ...empty,
      ...effectData,
      sangong: true,
      art: {},
      voice: {},
      motion: true,
      expanded: 0,
      scoreTab: "players",
      ...rateFields({ ...initialRates, cap: 20 }),
      xModes,
      draft: {
        ...initialRates,
        title: "周末好友局",
        name: "",
        password: "",
        bank: "nine",
        limit: 6,
        cap: 20,
        sangongCap: 20,
        timed: false,
      },
      banks,
      caps,
      kinds,
      rules,
      sizes: [3, 4, 5, 6, 7, 8],
      bankHint: bankFor("nine").hint,
      isCustomCap: false,
      menu: [
        { key: "members", name: "牌局成员" },
        { key: "settings", name: "对局设置" },
        { key: "rules", name: "玩法规则" },
      ],
    },
    ...roomCreateMethods,
    ...mediaMethods,
    ...inviteMethods(invitePath),
    ...memberMethods,
    ...matchMethods,
    ...chatMethods,
    ...posterMethods,
    ...sessionMethods,
    ...effectMethods,
    ...peekMethods,
    ...comparisonMethods,
    ...playMethods,
    ...audioMethods,
    ...rateMethods,
    ...roomMethods,
    ...actions,
  }),
);
