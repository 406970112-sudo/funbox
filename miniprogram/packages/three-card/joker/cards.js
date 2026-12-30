const SUITS = ["♠", "♥", "♣", "♦"];
const RANKS = ["2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K", "A"];
const DECK = [];
SUITS.forEach((suit, i) => RANKS.forEach((rank, j) => {
  const value = j + 2;
  DECK.push({
    id: "SHCD"[i] + rank, suit, rank, value, red: i === 1 || i === 3,
    pips: value === 14 ? 11 : Math.min(value, 10),
  });
}));

// 分开洗牌与商店的种子。即使对手购买、刷新不同，下一幕仍从相同的牌组开场。
function shuffled(list, key) {
  let seed = 1;
  for (let i = 0; i < key.length; i++) seed = (seed * 131 + key.charCodeAt(i)) % 2147483647;
  const copy = list.slice();
  for (let i = copy.length - 1; i > 0; i--) {
    seed = ((seed || 1) * 48271) % 2147483647;
    const j = Math.floor(seed / 2147483647 * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function selection(state, ids) {
  if (state.phase !== "play" || !Array.isArray(ids) || !ids.length || ids.length > 5) return null;
  const cards = state.hand.filter(c => ids.includes(c.id));
  return cards.length === ids.length ? cards : null;
}

function draw(state, ids) {
  return {
    hand: state.hand.filter(c => !ids.includes(c.id)).concat(state.deck.slice(0, ids.length)),
    deck: state.deck.slice(ids.length),
  };
}

function validIndex(state, i) {
  return Number.isInteger(i) && i >= 0 && i < state.jokers.length;
}

function move(state, from, to) {
  if ((state.phase !== "play" && state.phase !== "shop") ||
      !validIndex(state, from) || !validIndex(state, to) || from === to) return state;
  const jokers = state.jokers.slice();
  jokers.splice(to, 0, jokers.splice(from, 1)[0]);
  return { ...state, jokers };
}

module.exports = { SUITS, DECK, shuffled, selection, draw, move, validIndex };
