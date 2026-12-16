// The artwork index is shared with the canvas scenes. Keep display order separate.
const artwork = [
  ["christmas", "圣诞节", "圣诞奇遇", "雪晶与金铃", "送出雪橇上的礼物", "0c5949 288467 116349 238965 ffdc94 f5faf6 173e39 44665b e1f2e5 fff8d9 ffe3de e3edf7", -78, false],
  ["qixi", "七夕节", "星河鹊梦", "双星织桥", "让两颗星沿鹊桥相逢", "33356f 746ac3 6546ac 8f70d6 ffe3ef f8f6fd 302753 655584 e8e6ff fdf1ff ffe1f0 e1eeff", 34, false],
  ["lantern", "元宵节", "花灯如昼", "一河鱼灯", "点亮鱼灯，放出一串小灯", "b4231a e74923 b42c18 d45316 ffe29a fff8ee 522217 895438 ffe4b5 fff6dc ffdfd1 fbead1", 145, false],
  ["halloween", "万圣节", "奇妙之夜", "蝙蝠和南瓜糖", "唤醒南瓜灯，蝙蝠飞出", "362053 7344a0 643184 9658a9 ffd190 faf6fe 331c46 665176 f0e1ff ffe9cd ffe1c0 eae2f8", 44, false],
  ["children", "儿童节", "童趣乐园", "气球与泡泡", "让小熊拉出彩虹航迹", "d5ecff e9f7ff 1564ac 418edf ffe9a5 f5fbff 163859 425f83 d7f1ff fff6d4 ffe0db e5f5f3", -13, true],
  ["valentine", "情人节", "心动时刻", "玫瑰与来信", "盖上心形邮戳", "fcd5df ffe5ea b1294a e55372 fff4e4 fff7f8 651b34 90485c ffdfe8 fff4f0 ffe4d7 f5eafa", 128, true],
  ["womens-day", "妇女节", "花漾时光", "郁金香与蝶群", "让蝴蝶飞来采蜜", "e6dafa f2ecff 654399 9962b6 fff0dc fbf9fe 412657 715081 efe3ff fff7e9 ffdfeb e5eeff", 46, true],
  ["arbor", "植树节", "春芽新生", "雨露发芽", "浇水，看一棵新苗长大", "d9f3e2 e4f7de 24633e 459850 fff4bd f6fbf4 173d29 496b4b e0f5ce fff8d7 ffe6cc e0f1ec", -105, true],
  ["mothers-day", "母亲节", "寸草春晖", "康乃馨与心跳", "为拥抱的母子献一束花", "ffdfcc ffede4 b03c31 d86755 fff3d9 fff8f3 602d24 845249 ffe0d1 fff3dd ffe6eb f2ede0", 149, true],
  ["teachers-day", "教师节", "桃李芬芳", "纸飞机与粉笔星", "让纸飞机飞过书本", "215745 397461 22634a 417c62 ffe4a5 fbfbf4 203f31 4b675c f8eacb fff9e6 ffe7d5 e0f1e3", -87, false],
  ["double-ninth", "重阳节", "秋意登高", "秋雁与红叶", "让群雁飞越秋山", "ffdeaf ffecd0 9b3f17 c36227 fff1cd fff9f1 542810 825039 ffe7c2 fff6dd ffe0cb f1eada", 158, true],
  ["new-years-day", "元旦", "零点星光", "跨年礼花", "敲响零点钟声，点亮烟花", "182d82 4161da 3050c2 587ef7 ffe18a f4f6ff 182758 53618e e2ebff f1f5ff ffe7e1 e6e5ff", 10, false],
  ["qingming", "清明节", "烟雨青团", "春雨燕归", "看雨珠落进池塘", "d4eae5 e0f3ed 2a6f62 589d87 e2f5b7 f2f8f5 1e4038 4d7169 ddf0de f1f9e7 f6f0d7 dceff2", -106, true],
  ["labour", "劳动节", "致敬劳动者", "齿轮与焊花", "开动挖掘机，推开砂石", "ffebcc ffeacd b5401c e66a25 fff0b9 fff9f0 482d23 83563e ffe9be fff6de ffe0ce dcecf5", 152, true],
  ["dragon-boat", "端午节", "粽香龙舟", "碧浪与五彩绳", "加速划桨，看水花溅起", "c2eddf d1f3df 007966 259d79 fff0a3 f1f9f4 153f34 456c59 d7f0d8 f3fad8 ffebcf dcf3ef", -93, true],
  ["mid-autumn", "中秋节", "桂香月满", "桂花与天灯", "玉兔跳起，放飞一盏灯", "161e54 44468d 5746a6 7a78d8 ffd795 f8f6fd 292147 645887 ffeec8 fff6e3 fce4e8 e7e9ff", 27, false],
  ["national-day", "国庆节", "盛世华章", "红绸与鸽群", "让和平鸽飞过城楼", "ac101d df3725 b71e18 ed4a32 ffde83 fff7ef 521d16 8b5040 ffe6bb fff5db ffe2d9 ffedd2", 129, false],
];

const festivals = artwork.map(([id, title, name, effect, action, palette, hue, light], index) => {
  const colors = palette.split(" ").map(hex => "#" + hex);
  const [top, sky, primary, shine, gold, base, ink, muted, tint, mist, rose, ice] = colors;
  const vars = {
    top, sky, primary, shine, gold, base, ink, muted, tint, mist, rose, ice,
    title: light ? ink : "#fffaf2",
    subtitle: light ? muted : "#fff4dc",
    accent: light ? primary : gold,
    hue: hue + "deg",
  };
  return {
    id, title, name, effect, action, colors, index, light,
    src: "/assets/festivals/" + id + ".png",
    style: Object.keys(vars).map(key => "--fest-" + key + ":" + vars[key]).join(";"),
  };
});

const byId = new Map(festivals.map(item => [item.id, item]));
function getFestival(id) {
  return byId.get(id);
}

// Calendar order, starting at New Year's Day.
const FESTIVALS = [11, 5, 2, 6, 7, 12, 13, 8, 4, 14, 1, 9, 15, 16, 10, 3, 0].map(i => festivals[i]);

module.exports = { FESTIVALS, getFestival };
