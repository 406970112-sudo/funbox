// 演示专用传输层。页面仍然调用原来的 api.js，收到与 BattleView 相同的座位视图。
const hand = require("../zhajinhua-game-v3/hand");
const cards = require("../zhajinhua-game-v1/engine");
const ledger = require("../zhajinhua-game-v3/ledger");
const poster = require("../zhajinhua-game-v3/poster");

const names = ["小北", "小芸", "阿哲", "小满", "小宇", "安安", "团子", "橘子", "七七"];
const sample = { title: "周末好友局", code: "683291", password: "666666", limit: 6, cap: 10 };
const copy = (obj) => JSON.parse(JSON.stringify(obj));
const check = (ok, code = "invalid_state") => {
  if (!ok) throw Object.assign(Error(code), { code: "score_" + code });
};
function validName(room, name, except = -1) {
  check(name && name.trim() && Array.from(name).length <= 32, "invalid_input");
  check(
    room.members.every((p, i) => i === except || p.name !== name),
    "nickname_conflict",
  );
}
function add(room, name, ready = false) {
  check(!room.final && !room.game);
  check(room.members.length < room.limit, "room_full");
  validName(room, name);
  let avatar = 0;
  while (room.members.some((m) => m.avatar === avatar)) avatar++;
  room.members.push({ id: ++room.counter, pid: room.counter, name, avatar, ready });
  room.version++;
  return room.members.length - 1;
}
function friend(room, ready) {
  return add(
    room,
    names.find((name) => !room.members.some((p) => p.name === name)),
    ready,
  );
}
function make(options, name) {
  const { title, password, code, limit, cap } = options;
  const invite = Array.from({ length: 22 }, () => Math.floor(Math.random() * 36).toString(36)).join("");
  const r = { title, password, code, limit, cap, invite, counter: 0, me: 0, members: [], records: [], version: 0 };
  add(r, name, true);
  return r;
}
function makeInvited() {
  const r = make(sample, "小芸");
  add(r, "阿哲", true);
  // 留出 0 号头像给演示账号「小北」。
  r.members[0].avatar = 1;
  r.members[1].avatar = 2;
  return r;
}
function deal(r, now) {
  const last = r.records[r.records.length - 1];
  const seats = last && last.players;
  let first = 0;
  if (last) {
    for (let i = 1; i <= seats.length; i++) {
      const next = seats[(last.winners[0] + i) % seats.length];
      first = r.members.findIndex((m) => m.id === next.id);
      if (first >= 0) break;
    }
  }
  r.rematch = null;
  r.game = hand.begin(r.records.length + 1, Math.random, r.members, r.cap, now, Math.max(0, first));
  const g = r.game;
  g.events = [
    {
      kind: "deal",
      round: 1,
      seat: g.turn,
      target: -1,
      at: now,
      pot: g.pot,
      text: "每人投入 1 分，" + g.players[g.turn].name + " 先行动",
    },
  ];
}
function projectHand(r, viewer) {
  const g = r.game;
  const players = g.players.map((p, i) => {
    const show = (viewer === i && p.seen) || (g.result && (viewer === i || !p.out));
    return {
      ...r.members[i],
      seen: p.seen,
      eligible: p.blindFirst,
      out: p.out,
      last: p.last,
      paid: p.paid,
      share: p.share,
      bonus: p.bonus,
      net: p.share - p.paid + p.bonus,
      won: !!g.result?.winners.includes(i),
      ...(show ? { cards: p.cards, kind: cards.evaluate(p.cards).type } : {}),
    };
  });
  return {
    number: g.number,
    round: g.round,
    deadline: g.deadline || 0,
    turn: g.turn,
    starter: g.starter,
    players,
    events: g.events,
    level: g.level,
    pot: g.result?.amount ?? g.pot,
    winners: g.result?.winners,
    reason: g.result?.reason || "",
    choosing: g.phase === "choosing",
    proposed: g.proposed,
    vote: g.vote,
  };
}
function view(r, now) {
  const { title, code, limit, cap, version, members, me, records, rematch, final } = r;
  return copy({
    title,
    code,
    limit,
    cap,
    version,
    members,
    me,
    records,
    rematch,
    final,
    now,
    invite: !me && !final ? r.invite : "",
    hand: r.game && projectHand(r, me),
    chatEnabled: !!r.game,
    voiceEpoch: r.voiceEpoch || 0,
  });
}
function move(r, seat, c, now) {
  const g = r.game;
  check(g && !g.result);
  const before = g.events.length;
  const choosing = g.phase === "choosing";
  if (c.action === "expire") {
    check(hand.expire(g, now));
  } else {
    if (g.vote) check(c.poll === g.vote.id, "version_conflict");
    if (c.action === "compare" && !choosing) {
      const other = g.players[c.target];
      check(Number.isInteger(c.target) && other && c.target !== seat && !other.out);
      check(hand.act(g, seat, "startDuel", undefined, now));
      check(hand.act(g, seat, "compare", c.target, now));
    } else {
      check(hand.act(g, seat, c.action, c.price ?? c.target ?? c.yes, now));
    }
    if (g.vote) {
      if (!g.vote.id) g.vote.id = r.version + 1;
      g.vote.no = -1;
    }
  }
  const events = g.events.splice(before);
  for (const e of events) {
    let kind = e.type || c.action;
    if (kind === "cancelDuel") kind = "cancel";
    if (kind === "rejected") kind = c.action === "expire" ? "pollTimeout" : "resume";
    if (kind === "timeout" && choosing) kind = "choiceTimeout";
    const event = {
      at: now,
      round: e.round,
      text: e.text,
      kind,
      pot: e.pot,
      seat: e.receiver ?? e.winner ?? e.from ?? seat,
      target: e.loser ?? e.to ?? -1,
      amount: e.price ?? e.total ?? 0,
      bonus: e.kind || "",
    };
    g.events.push(event);
    if (kind === "bonus") {
      for (const t of g.transfers.filter((t) => t.to === e.receiver)) {
        g.events.push({
          ...event,
          kind: "transfer",
          text:
            g.players[t.from].name + " → " + g.players[t.to].name + " · " + t.kind + "喜钱 " + t.amount + " 分",
        });
      }
    }
  }
  if (g.result) {
    const record = projectHand(r, -1);
    record.players.forEach((p) => {
      delete p.cards;
      delete p.kind;
    });
    r.records.push(record);
  }
}
function settle(r, cents, now) {
  check(r.records.length > 0 && Number.isInteger(cents) && cents >= 1 && cents <= 1000000, "invalid_input");
  const final = ledger.calculate(
    r.records.map((h) => ({ players: h.players.map((p) => ({ ...p, base: p.net - p.bonus })) })),
    String(cents / 100),
  );
  final.rows.forEach((p) => {
    p.id = p.pid;
  });
  const transfers = poster.prepare({ title: r.title, records: r.records, final }).settlementTransfers || [];
  const id = (name) => String(final.rows.find((p) => p.name === name).pid);
  final.transfers = transfers.map((t) => ({
    fromParticipantId: id(t.fromName),
    toParticipantId: id(t.toName),
    amountCents: Math.round(parseFloat(t.amountText) * 100),
  }));
  r.final = { ...final, settledAt: now, excluded: r.game && !r.game.result ? r.game.number : 0 };
  r.rematch = r.game = null;
}
function returnToLobby(r) {
  r.rematch = r.game = null;
  r.messages = [];
  r.voiceEpoch = r.version + 1;
  r.members.forEach((m, i) => {
    m.ready = !i;
  });
}
function apply(r, seat, c, now) {
  check(!r.final);
  if (["start", "rematch", "settle", "return", "close"].includes(c.action)) check(seat === 0, "action_forbidden");
  const member = r.members[seat];
  switch (c.action) {
    case "rename":
      check(!r.game && !r.records.length);
      validName(r, c.name, seat);
      member.name = c.name;
      break;
    case "ready":
      check(!r.game && seat > 0);
      member.ready = c.yes;
      break;
    case "leave":
      check(seat > 0);
      if (c.poll) {
        check(r.game?.result && r.rematch?.id === c.poll && r.rematch.no < 0 && !r.rematch.yes.includes(seat), "version_conflict");
        returnToLobby(r);
      } else check(!r.game);
      r.members.splice(seat, 1);
      break;
    case "close":
      check(!r.records.length);
      r.closed = true;
      break;
    case "start":
      check(!r.game && r.members.length >= 3 && r.members.every((m) => m.ready));
      deal(r, now);
      break;
    case "rematch":
      check(r.game?.result && (!r.rematch || r.rematch.no >= 0));
      r.rematch = { id: r.version + 1, yes: [0], no: -1 };
      break;
    case "respond":
      check(r.rematch && r.rematch.id === c.poll && r.rematch.no < 0 && !r.rematch.yes.includes(seat));
      if (!c.yes) r.rematch.no = seat;
      else if (r.rematch.yes.push(seat) === r.members.length) deal(r, now);
      break;
    case "return":
      check(r.game?.result);
      returnToLobby(r);
      break;
    case "settle":
      settle(r, c.cents, now);
      break;
    default:
      move(r, seat, c, now);
  }
  r.version++;
}

// 同一份模拟数据供开发者工具与网页使用。每次只推进一次行动，等页面播报后继续。
function createDemo(clock = Date.now) {
  let current,
    listener,
    auto = true,
    timer,
    joiningByInvite = false;
  let invited = makeInvited();
  const now = () => clock();
  function schedule() {
    clearTimeout(timer);
    const r = current;
    if (!auto || !listener || !r || r.final) return;
    const g = r.game;
    const poll = g?.vote || r.rematch;
    let run,
      delay = 1300;
    const act = (i, action, fields = {}) => apply(r, i, { action, ...fields }, now());
    if (!g) {
      const other = r.members.findIndex((p, i) => i !== r.me && !p.ready);
      if (r.members.length < 3) run = () => friend(r, false);
      else if (other >= 0) run = () => act(other, "ready", { yes: true });
      else if (r.me && r.members[r.me].ready) {
        delay = 2200;
        run = () => act(0, "start");
      } else if (!r.me && !r.records.length && r.members.length < r.limit) {
        delay = r.members.length === 3 ? 6500 : 2400;
        run = () => friend(r, false);
      }
    } else if (poll && poll.no < 0) {
      const seat = r.members.findIndex(
        (m, i) => i !== r.me && !poll.yes.includes(i) && (!g.vote || !g.players[i].out),
      );
      if (seat >= 0) run = () => act(seat, g.vote ? "vote" : "respond", { yes: true, poll: poll.id });
    } else if (g.result && r.me && !poll) {
      delay = 9000;
      run = () => act(0, "rematch");
    } else if (g.result && r.me && poll?.no >= 0) {
      delay = 3200;
      run = () => act(0, "settle", { cents: 100 });
    } else if (!g.result && g.turn !== r.me) {
      const i = g.turn;
      if (g.events.length === 1) delay = 2600;
      run = () => {
        if (g.phase === "choosing") {
          const target = cards.active(g).find((p) => p.id !== i);
          act(i, "compare", { target: target.id });
        } else if (g.players[r.me].out && g.round >= 2) act(i, "fold");
        else if (g.round >= 3) act(i, hand.canPropose(g) ? "propose" : "startDuel");
        else if (g.round === 2 && !g.players[i].seen && i === 1) act(i, "look");
        else act(i, "call");
      };
    }
    if (run)
      timer = setTimeout(() => {
        if (r !== current || !listener || !auto) return;
        if (g && !g.result && g.deadline <= now()) apply(r, g.turn, { action: "expire" }, now());
        else run();
        notify();
      }, delay);
  }
  function notify() {
    if (listener && current) listener(current.version);
    schedule();
  }
  function chat(r, seat, c) {
    check(r.game && r.members[seat] && !r.closed);
    const rows = r.messages || (r.messages = []);
    const id = (rows.length ? rows[rows.length - 1].id : 0) + 1;
    rows.push({ id, seat, text: c.text, sticker: c.sticker, at: now() });
    if (rows.length > 60) rows.shift();
    if (seat !== r.me && listener) listener(r.version, id);
    return { messages: copy(rows.filter(m => m.id > (c.chatAfter || 0))) };
  }
  function send(c) {
    const time = now();
    if (c.action === "guest") return { key: "local-demo" };
    if (c.action === "qr") return {}; // 走小程序本身的本地二维码兜底。
    if (c.action === "create") {
      joiningByInvite = false;
      current = make({ ...c, code: String(100000 + Math.floor(Math.random() * 500000)) }, c.name);
    } else if (c.action === "join") {
      const room = [current, invited].find(
        (t) => t && !t.closed && !t.final && (c.invite ? c.invite === t.invite : c.code === t.code),
      );
      check(room, "not_found");
      check(c.invite || c.password === room.password, "room_password_invalid");
      if (room === current && !(joiningByInvite && c.invite)) return view(room, time);
      room.me = add(room, c.name || "小北");
      current = room;
      if (room === invited) {
        invited = makeInvited();
      }
      joiningByInvite = false;
    } else {
      const r = current;
      check(
        r && (c.code === r.code || (c.invite && c.invite === r.invite)),
        c.invite ? "action_forbidden" : "not_found",
      );
      if (c.action === "chat") return chat(r, r.me, c);
      if (r.game && !r.game.result && r.game.deadline <= time) {
        apply(r, r.game.turn, { action: "expire" }, time);
        notify();
      }
      if (c.action !== "sync") {
        check(r.version === c.version || (c.action === "leave" && c.poll), "version_conflict");
        apply(r, r.me, c, time);
        if (["leave", "close"].includes(c.action)) {
          current = null;
          clearTimeout(timer);
          return { left: true };
        }
      }
    }
    if (c.action !== "sync") schedule();
    const snapshot = view(current, time);
    if (current.game && c.action === "sync" && c.chatAfter != null) {
      snapshot.messages = copy((current.messages || []).filter(m => m.id > c.chatAfter));
    }
    return snapshot;
  }
  function watch({ roomId, onStatus, onInvalidate }) {
    if (current?.code !== roomId) return () => {};
    listener = onInvalidate;
    onStatus("online");
    schedule();
    return () => {
      listener = null;
      clearTimeout(timer);
    };
  }
  return {
    send,
    watch,
    get room() {
      return current;
    },
    get sample() {
      return invited;
    },
    automatic(value) {
      auto = value;
      schedule();
    },
    inviteGuest() {
      joiningByInvite = true;
    },
    addFriend() {
      friend(current, false);
      notify();
    },
    choose(i) {
      current.me = i;
      schedule();
      return view(current, now());
    },
    step(i, command) {
      if (command.action === "chat") return chat(current, i, command);
      apply(current, i, command, now());
      notify();
    },
  };
}
module.exports = { createDemo };
