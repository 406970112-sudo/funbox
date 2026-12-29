// 编号用于消息记录和桌上气泡。列表的展示顺序不会改变发送编号。
const stickers = [
  "笑死我了", "比心", "偷偷看牌", "稳了", "梭哈", "漂亮", "递茶", "真的假的", "震惊",
  "心虚了", "嘘", "研究一下", "认输", "哭成河", "牌烫手", "拿下", "晕了", "求好牌", "快点呀",
  "气鼓鼓", "吃瓜", "等一下", "略略略", "等睡着",
  "又想偷鸡", "偷鸡成功", "偷鸡失败", "抓鸡", "反偷鸡",
];
const stickerOrder = [
  25, 26, 27, 28, 29,
  10, 15, 7, 1, 17, 4, 3, 11, 12, 18, 13, 19, 9, 16, 23, 21, 22, 6, 14, 20, 8, 5, 2, 24,
];
// phraseId 2–7 仍为旧版保留。切换页签、排序不能改变发送编号。
const quick = [
  { phraseId: 1, text: "这也能赢！", sticker: 9 },
  { phraseId: 8, text: "好牌！", sticker: 3 },
  { phraseId: 9, text: "你在演我？", sticker: 8 },
  { phraseId: 19, text: "又想偷鸡", sticker: 25 },
  { phraseId: 20, text: "偷鸡成功", sticker: 26 },
  { phraseId: 21, text: "抓鸡", sticker: 28 },
  { phraseId: 10, text: "稳住啊", sticker: 4 },
  { phraseId: 11, text: "让我想想", sticker: 12 },
  { phraseId: 12, text: "别催嘛", sticker: 22 },
  { phraseId: 13, text: "我跟了", sticker: 15 },
  { phraseId: 14, text: "有点心虚", sticker: 10 },
  { phraseId: 15, text: "我认输", sticker: 13 },
  { phraseId: 16, text: "太会了！", sticker: 6 },
  { phraseId: 17, text: "手气不错", sticker: 16 },
  { phraseId: 18, text: "再来一局", sticker: 1 },
  { phraseId: 22, text: "快点呀", sticker: 19 },
  { phraseId: 23, text: "比一把！", sticker: 15, game: "three" },
  { phraseId: 24, text: "闷到底", sticker: 11, game: "three" },
  { phraseId: 25, text: "看牌别吓我", sticker: 3, game: "three" },
  { phraseId: 26, text: "过牌", sticker: 22, game: "holdem" },
  { phraseId: 27, text: "推了", sticker: 5, game: "holdem" },
  { phraseId: 28, text: "All-in", sticker: 5, game: "holdem" },
  { phraseId: 29, text: "河杀", sticker: 9, game: "holdem" },
  { phraseId: 30, text: "平分底池", sticker: 2, game: "holdem" },
  { phraseId: 31, text: "慢打演我", sticker: 8, game: "holdem" },
  { phraseId: 32, text: "等我一下", sticker: 22, lobby: true },
  { phraseId: 33, text: "再喊一位", sticker: 21, lobby: true },
  { phraseId: 34, text: "可以开啦", sticker: 6, lobby: true },
];

const mini = [
  "笑死了", "比心", "偷看牌", "稳了", "梭哈", "漂亮", "递茶", "真的？", "震惊", "心虚了",
  "嘘", "想想", "认输", "哭成河", "牌烫手", "拿下", "晕了", "求好牌", "快点呀", "气鼓鼓",
  "吃瓜", "等一下", "略略略", "等睡着", "想偷鸡", "偷成了", "被抓了", "抓鸡", "反偷鸡",
];
const faceDetails = [
  "真的太好笑了", "给你送颗心", "偷偷瞄一眼", "这把有把握", "这把我全推了！", "这手打得好",
  "给高手敬杯茶", "你说的是真的吗？", "这也太意外了", "其实没什么底气", "先别说话", "让我再想想",
  "这把我服了", "输得好惨啊", "这手牌不好打", "这把我赢了", "我被绕晕了", "给我来点好运吧",
  "该你出手啦", "我有点不服气", "我就看看热闹", "再给我一点时间", "逗你玩呢", "我都快睡着了",
  "你想吓我弃牌？", "我把你唬住了", "我被看穿了", "我看穿你在诈唬", "我也来唬你一把",
];
const reactionNames = { 28: "抓鸡", 7: "递茶", 19: "催一下", 2: "比心" };
function reactionText(id, name) {
  return ({ 28: "抓到了" + name + "的小鸡", 7: "给" + name + "递了杯茶",
    19: "催了催" + name, 2: "向" + name + "比了个心" })[id];
}
function stickerMotion(id) {
  if ([9, 19, 20, 15, 17, 22].includes(id)) return "wobble";
  if ([1, 5, 6, 16, 26, 28, 2].includes(id)) return "hop";
  if ([13, 14, 24, 27].includes(id)) return "sink";
  return "nod";
}
const groups = {
  偷鸡: [25, 26, 27, 28, 29],
  牌桌: [5, 7, 21, 25, 26, 27, 28, 29, 3, 10, 12, 13, 15, 16, 18, 19, 22],
  情绪: [1, 2, 4, 6, 8, 9, 11, 14, 17, 20, 21, 23, 24],
};
const scenarios = {
  lobby: [22, 32, 33, 12, 34, 10],
  normal: [], urgent: [22, 9, 10], mine: [11, 12, 14, 13], folded: [19, 21, 16],
  ended: [1, 20, 18, 17], vote: [18, 17, 1, 20],
};
const sichuanLines = [
  [201,"巴适得板！",6],
  [202,"莫慌，慢慢打",7],
  [203,"换三张咯",3],
  [204,"定缺了哟",4],
  [205,"想摸个杠",18],
  [206,"自摸安逸",16],
  [207,"再来一盘",1],
  [208,"大胡一把",9],
  [209,"人齐了，开整！",2],
].map(([phraseId, text, sticker]) => ({phraseId, text, sticker, game:"sichuan"}));
const sichuanWords = quick.filter(p => [1,8,9,10,11,12,14,15,16,17,18,22,32,33,34].includes(p.phraseId))
  .concat(sichuanLines).map((p,index) => ({...p, index, key:"q"+p.phraseId}));
const quickByTextAndSticker = new Map(quick.concat(sichuanLines).map(p => [p.text + "#" + p.sticker, p.phraseId]));
const phrases = quick.map((p, index) => ({ ...p, index, key: "q" + p.phraseId }));
const faces = stickerOrder.map((sticker, index) => ({
  sticker, index, key: "s" + sticker, text: stickers[sticker - 1], short: mini[sticker - 1],
}));
// Non-card rooms use the same ranking, pinning, picker and send path.
// Keep poker's public quick array and its original indices stable.
const roomWords = [
  [101, "好棋！", 6],
  [102, "让我想想", 12],
  [103, "小心双三", 9],
  [104, "差点就赢了", 17],
  [105, "这手够狠", 8],
  [106, "再来一局", 1],
  [107, "别急，慢慢下", 7],
  [108, "守得漂亮", 2],
  [109, "要连五啦", 4],
  [110, "能悔一步吗", 22],
  [111, "等我一下", 24],
  [112, "你先下吧", 6],
  [113, "将军！", 9],
  [114, "小心我的炮", 17],
  [115, "这马厉害", 8],
  [116, "飞象护将", 4],
  [117, "你先走吧", 6],
  [121, "跟紧我", 22],
  [122, "我来掩护", 4],
  [123, "先去电台", 12],
  [124, "救我一下", 17],
  [125, "集合！", 19],
  [126, "小心身后", 9],
  [127, "技能好了", 16],
  [128, "一起撤离", 2],
  [129, "快来补给", 6],
  [130, "换我带路", 1],
  [131, "出发！", 4],
  [141, "可以开啦", 6],
  [142, "开局后开麦", 9],
  [143, "我准备好了", 4],
  [144, "收到", 6],
  [145, "马上回来", 22],
  [146, "来啦", 1],
  [147, "欢迎加入", 7],
  [148, "都到齐了", 2],
  [149, "等你开局", 24],
  [150, "没问题", 4],
  [151, "小心地雷", 9], [152, "军旗在哪？", 8], [153, "工兵立功了", 16],
  [154, "大胆进攻！", 4], [155, "护好司令", 22],
].map(([phraseId, text, sticker], index) => ({ phraseId, text, sticker, index, key: "q" + phraseId }));
const roomIds = {
  lobby: [141,111,142,143,144,145,146,147,148,149,150],
  gomoku: [101,102,103,104,105,106,107,108,109,110,111,112],
  junqi: [101,102,151,152,153,106,107,108,154,110,111,155],
  xiangqi: [101,102,113,114,115,106,107,108,116,110,111,117],
  zombie: [121,122,123,124,125,126,127,128,129,130,111,131],
};
const roomLabels = { lobby: "开局前", gomoku: "五子棋专属", xiangqi: "象棋专属", junqi: "军棋专属", zombie: "小队配合" };
const roomPhraseIds = new Map(roomWords.map(p => [p.text + "#" + p.sticker, p.phraseId]));
const gameOf = page => page.room?.joker ? "joker" : page.data.sichuan ? "sichuan" : page.data.talkGame || (page.data.holdem ? "holdem" : "three");
const wordSet = page => page.data.chatPulse.lobby ? "lobby" : gameOf(page);
const validPhrase = (page, p) => !!p && (page.data.talkGame ? roomIds[wordSet(page)].includes(p.phraseId) :
  (!p.game || p.game === gameOf(page)) && (!p.lobby || page.data.chatPulse.lobby) &&
  !(page.room?.joker && [13,19,20,21].includes(p.phraseId)));
const phraseAt = (page, index) => (page.data.sichuan ? sichuanWords : page.data.talkGame ? roomWords : quick)[index];
const recentLimit = 40;
const unique = items => Array.from(new Set(items.filter(Boolean)));

// 快捷语和固定项按游戏区分，独立表情沿用同一账号的习惯。只保存成功发送的编号。
function preferences(page) {
  const account = page.api?.userId || page.api?.storage || "guest";
  const key = "funbox.tableChat.usage.v2." + account;
  if (page.chatUnsavedUsage?.key === key) return page.chatUnsavedUsage;
  const stats = { three: [], holdem: [], sichuan: [], joker: [], gomoku: [], xiangqi: [], junqi: [], zombie: [], faces: [], pins: {} };
  try {
    const saved = wx.getStorageSync(key);
    if (saved) {
      for (const k of ["three", "holdem", "sichuan", "joker", "gomoku", "xiangqi", "junqi", "zombie", "faces"]) {
        if (Array.isArray(saved[k])) stats[k] = saved[k].filter(Number.isInteger).slice(-recentLimit);
      }
      if (saved.pins) stats.pins = { ...saved.pins };
    } else {
      // 旧统计没有逐次时间线，按最近使用顺序为每个旧常用项保留一次记录。
      const old = wx.getStorageSync("funbox.tableChat.usage.v1." + account);
      if (old?.serial) {
        const prior = list => list.filter(p => old[p.key]?.count > 0)
          .sort((a, b) => old[a.key].count - old[b.key].count || old[a.key].last - old[b.key].last);
        stats.three = stats.holdem = prior(phrases.filter(p => !p.game)).map(p => p.phraseId);
        stats.faces = prior(faces).map(p => p.sticker);
      }
    }
  } catch {}
  return { key, stats };
}

function save(page, entry) {
  try {
    wx.setStorageSync(entry.key, entry.stats);
    page.chatUnsavedUsage = null;
  } catch {
    page.chatUnsavedUsage = entry;
  }
}
function recordUsage(page, body) {
  if (body.chatTarget != null || !(body.phraseId || body.sticker)) return;
  const entry = preferences(page);
  const k = body.phraseId ? gameOf(page) : "faces";
  entry.stats[k] = entry.stats[k].concat(body.phraseId || body.sticker).slice(-recentLimit);
  save(page, entry);
}
function pinChatChoice(page, key) {
  const entry = preferences(page), game = gameOf(page);
  entry.stats.pins[game] = entry.stats.pins[game] === key ? "" : key;
  save(page, entry);
}

function sceneFor(pulse, left) {
  if (pulse.lobby) return "lobby";
  if (pulse.vote) return "vote";
  if (pulse.ended) return "ended";
  if (pulse.folded) return "folded";
  if (pulse.myTurn) return "mine";
  return left > 0 && left <= 5 ? "urgent" : "normal";
}
function rank(list, recent, field, hot, demote = () => false) {
  const counts = new Map();
  for (const id of recent) counts.set(id, (counts.get(id) || 0) + 1);
  const popularity = id => hot.indexOf(id) < 0 ? hot.length : hot.indexOf(id);
  return list.slice().sort((a, b) => {
    const x = a[field], y = b[field];
    return Number(demote(x)) - Number(demote(y)) ||
      (counts.get(y) || 0) - (counts.get(x) || 0) ||
      recent.lastIndexOf(y) - recent.lastIndexOf(x) ||
      popularity(x) - popularity(y) || a.index - b.index;
  });
}
function choicesFor(page, scene) {
  const { stats } = preferences(page), game = gameOf(page);
  const low = id => scene === "folded" && [11,12,13,15,23,24,25,26,27,28].includes(id);
  const room = page.data.talkGame && wordSet(page);
  const mahjong = game === "sichuan";
  const source = mahjong ? sichuanWords : room ? roomWords : phrases;
  const hot = mahjong ? (scene === "lobby" ? [209,32,33,34,201] : [201,202,205,206,207,208,203,204]) : room ? roomIds[room] : [8, game === "three" ? 23 : 28, 19, 10, 17, 16, 1, 21, 22, 9, 12, 11];
  const words = rank(source.filter(p => validPhrase(page, p)), stats[game], "phraseId", hot, low);
  const lobby = scene === "lobby";
  const available = mahjong || game === "joker" ? faces.filter(p => p.sticker <= 24 && p.sticker !== 5) : room ? faces.filter(p => p.sticker < 25 && ![3,5,15,18].includes(p.sticker)) : faces;
  const icons = rank(available, stats.faces, "sticker", lobby ? [19,2,7,1,21,22,24,6,25,28] : [1,5,7,21,2,25,19,28,9,14]);
  const pinned = words.concat(icons).find(p => p.key === stats.pins[game]);
  const pin = pinned && { ...pinned, pinned: true };
  const sorted = list => list.map(p => p === pinned ? pin : p);
  const usual = sorted(words);
  const recs = (room ? [] : scenarios[scene]).map(id => usual.find(p => p.phraseId === id && !p.pinned)).filter(Boolean);
  const rest = usual.filter(p => !p.pinned && !recs.includes(p) && !low(p.phraseId));
  const lead = pin?.phraseId ? [pin, ...recs.slice(0, 1)] : recs.slice(0, 2);
  const dock = unique([...lead, ...(lobby ? recs : []), ...rest, ...usual]).slice(0, 3);
  const hero = unique([...dock, ...recs, rest[0], rest.find(p => p.game), ...rest, ...usual]).slice(0, 6);
  const mark = p => recs.slice(0, 2).includes(p) ? { ...p, suggested: true } : p;
  const stickerList = unique([pin && !pin.phraseId && pin, ...sorted(icons)]);
  return {
    scene, game, pin, room, quick: usual, stickers: stickerList, hero: hero.map(mark),
    dock: dock.map(mark), wordCat: stats[game].length ? "常用" : "热门",
    faceCat: stats.faces.length ? "常用" : "热门",
  };
}

// 选择器打开时固定排序，发送回执不会在连续点击时移动按钮。
function picker(choices, tab, category) {
  if (!tab) return { chatTab: "", chatPeek: null, chatPage: 0 };
  const words = tab === "quick";
  const cats = choices.game === "joker" ? (words ? ["推荐", choices.wordCat, "全部"] : [choices.faceCat, "牌桌", "情绪", "全部"])
    : choices.room ? (words ? ["推荐", roomLabels[choices.room], "全部"] : [choices.faceCat, "情绪", "全部"]) : words ? ["推荐", choices.wordCat, choices.game === "sichuan" ? "川麻专属" : choices.game === "three" ? "金花专属" : "德州专属", "全部"]
    : choices.game === "sichuan" ? [choices.faceCat, "牌桌", "情绪", "全部"] : [choices.faceCat, "偷鸡", "牌桌", "情绪", "全部"];
  const cat = cats.includes(category) ? category : cats[0];
  const size = words ? 6 : 10;
  let items = choices[tab];
  if (cat === "推荐") items = choices.hero;
  else if (cat === "常用" || cat === "热门") items = items.slice(0, size);
  else if (groups[cat]) items = items.filter(p => groups[cat].includes(p.sticker));
  else if (choices.room && cat === roomLabels[choices.room]) items = items.filter(p => roomIds[choices.room].slice(2, 8).includes(p.phraseId));
  else if (cat !== "全部") items = items.filter(p => p.game);
  const chatPages = [];
  for (let i = 0; i < items.length; i += size) {
    chatPages.push({ key: tab + cat + i, items: items.slice(i, i + size) });
  }
  return {
    chatTab: tab, chatLastTab: tab, chatPeek: null, chatPage: 0, chatPages,
    chatCategory: cat, chatCategories: cats, chatOneRow: items.length <= size / 2,
    chatPin: choices.pin?.text || "",
  };
}
module.exports = {
  quick, phraseAt, roomPhraseIds, stickers, stickerOrder, quickByTextAndSticker, faceDetails, choicesFor, picker, recordUsage,
  pinChatChoice, validPhrase, sceneFor, stickerMotion, reactionNames, reactionText,
};
