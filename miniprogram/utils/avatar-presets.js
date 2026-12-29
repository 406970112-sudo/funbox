const avatarGroups = [
  { label: "女生", items: [
    { id: "girl-braids", name: "春日双辫" },
    { id: "girl-sundress", name: "夏日黄裙" },
    { id: "girl-earmuffs", name: "冬日耳罩" },
    { id: "girl-beret", name: "秋日贝雷帽" },
    { id: "girl-buns", name: "双丸子头" },
    { id: "girl-ponytail", name: "元气马尾" },
    { id: "girl-glasses", name: "书香圆眼镜" },
    { id: "girl-strawhat", name: "雏菊草帽" },
    { id: "girl-bow", name: "蜜桃蝴蝶结" },
  ] },
  { label: "男生", items: [
    { id: "boy-shirt", name: "春日蓝衫" },
    { id: "boy-cap", name: "夏日棒球帽" },
    { id: "boy-glasses", name: "秋日圆眼镜" },
    { id: "boy-headphones", name: "薄荷耳机" },
    { id: "boy-beanie", name: "冬日毛线帽" },
    { id: "boy-overalls", name: "春游背带裤" },
    { id: "boy-headband", name: "运动发带" },
    { id: "boy-bowtie", name: "藏蓝领结" },
    { id: "boy-raincoat", name: "小黄雨衣" },
  ] },
  { label: "动物", items: [
    { id: "cat", name: "橘猫" },
    { id: "bunny", name: "白兔" },
    { id: "panda", name: "熊猫" },
    { id: "puppy", name: "垂耳小狗" },
    { id: "koala", name: "考拉" },
    { id: "penguin", name: "小企鹅" },
    { id: "fox", name: "赤狐" },
    { id: "bear", name: "可可熊" },
    { id: "chick", name: "小黄鸡" },
  ] },
  { label: "植物", items: [
    { id: "sunflower", name: "向日葵" },
    { id: "cactus", name: "仙人掌" },
    { id: "tulip", name: "郁金香" },
    { id: "daisy", name: "小雏菊" },
    { id: "clover", name: "四叶草" },
    { id: "strawberry", name: "小草莓" },
    { id: "succulent", name: "多肉宝宝" },
    { id: "sakura", name: "樱花" },
    { id: "orange", name: "小橘子" },
  ] },
  { label: "风景", items: [
    { id: "snow-peak", name: "云间雪山" },
    { id: "sunset", name: "海上落日" },
    { id: "cottage", name: "枫林小屋" },
    { id: "rainbow", name: "雨后彩虹" },
    { id: "lighthouse", name: "海岸灯塔" },
    { id: "moonlight", name: "星月湖畔" },
    { id: "island", name: "椰风小岛" },
    { id: "balloon", name: "云上气球" },
    { id: "windmill", name: "花田风车" },
  ] },
];

// 新分类默认只供用户自选，确认适合自动分配后再加入名单。
function systemAvatarIds(groups = avatarGroups) {
  return groups
    .filter(group => ["动物", "植物", "风景"].includes(group.label))
    .flatMap(group => group.items.map(item => item.id))
    .filter(id => !/^(boy|girl)-/.test(id));
}

function defaultAvatarKey(seat) {
  return seat === 1 ? "avatars/bunny.jpg" : "avatars/cat.jpg";
}

module.exports = { avatarGroups, systemAvatarIds, defaultAvatarKey };
