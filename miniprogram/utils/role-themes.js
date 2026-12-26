// Personal themes only. The server's publishable theme list stays separate.
const groups = [
  ["主角组", [
    ["tanjiro", "灶门炭治郎", "水纹市松", "0b171b 15272b 63e8bd 40a6ff f4fff6 47ecb7"],
    ["zenitsu", "我妻善逸", "霹雳一闪", "fff6df fffdf8 97500a df8614 412716 f7b527"],
    ["inosuke", "嘴平伊之助", "兽之呼吸", "101b2b 202d44 88d8ff c6cedc f4f7fd 75c8ff"],
  ]],
  ["九柱", [
    ["giyu", "富冈义勇", "水之凪", "0c1728 152941 81c7ff e0849d eff7ff 5fafff"],
    ["rengoku", "炼狱杏寿郎", "心火长明", "20100f 371d18 ffb142 ff5424 fff0d9 ff8e22"],
    ["shinobu", "蝴蝶忍", "蝶舞藤花", "f5effe fffaff 6834a1 00a896 352344 a775e0"],
    ["uzui", "宇髓天元", "华彩奏鸣", "20152b 34203e ff9bad 63ddf1 fff0e9 fe8dba"],
    ["mitsuri", "甘露寺蜜璃", "樱落恋心", "fff2f5 fffafa b83a65 8da735 4c243b f983ad"],
    ["muichiro", "时透无一郎", "云海流霞", "e5f6f5 faffff 086e74 55a6c1 123944 4bc8c6"],
    ["himejima", "悲鸣屿行冥", "岩山静心", "1c1d18 303027 e3d58a acbc77 fff2d7 d0bf75"],
    ["sanemi", "不死川实弥", "风卷青岚", "0d1e1d 192e2b 99e59d 4dbeb8 f3faed 81cd97"],
    ["iguro", "伊黑小芭内", "白蛇回环", "12131c 242638 dad8f3 b39ddb f5f4ff c3c3eb"],
  ]],
  ["上弦", [
    ["kokushibo", "黑死牟", "月之呼吸", "120c1d 251934 ca9bff fa4562 f6eaff b286ef"],
    ["doma", "童磨", "冰莲绽放", "edf8fd fbfeff 922f40 3ca6b6 301f31 e47381"],
    ["akaza", "猗窝座", "破坏杀·罗针", "101333 1c2450 86d6ff ff73a1 eff1ff 70c4fa"],
    ["nakime", "鸣女", "无限城", "1e1019 321b22 f0b06e cb4353 fff2da f0a951"],
    ["kaigaku", "狯岳", "黑雷", "0b1123 18203b 9faaff 62f7db ebeefe 8898ff"],
  ]],
];

function mix(from, to, ratio) {
  const channels = [1, 3, 5].map(i => {
    const a = parseInt(from.slice(i, i + 2), 16);
    const b = parseInt(to.slice(i, i + 2), 16);
    return Math.round(a + (b - a) * ratio);
  });
  return "rgb(" + channels.join(",") + ")";
}

function roleStyle(vars) {
  return Object.keys(vars).map(k => "--role-" + k + ":" + vars[k]).join(";");
}

function characterTheme([key, name, sub, palette]) {
  const [base, card, accent, second, ink, glow] = palette.split(" ").map(hex => "#" + hex);
  const light = parseInt(base.slice(1, 3), 16) > 128;
  const style = roleStyle({
    base, card, accent, ink, glow,
    top: mix(base, glow, light ? .26 : .16),
    muted: mix(ink, base, .29),
    edge: mix(card, glow, .27),
    tint: mix(card, glow, .15),
    shade: mix(card, second, .16),
    inactive: light ? ".86" : "1.25",
    selected: light ? ".75" : "2.05",
    contrast: light ? "#ffffff" : base,
  });
  return { id: "role-" + key, key, name, sub, base, light, accent, card, ink, glow, style };
}

// Only this list defines the paid character collection in the points store.
const ROLE_THEMES = [];
for (const [group, members] of groups) {
  members.forEach((member, index) => {
    const role = characterTheme(member);
    const path = "roles/" + role.key;
    ROLE_THEMES.push({
      ...role,
      heading: index === 0 ? "鬼灭之刃 · " + group : "",
      src: path + ".jpg",
      icon: path + "-icon.png",
    });
  });
}

const NARUTO_THEMES = [
  ["naruto", "漩涡鸣人", "螺旋丸", "fff4e5 fffdf8 b24a10 f58436 3b261c ffab37"],
  ["sasuke", "宇智波佐助", "千鸟流", "121327 212342 c1b5ff 349af9 f3f2ff 9985ff"],
  ["sakura", "春野樱", "樱花冲", "fff1f3 fffbfd b02c5a 8ce0ce 472538 fa81a6"],
  ["kakashi", "旗木卡卡西", "雷切", "10222c 1c3441 73dded 97b79b ecfbff 60c9f8"],
  ["itachi", "宇智波鼬", "月读", "170f17 2a1a24 ff7971 d3344c fff1f0 ef5156"],
  ["gaara", "我爱罗", "砂之守护", "faf0db fffbf1 95501c c85f35 442b1e d89f51"],
  ["minato", "波风水门", "飞雷神", "fffae9 fffff9 92500a e9973d 39290e ffc32b"],
  ["jiraiya", "自来也", "仙人模式", "ecf6ee fbfff9 116552 69b98c 183831 57c8a6"],
  ["madara", "宇智波斑", "豪火灭却", "1d1011 371d20 ff9470 e8462d fff0e7 ff5b29"],
  ["obito", "宇智波带土", "神威", "081c23 112f37 6ce7d3 16798a e6fdf9 40d6c7"],
  ["pain", "佩恩", "神罗天征", "14192c 222c42 b9cdff 6494c8 edf4ff 998bff"],
  ["hinata", "日向雏田", "柔步双狮拳", "f3f2ff fffdff 6146a6 91cbff 32294f a599fa"],
].map((member, index) => {
  const role = characterTheme(member);
  const path = "naruto/" + role.key;
  return {
    ...role, naruto: true, category: "naruto", heading: index === 0 ? "火影忍者" : "",
    src: path + ".jpg", icon: path + "-icon.png", profile: path + "-profile.jpg",
  };
});

const JUJUTSU_THEMES = [
  ["gojo", "五条悟", "无量空处", "091628 112843 65e4ff 4578dc f4f9ff 62d8ff"],
  ["yuji", "虎杖悠仁", "黑闪", "20131a 361f28 ff986f ed3757 fff3ec ff794c"],
  ["megumi", "伏黑惠", "十种影法术", "091d20 143137 72e3cc 55b7be eafcfa 4bdcbc"],
  ["nobara", "钉崎野蔷薇", "共鸣", "fff1ef fffaf7 a03258 f39c6c 401f30 f67891"],
  ["yuta", "乙骨忧太", "纯爱", "f1efff fdfcff 6743b2 7a8bd6 292441 aa82f4"],
  ["sukuna", "两面宿傩", "伏魔御厨子", "190e12 301922 ff796c b22c47 fff0e3 ff504c"],
].map(member => {
  const role = characterTheme(member);
  const path = "jujutsu/" + role.key;
  return {
    ...role, jujutsu: true, heading: "",
    src: path + "-home.jpg", icon: path + "-icon.png",
    discoverSrc: path + "-discover.jpg", profileSrc: path + "-profile.jpg",
  };
});

// The sea collection is free. Its cover and icon artwork are separate from
// the store's wide portraits and the legacy role weather sprites.
const SEA_THEMES = [
  ["sponge", "海绵宝宝", "菠萝屋晴日", "E1F7FF FFFEFA 006CA5 48C8FA 103756 FFDB48",
    "brightness(0) saturate(100%) invert(30%) sepia(89%) saturate(1288%) hue-rotate(167deg) brightness(90%)"],
  ["star", "派大星", "水母花田", "FFEDF3 FFFDFC AC3D65 C4EB64 542039 FF94B2",
    "brightness(0) saturate(100%) invert(31%) sepia(26%) saturate(1917%) hue-rotate(291deg)"],
  ["squid", "章鱼哥", "深海夜曲", "0C2938 143949 91EBDF 6D80CD ECFFFF 69E3DB",
    "brightness(0) invert(92%) sepia(23%) saturate(723%) hue-rotate(113deg)"],
  ["gary", "小蜗", "贝壳梦境", "F1ECFF FDFBFF 6745A9 F291BD 3F2F63 BA9CFA",
    "brightness(0) invert(34%) sepia(50%) saturate(1060%) hue-rotate(226deg)"],
  ["sandy", "珊迪", "树屋探险", "FFF4DF FFFDFC 94530B 8AE1CB 50301A FFC854",
    "brightness(0) invert(33%) sepia(89%) saturate(946%) hue-rotate(358deg)"],
  ["krabs", "蟹老板", "蟹堡秘方", "391624 50212B FFCE77 F96143 FFF4DB FFAC44",
    "brightness(0) invert(88%) sepia(30%) saturate(868%) hue-rotate(322deg)"],
].map(([key, name, sub, palette, filter]) => {
  const [base, card, accent, second, ink, glow] = palette.split(" ").map(hex => "#" + hex);
  const light = parseInt(base.slice(1, 3), 16) > 128;
  const water = key === "sponge" ? second : glow;
  const tint = mix(card, glow, .16);
  const vars = {
    base, card, accent, ink, glow, tint,
    top: mix(base, water, light ? .27 : .16),
    // Keep small captions legible over both stops of the tinted cards.
    muted: mix(ink, base, .22),
    edge: mix(card, water, .30),
    shade: mix(card, second, .16),
    inactive: light ? ".86" : "1.25",
    selected: light ? ".75" : "2.05",
    contrast: light ? "#ffffff" : base,
    filter, pill: tint,
  };
  return {
    id: "role-" + key, key, name, sub, light, sea: true, heading: "",
    src: "sea/" + key + "-thumb.jpg", icon: "sea/" + key + "-icon.png",
    ...vars, style: roleStyle(vars),
  };
});

const byId = new Map([...ROLE_THEMES, ...SEA_THEMES, ...JUJUTSU_THEMES, ...NARUTO_THEMES].map(item => [item.id, item]));
function getRoleTheme(id) {
  return byId.get(id);
}

module.exports = { ROLE_THEMES, SEA_THEMES, JUJUTSU_THEMES, NARUTO_THEMES, getRoleTheme };
