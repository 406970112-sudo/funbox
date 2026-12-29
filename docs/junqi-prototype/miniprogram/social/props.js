const { loadAsset } = require("../utils/online-assets");
const ids = "tomato cappuccino rose egg splash bomb cheers chicken catch tea hurry heart".split(" ");
const names = "砸番茄 倒卡布奇诺 献玫瑰 扔鸡蛋 泼冷水 小炸弹 干杯碰杯 抓小鸡 抓鸡 递茶 催一下 比心".split(" ");
const captions = ["向#砸了个番茄", "给#倒了杯卡布奇诺", "给#送了束玫瑰", "向#扔了个鸡蛋", "给#泼了盆冷水", "向#扔了颗小炸弹", "和#碰了个杯", "抓住了#的小鸡", "抓到了#的小鸡", "给#递了一杯茶", "催了催#", "向#比心"];
const brief = "番茄 咖啡 玫瑰 鸡蛋 冷水 炸弹 干杯 小鸡 抓鸡 递茶 催促 比心".split(" ");
const responses = ["接住这颗番茄！","给大佬倒杯卡布奇诺","送你一束玫瑰","送你一个荷包蛋！","给你降降温","嘭！","干杯！","偷鸡被抓住了！","抓到你的小鸡了","给高手敬杯茶","快点呀","给你一颗心"];
const stickers = [28, 7, 19, 2];
const { extra, recipes } = require("./prop-catalog");
const tags = "搞怪 友好 友好 搞怪 搞怪 搞怪 友好 搞怪 搞怪 友好 搞怪 友好".split(" ");
for (const [id, name, tag] of extra) {
  ids.push(id);
  names.push(name);
  brief.push(name.length > 4 ? name.slice(-3) : name);
  tags.push(tag);
}
const atlas = n => n >= 60 ? "atlas-" + "efg"[Math.floor((n-60)/12)] :
  n < 48 ? "atlas-" + "abcd"[Math.floor(n/12)] : n < 56 ? "props-icons" : "friends";
function caption(id, name) {
  const n = ids.indexOf(id);
  return (captions[n] || (n >= 12 ? "对#使用了「" + names[n] + "」" : "与#互动")).replace("#", () => name || "牌友");
}
function item(id) {
  const n = ids.indexOf(id);
  if (n < 0) return { id, n };
  // 旧图集尾部的七格用于动画，首批八款和四张聊天贴纸占用 48 到 59。
  const art = n < 12 ? 48+n : n < 53 ? n-12 : 60+(n-53);
  const sticker = stickers[n-8] || 0;
  const cell = sticker ? (n-8)*4+(n===8?1:2) : n < 8 ? n : art%12;
  const x = cell%4, y = Math.floor(cell/4), rows = sticker ? 4 : n < 8 ? 2 : 3;
  return { id, name:names[n], brief:brief[n], line:responses[n]||extra[n-12]?.[3], tag:tags[n], n, art, sticker, label:"免费", src:atlas(art),
    context:extra[n-12]?.[4] || "", pos:"left:"+(-100*x)+"%;top:"+(-100*y)+"%;height:"+rows*100+"%;",
    fallback:"left:"+x*25+"%;top:"+(100*y/rows)+"%;height:"+(100/rows)+"%;" };
}
function recipeFor(r,board) {
  return board && r.from==="tea" ? {...r,from:"gongfu"} : r;
}
// 雨伞、碰杯分别能回敬两种首件。旧服务端只支持前八组，无首件字段时兼容其回执。
function combinations(list, board, game) {
  const byID = new Map(list.map(p => [p.id, p]));
  // 棋局没有聊天贴纸，只在玫瑰回敬中允许免费比心。
  if (board) byID.set("heart",item("heart"));
  const order = game==="threeCard" || game==="gomoku" ? recipes : recipes.slice(8).concat(recipes.slice(0,8));
  return order.map(r=>recipeFor(r,board))
    .filter(r=>byID.has(r.from) && byID.has(r.to))
    .map(r=>({ ...r, first:byID.get(r.from), counter:byID.get(r.to) }));
}
function soundFor(p) {
  if (p.sticker) return ["chicken","cappuccino","cheers","rose"][p.n-8];
  if (p.art<60) return p.id;
  if (p.id==="hotpot" || p.id==="tap") return "cheers";
  return ["buoy","basin","wash","extinguisher"].includes(p.id) ? "splash" : "throw";
}
class PropAudio {
  async play(id, gain) {
    if (!wx.createInnerAudioContext || !gain()) return;
    if (id !== "throw" && !ids.slice(0,8).includes(id)) return;
    const seq = this.seq = (this.seq || 0) + 1;
    try {
      const path = await loadAsset("table-props/sfx-" + id + ".mp3");
      if (!path || seq !== this.seq || !gain()) return;
      const player = this.player || (this.player = wx.createInnerAudioContext());
      player.stop();
      player.volume = gain();
      player.src = path;
      player.play();
    } catch (_) { /* Media is optional on a cold start. */ }
  }
  stop() { this.seq = (this.seq || 0) + 1; this.player?.stop(); }
  destroy() { this.stop(); this.player?.destroy(); this.player = null; }
}
module.exports = { ids, atlas, recipes, item, caption, combinations, soundFor, PropAudio };
