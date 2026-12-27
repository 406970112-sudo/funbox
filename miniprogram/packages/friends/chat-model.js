const { person, time } = require("./chat-common");
const { cardView } = require("../../utils/friend-cards");
const names = "笑死我了 比心 偷偷看牌 稳了 梭哈 漂亮 递茶 真的假的 震惊 心虚了 嘘 研究一下 认输 哭成河 牌烫手 拿下 晕了 求好牌 快点呀 气鼓鼓 吃瓜 等一下 略略略 等睡着 又想偷鸡 偷鸡成功 偷鸡失败 抓鸡 反偷鸡 你好 哇哦 太棒了 晚安 亲亲 喜欢 好耶 委屈".split(" ");
const stickers = names.map((name, index) => {
  const id = index + 1;
  const [src, x, y, i] = id <= 8 ? ["three-card/chat.png", 3, 3, index] : id === 9 ? ["three-card/shocked-cat.png", 1, 1, 0] :
    id <= 24 ? ["three-card/chat-faces.png", 5, 3, id - 10] : id <= 29 ? ["three-card/chat-bluff.png", 5, 1, id - 25] : ["lulu/expressions.png", 4, 2, id - 30];
  return { id: String(id), name, src, fallback: "position:absolute;top:" + Math.floor(i/x)*100/y + "%;left:" + i%x*100/x + "%;width:" + 100/x + "%;height:" + 100/y + "%", style: "width:" + x * 100 + "%;height:" + y * 100 + "%;left:-" + i % x * 100 + "%;top:-" + Math.floor(i / x) * 100 + "%" };
});
const tools = [
  { key:"image", title:"图片", art:"image" },
  { key:"meme", title:"表情包", icon:"illustrations/meme-entry.png" },
  { key:"file", title:"文件", art:"file" },
  { key:"contact", title:"好友名片", art:"card" },
  { key:"meetup", title:"邀请组局", art:"calendar" },
  { key:"game", title:"邀请对战", art:"battle" },
  { key:"poll", title:"群投票", art:"poll" },
  { key:"chain", title:"群接龙", art:"chain" },
];
const privateTools = [
  tools[0], { key:"voice", title:"语音", icon:"three-card/voice-tools.png" },
  { key:"quick", title:"快捷语", icon:"workbench/feedback.png" }, tools[1],
  tools[4], { ...tools[5], title:"好友对战" }, tools[3],
  { key:"settings", title:"聊天设置", icon:"workbench/features.png" },
];
const captionStyles = [
  { id: "", name: "黑字" }, { id: "stroke", name: "白字" },
  { id: "yellow", name: "亮黄" }, { id: "red", name: "朱红" },
];
function stickerItem(m) {
  const art = stickers[Number(m?.sticker || m?.art?.id) - 1];
  if (!art) return null;
  const caption = typeof m.caption === "string" ? m.caption : "";
  const i = caption.indexOf("\n");
  return { art, caption, captionTop: i < 0 ? "" : caption.slice(0,i), captionBottom: caption.slice(i+1),
    captionStyle: caption && captionStyles.some(s => s.id === m.captionStyle) ? m.captionStyle : "",
    captionSize: caption && m.captionSize >= 26 && m.captionSize <= 54 ? Number(m.captionSize) : 30 };
}
const savedStickers = items => Array.isArray(items) ? items.map(stickerItem).filter(Boolean) : [];
function activity(m, members, self) {
  const poll = m.kind === "poll";
  const entries = Object.entries(poll ? m.votes || {} : m.entries || {});
  const label = id => members.find(x => x.id === id)?.title || "曾经的群成员";
  const rows = poll ? m.options.map((text, i) => {
    const voters = entries.filter(([, choices]) => choices.includes(i));
    return { text, count: voters.length, who: voters.map(([id]) => label(id)).join("、"),
      percent: entries.length ? Math.round(voters.length * 100 / entries.length) : 0 };
  }) : entries.map(([id, text]) => ({ text, who: label(id) }));
  return { ...m, rows, count: entries.length, voted: !!m.votes?.[self]?.length, joined: !!m.entries?.[self] };
}
function describe(m) {
  if (m.revoked) return "消息已撤回";
  const key = { sticker: "表情", image: "图片", file: "文件", voice: "语音", poll: "投票", chain: "接龙",
    contact: "好友名片", game: "好友对战", room: "房间", meetup: "组局", meme: "表情包", recap: "回顾" }[m.kind];
  return (key ? "[" + key + "] " : "") + (m.filename || m.text || m.caption || "");
}
function view(m, ctx, prev) {
  const self = ctx.me.id, mine = m.senderId === self;
  const sender = ctx.people.find(p => p.id === m.senderId) || person(m.sender || { name: "群成员" });
  const base = { id: m.id, key: String(m.id || m.clientId), mine, sender, time: !prev || m.createdAt - prev.createdAt > 300000 ? time(m.createdAt) : "" };
  if (m.revoked) return { ...base, revoked: true, restore: mine && !!ctx.originals[m.id] };
  const ref = m.replyId && ctx.messages.find(x => x.id === m.replyId);
  const row = { ...base, ...m, sender, summary: describe(m), stamp: time(m.createdAt), quoted: ref && !ref.revoked ? describe(ref) : "",
    selected: ctx.selected.includes(m.id), media: m.path || ctx.files[m.mediaId] || "" };
  if (m.kind === "poll" || m.kind === "chain") return activity(row, ctx.people, self);
  if (m.kind === "sticker") Object.assign(row, stickerItem(m));
  if (["meetup","room","game","meme","recap"].includes(m.kind)) row.card = cardView(m);
  return row;
}
function merge(old, fresh, older = false) {
  if (!fresh.length) return older ? old : [];
  const ids = new Set(fresh.map(m => m.id));
  const keep = old.filter(m => !ids.has(m.id) && (older || m.id < fresh[0].id));
  return [...keep, ...fresh].sort((a, b) => a.id - b.id);
}
module.exports = { stickers, tools, privateTools, activity, describe, view, merge, stickerItem, savedStickers, captionStyles };
