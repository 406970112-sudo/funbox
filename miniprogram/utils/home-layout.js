// A saved layout contains only active IDs in reading order. Keep the other
// positions in the editor so switching 4 → 2 → 4 doesn't lose either strip.
const POSITIONS = ["上方", "中左", "中右", "下方"];
const SHAPES = [[], [3], [1, 2], [1, 2, 3], [0, 1, 2, 3]];
const DEFAULT_HOME_PINNED = ["threeCard", "gomoku", "xiangqi", "holidays"];
const HOME_PINNED_KEY = "funbox.home.pinned.v1";

function card(id, title, icon, mark, lines, caption, action, wideTitle = title) {
  return { id, title, icon, mark, lines, caption, action, wideTitle,
    featureId: id.replace(/[A-Z]/g, c => "-" + c.toLowerCase()) };
}

const battles = [
  card("threeCard", "炸金花对战", "points/battle-cards.png", "金", ["3～8 人", "好友联机"], "3～8 人联机 · 系统发牌", "去对战", "炸金花 · 在线对战"),
  card("holdem", "德州扑克", "points/holdem.png", "德", ["2～6 人", "好友联机"], "2～6 人联机 · 邀请微信好友", "开房", "德州扑克 · 好友对战"),
  card("sichuan", "四川麻将", "sichuan/entry.png", "麻", ["4 人联机", "血战到底"], "4 人联机 · 血战到底", "开房", "四川麻将 · 好友对战"),
  card("sangong", "比三公", "three-card/pot.png", "三", ["3～8 人", "333 最大"], "3～8 人联机 · 333 最大", "开房", "比三公 · 好友对战"),
  card("joker", "小丑牌", "three-card/joker-entry.png", "牌", ["单人闯关", "好友同牌"], "单人闯关 · 好友同牌挑战", "进入", "小丑牌 · 同牌挑战"),
  card("gomoku", "五子棋对战", "points/gomoku.png", "五", ["好友联机", "人机练习"], "好友联机 · 人机练习", "去对战"),
  card("xiangqi", "中国象棋", "points/xiangqi.png", "帅", ["好友联机", "人机练习"], "好友联机 · 人机练习", "去对战"),
  card("junqi", "军棋对战", "", "军", ["好友联机", "人机练习"], "好友联机 · 人机练习", "去对战"),
  card("zombie", "僵尸大作战", "zombie/entry.png", "战", ["好友组队", "单人出击"], "单人出击 · 和好友组队打僵尸", "出击"),
].map(item => ({ ...item, battle: true }));
const tools = [
  card("notebook", "笔记本", "illustrations/notebook-entry.png", "记", ["想法、清单", "和灵感"], "记录想法、清单和灵感", "写笔记"),
  card("memes", "表情包", "illustrations/meme-entry.png", "笑", ["分类搜图 ·", "热门排行"], "分类搜图 · 热门排行", "去看看"),
  card("meetups", "好友组局", "illustrations/meetup-entry.png", "约", ["发起邀约", "报名候补"], "约时间、定地点，发群里报名", "＋ 发起"),
  card("giftLedger", "人情簿", "illustrations/gift-ledger-entry.png", "礼", ["收礼送礼", "往来可查"], "收礼送礼 · 往来可查", "记一笔"),
  card("holidays", "节假日倒计时", "illustrations/holiday-calendar.png", "休", ["放假安排", "调休提醒"], "查看全年放假与调休安排", "查看"),
  card("party", "聚会决定器", "illustrations/party-entry.png", "骰", ["摇骰 · 转盘", "抽签定庄"], "摇骰子 · 大转盘 · 抽签定庄", "试一试"),
  card("fishing", "悠闲钓鱼", "fishing/entry.png", "钓", ["六个钓场", "收集图鉴"], "探索六个钓场 · 收集鱼类图鉴", "去钓鱼"),
  card("paws", "喵喵下楼", "paws/entry.png", "喵", ["十个场景", "挑战百层"], "陪小猫下楼 · 挑战第 100 层", "去挑战"),
  card("panda", "熊猫咚咚", "panda/entry.png", "熊", ["滑下竹子", "撞飞瓢虫"], "滑下竹子 · 撞飞瓢虫", "去挑战"),
  card("hotstreet", "热斗街区", "hotstreet/entry.png", "斗", ["16 位选手", "横屏格斗"], "16 位选手 · 横屏格斗", "去对战"),
  card("listening", "听书", "illustrations/listening-entry.png", "听", ["小说", "评书"], "小说与评书", "去听书"),
  card("website", "更多功能", "brand/funbox-logo.png", "盒", ["访问", "xwhub.cn"], "访问 xwhub.cn", "复制网址"),
];
const CARDS = [...battles, ...tools];
const HOME_PINNABLE_IDS = CARDS.map(item => item.id);
const byId = new Map(CARDS.map(item => [item.id, item]));
const byFeature = new Map(CARDS.map(item => [item.featureId, item.id]));

function normalizePinnedIds(ids) {
  if (!Array.isArray(ids)) return [];
  return [...new Set(ids.filter(id => byId.has(id)))].slice(0, 4);
}

function serverIds(layout) {
  const raw = layout?.ids;
  if (!Array.isArray(raw)) return [...DEFAULT_HOME_PINNED];
  const ids = normalizePinnedIds(raw.map(id => byFeature.get(id)));
  return ids.length && ids.length === raw.length ? ids : [...DEFAULT_HOME_PINNED];
}

function getHomePinnedTools() {
  try {
    return normalizePinnedIds(wx.getStorageSync(HOME_PINNED_KEY));
  } catch {
    return [];
  }
}

function saveHomePinnedTools(ids) {
  const next = normalizePinnedIds(ids);
  if (!next.length) return false;
  try {
    wx.setStorageSync(HOME_PINNED_KEY, next);
    return next;
  } catch {
    return false;
  }
}

function resetHomePinnedTools() {
  try {
    if (wx.removeStorageSync) wx.removeStorageSync(HOME_PINNED_KEY);
    else wx.setStorageSync(HOME_PINNED_KEY, []);
    return [];
  } catch {
    return false;
  }
}

function resolveHomeToolStatus(id, home = {}, discover = {}) {
  const status = id === "giftLedger" ? discover.giftLedger : home[id];
  return status === "visible" || status === "maintenance" ? status : "hidden";
}

// Leave surviving cards in their original positions wherever the new shape permits.
function reflow(ids, keep) {
  const positions = SHAPES[ids.length];
  const retained = ids.filter(keep);
  const next = SHAPES[retained.length];
  const displaced = retained.filter(id => !next.includes(positions[ids.indexOf(id)]));
  return next.map(p => {
    const id = ids[positions.indexOf(p)];
    return retained.includes(id) ? id : displaced.shift();
  });
}

function positioned(ids) {
  return ids.map((id, index) => {
    const slot = SHAPES[ids.length][index];
    return { ...byId.get(id), slot, position: POSITIONS[slot], wide: slot === 0 || slot === 3 };
  });
}

// 喜羊迎春的半宽卡将第二行说明改成标签。保留原字段，切换主题无需重新加载入口。
function newYearHalfCopy({ id, title, lines, caption, action }) {
  switch (id) {
    case "threeCard": return { title: "炸金花", line: lines[0] + "联机", tag: "在线对战" };
    case "holdem": return { title, line: lines[0] + "联机", tag: "好友对战" };
    case "sichuan": return { title, line: caption, tag: "好友对战" };
    case "sangong": return { title, line: lines.join(" · "), tag: "好友对战" };
    case "joker": return { title, line: lines.join(" · "), tag: "同牌挑战" };
    case "memes": return { title, line: "分类搜图", tag: lines[1] };
    case "notebook": return { title, line: lines.join(""), tag: action };
    default: return { title, line: lines[0], tag: lines[1] };
  }
}

function resolveHomePinnedCards(ids, home, discover) {
  const status = id => resolveHomeToolStatus(id, home, discover);
  return positioned(reflow(normalizePinnedIds(ids), id => status(id) !== "hidden"))
    .map(item => ({
      ...item, status: status(item.id),
      ...(!item.wide && { newYear: newYearHalfCopy(item) }),
    }));
}

function makeEditor(ids, allowed = HOME_PINNABLE_IDS) {
  const active = normalizePinnedIds(ids).filter(id => allowed.includes(id));
  if (!active.length && allowed.length) active.push(allowed[0]);
  const slots = ["", "", "", ""];
  active.forEach((id, index) => { slots[SHAPES[active.length][index]] = id; });
  return editorView(slots, active.length, SHAPES[active.length][0], allowed);
}

function editorView(slots, count, selected, allowed, group) {
  const ids = SHAPES[count].map(p => slots[p]);
  const items = positioned(ids);
  const current = byId.get(slots[selected]);
  const tab = group || (current?.battle ? "games" : "tools");
  const choices = (tab === "games" ? battles : tools).filter(item => allowed.includes(item.id)).map(item => ({
    ...item, position: items.find(slot => slot.id === item.id)?.position || "",
  }));
  return { slots, count, ids, items, selected, allowed, group: tab, choices,
    selection: POSITIONS[selected] || "", current: current?.id || "",
    sizes: [1, 2, 3, 4].filter(n => n <= allowed.length).map(n => ({ n, shape: SHAPES[n] })),
  };
}

function updateEditor(editor, action, value) {
  const { allowed } = editor;
  let { count, selected, group } = editor;
  const slots = [...editor.slots];
  const used = SHAPES[count];
  if (action === "count") {
    const next = Number(value);
    if (!SHAPES[next]?.length || next > allowed.length) return editor;
    count = next;
    const target = SHAPES[count];
    if (!target.includes(selected)) selected = target[0];
    for (const slot of target) {
      if (slots[slot]) continue;
      // Prefer the last value for this position. With few eligible tools an
      // inactive slot may have to yield its card to an active one.
      const id = DEFAULT_HOME_PINNED[slot];
      slots[slot] = allowed.includes(id) && !slots.includes(id) ? id : allowed.find(key => !slots.includes(key));
      if (!slots[slot]) {
        const old = slots.findIndex((key, p) => key && !target.includes(p));
        slots[slot] = slots[old];
        slots[old] = "";
      }
    }
    group = "";
  } else if (action === "slot" && used.includes(Number(value))) {
    selected = Number(value);
    group = "";
  } else if (action === "group" && ["games", "tools"].includes(value)) {
    group = value;
  } else if (action === "pick" && allowed.includes(value)) {
    const other = slots.indexOf(value);
    if (other >= 0) slots[other] = slots[selected];
    slots[selected] = value;
  } else if (action === "remove" && count > 1) {
    const remaining = reflow(editor.ids, id => id !== slots[selected]);
    const next = SHAPES[--count];
    remaining.forEach((id, index) => {
      const old = slots.indexOf(id);
      slots[old] = slots[next[index]];
      slots[next[index]] = id;
    });
    if (!next.includes(selected)) selected = next[0];
    group = "";
  } else return editor;
  return editorView(slots, count, selected, allowed, group);
}

module.exports = {
  CARDS, HOME_PINNABLE_IDS, DEFAULT_HOME_PINNED, serverIds, positioned, makeEditor, updateEditor,
  getHomePinnedTools, saveHomePinnedTools, resetHomePinnedTools, resolveHomeToolStatus, resolveHomePinnedCards,
};
