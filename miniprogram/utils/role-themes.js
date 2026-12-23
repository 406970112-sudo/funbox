// Personal previews only. The server's publishable theme list stays separate.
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

const ROLE_THEMES = [];
for (const [group, members] of groups) {
  members.forEach(([key, name, sub, palette], index) => {
    const [base, card, accent, second, ink, glow] = palette.split(" ").map(hex => "#" + hex);
    const light = parseInt(base.slice(1, 3), 16) > 128;
    const path = "/assets/roles/" + key;
    const vars = {
      base, card, accent, ink, glow,
      top: mix(base, glow, light ? .26 : .16),
      muted: mix(ink, base, .29),
      edge: mix(card, glow, .27),
      tint: mix(card, glow, .15),
      shade: mix(card, second, .16),
      inactive: light ? ".86" : "1.25",
      selected: light ? ".75" : "2.05",
      contrast: light ? "#ffffff" : base,
    };
    ROLE_THEMES.push({
      id: "role-" + key, key, name, sub, base, light, accent, card, ink, glow,
      heading: index === 0 ? "鬼灭之刃 · " + group : "",
      src: path + ".jpg",
      icon: path + "-icon.png",
      style: Object.keys(vars).map(k => "--role-" + k + ":" + vars[k]).join(";"),
    });
  });
}

const byId = new Map(ROLE_THEMES.map(item => [item.id, item]));
function getRoleTheme(id) {
  return byId.get(id);
}

module.exports = { ROLE_THEMES, getRoleTheme };
