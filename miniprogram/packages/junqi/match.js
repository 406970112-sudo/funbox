const rules = require("../../utils/junqi-rules");
const { encode, decode, mineFirst } = require("../../utils/junqi-replay");
const { choose } = require("./ai");
const turn = g => (1 - g.black + g.moves.length) % 2;
const canPlay = g => g.phase === "playing" && turn(g) === g.me;
const canUndo = g => g.phase === "playing" && g.moves.length > (mineFirst(g) ? 0 : 1);
const current = g => g.frames[g.frames.length - 1];
const ranks = { ...rules.rank, 军旗:0, 地雷:0, 炸弹:0 };

function localGame(form, now, previous, restart = false) {
  const { first, seconds, variant, level } = form;
  const black = restart ? previous.black : first === "random" ? Math.floor(Math.random()*2)
    : previous ? 1 - previous.black : Number(first === "host");
  const state = rules.create(variant);
  state.turn = black ? "red" : "blue";
  return {
    gameType:"junqi", mode:"ai", variant, level, seconds, first, phase:variant === "flip" ? "playing" : "deploy",
    me:0, black, round:previous ? previous.round + (restart ? 0 : 1) : 1,
    members:[{name:form.name || "我"}, {name:"小橘"}], score:previous ? [...previous.score] : [0,0],
    winner:-1, moves:[], frames:[state], elapsed:[0,0], startedAt:now,
  };
}

function validFormation(names) {
  if (!Array.isArray(names) || names.length !== 30) return false;
  const legal = names.every((name,i) => rules.isCamp(i+30) ? name === "" :
    Object.hasOwnProperty.call(ranks,name) && rules.legalSetup(name,i+30));
  return legal && names.filter(Boolean).sort().join() === rules.army.slice().sort().join();
}

function restoreStart(g, saved) {
  const board = saved.initial;
  if (!Array.isArray(board) || board.length !== 60 || !saved.variant) return false;
  const positions = board.map((p,i) => {
    if (rules.isCamp(i)) return null;
    if (!p || !["red","blue"].includes(p.side) || !Object.hasOwnProperty.call(ranks,p.name)) return null;
    return { id:i, side:p.side, name:p.name, revealed:g.variant === "open",
      hidden:g.variant === "flip" || (g.variant === "dark" && p.side === "blue") };
  });
  for (const side of ["red","blue"]) {
    const names = positions.filter(p=>p?.side===side).map(p=>p.name).sort();
    if (names.length !== 25 || names.join() !== rules.army.slice().sort().join()) return false;
  }
  if (g.variant !== "flip") {
    if (positions.some((p,i) => p && p.side !== (i < 30 ? "blue" : "red"))) return false;
    const names = positions.map(p => p?.name || "");
    if (!validFormation(names.slice(30)) || !validFormation(names.slice(0,30).reverse())) return false;
  }
  g.phase = "playing";
  g.frames[0] = { ...g.frames[0],turn:mineFirst(g) ? "red" : "blue", board:positions };
  return true;
}

function clocks(g,now) {
  const elapsed = [...g.elapsed], limit = g.seconds * 1000;
  const used = g.phase === "playing" ? Math.max(0, now - g.startedAt) : 0;
  elapsed[turn(g)] += limit ? Math.min(used,limit) : used;
  return {elapsed,remaining:Math.max(0, Math.ceil((limit-used)/1000))};
}
function charge(g,now) {
  g.elapsed = clocks(g,now).elapsed;
  g.startedAt = now;
}
function finish(g,winner,reason) {
  Object.assign(g,{phase:"result",winner,reason});
  if (winner >= 0) g.score[winner]++;
}
function expire(g,now) {
  if (g.code || g.phase !== "playing" || !g.seconds || now < g.startedAt+g.seconds*1000) return false;
  charge(g,now);
  finish(g,1-turn(g),"超时");
  return true;
}
function localAction(g,action,now,point) {
  if (g.code || g.mode !== "ai" || g.phase !== "playing" || expire(g,now)) return;
  if (action === "resign") {
    charge(g,now);
    finish(g,1,"认输");
  } else if (action === "undo" && canUndo(g)) {
    charge(g,now);
    const count = canPlay(g) ? 2 : 1;
    g.moves.splice(-count);
    g.frames.splice(-count);
  } else if (action === "move") {
    if (!Number.isInteger(point) || point < 0 || point >= 6060) return;
    const next = rules.play(current(g),decode(point,mineFirst(g)));
    if (!next) return;
    charge(g,now);
    g.frames.push(next);
    g.moves.push(point);
    if (next.winner) finish(g, {red:0,blue:1,draw:-1}[next.winner], next.reason);
  }
}
async function suggestAsync(g,level,isCurrent) {
  if (!isCurrent()) return -1;
  const move = choose(current(g), {easy:1, medium:2, hard:3}[level]);
  return move ? encode(move,mineFirst(g)) : -1;
}
const thinkDelay = g => ["lose", "win", "both"].includes(current(g).last?.kind) ? 1400 : 950;
module.exports = { thinkDelay, localGame, localAction, expire, clocks, turn, canPlay, canUndo, suggestAsync, current, validFormation, restoreStart };
