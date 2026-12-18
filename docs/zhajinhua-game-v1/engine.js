// 纯规则模块。座位按顺时针从本人起算，牌面用 0..51 表示。
const ThreeCard = (() => {
  const names = ['我', '小兔', '阿柴', '胖达'];
  const avatars = ['cat', 'rabbit', 'shiba', 'panda'];
  const defaultSeats = names.map((name, id) => ({ name, avatar: avatars[id] }));
  const kinds = ['单张', '对子', '顺子', '金花', '顺金', '豹子'];
  const levels = [1, 2, 3, 4];
  const rounds = 5;
  const rank = card => card % 13 + 2;
  const suit = card => Math.floor(card / 13);
  const label = card => ['2','3','4','5','6','7','8','9','10','J','Q','K','A'][card % 13];
  const symbol = card => ['♠','♥','♣','♦'][suit(card)];

  function evaluate(cards) {
    const [a, b, c] = cards.map(rank).sort((x, y) => y - x);
    const flush = cards.every(card => suit(card) === suit(cards[0]));
    const high = a === 14 && b === 3 && c === 2 ? 3 : a === b + 1 && b === c + 1 ? a : 0;
    let key;
    if (a === c) key = [5, a];
    else if (high && flush) key = [4, high];
    else if (flush) key = [3, a, b, c];
    else if (high) key = [2, high];
    else if (a === b) key = [1, a, c];
    else if (b === c) key = [1, b, a];
    else key = [0, a, b, c];
    return { key, type: kinds[key[0]] };
  }

  function compare(cards, other) {
    const left = evaluate(cards).key;
    const right = evaluate(other).key;
    for (let i = 0; i < left.length; i++) {
      if (left[i] !== right[i]) return left[i] - right[i];
    }
    return 0;
  }

  function deal(number = 1, random = Math.random, seats = defaultSeats) {
    if (!Array.isArray(seats) || seats.length < 2 || seats.length > 8) {
      throw new RangeError('仅支持 2 到 8 人');
    }
    const deck = Array.from({ length: 52 }, (_, i) => i);
    for (let i = 51; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [deck[i], deck[j]] = [deck[j], deck[i]];
    }
    return {
      number, round: 1, turn: 0, level: 1, pot: seats.length, result: null,
      players: seats.map(({ name, avatar }, id) => ({
        id, name, avatar, cards: deck.splice(0, 3), seen: false,
        paid: 1, balance: 99, out: '', last: ''
      })),
      events: [{ round: 1, text: '每人投入 1 分，发牌完成', pot: seats.length }]
    };
  }

  const active = game => game.players.filter(p => !p.out);
  const cost = (game, level = game.level) => level * (game.players[game.turn].seen ? 2 : 1);
  function log(game, text) {
    game.events.push({ round: game.round, text, pot: game.pot });
  }

  function finish(game) {
    const players = active(game);
    let winners = [players[0]];
    for (const p of players.slice(1)) {
      const diff = compare(p.cards, winners[0].cards);
      if (diff > 0) winners = [p];
      else if (diff === 0) winners.push(p);
    }
    const amount = game.pot;
    winners.forEach((p, i) => {
      p.balance += Math.floor(amount / winners.length) + Number(i < amount % winners.length);
    });
    game.result = {
      amount, winners: winners.map(p => p.id),
      reason: players.length === 1 ? '其余玩家已出局' : '第 5 轮结束，自动开牌'
    };
    log(game, game.result.reason + '，' + winners.map(p => p.name).join('、') +
      (winners.length > 1 ? '平分底池' : '赢得底池'));
    game.turn = -1;
    game.pot = 0;
  }

  function advance(game) {
    const remaining = active(game);
    if (remaining.length === 1) return finish(game);
    const next = remaining.find(p => p.id > game.turn);
    if (!next && game.round === rounds) return finish(game);
    if (!next) game.round++;
    game.turn = (next || remaining[0]).id;
  }

  // 非法命令不产生副作用，合法命令原地更新当前练习局。
  function act(game, actor, action, value) {
    if (game.result || actor !== game.turn) return false;
    const p = game.players[actor];
    if (action === 'look') {
      if (p.seen) return false;
      p.seen = true;
      p.last = '已看牌';
      log(game, p.name + '看牌');
      return true;
    }
    if (action === 'fold') {
      p.out = '弃牌';
      log(game, p.name + '弃牌');
    } else {
      if (!['call', 'raise', 'compare'].includes(action)) return false;
      const target = game.players[value];
      if (action === 'compare' && (!Number.isInteger(value) || !target || target.out || p === target)) return false;
      if (action === 'raise' && (!levels.includes(value) || value <= game.level)) return false;
      const level = action === 'raise' ? value : game.level;
      const price = cost(game, level) * (action === 'compare' ? 2 : 1);
      if (price > p.balance) return false;
      game.level = level;
      p.balance -= price;
      p.paid += price;
      game.pot += price;
      if (action === 'compare') {
        const diff = compare(p.cards, target.cards);
        const loser = diff > 0 ? target : p;
        loser.out = '比牌出局';
        p.last = '比牌胜';
        if (diff <= 0) target.last = '比牌胜';
        log(game, p.name + '与' + target.name + '比牌 −' + price +
          (diff === 0 ? '，同牌发起方负' : '') + '，' + loser.name + '出局');
      } else {
        p.last = (action === 'raise' ? '加注 ' : '跟注 ') + price;
        log(game, p.name + (p.seen ? '看牌后' : '闷牌') + p.last);
      }
    }
    advance(game);
    return true;
  }

  // 仅依据自己已经看过的手牌及公开状态决策。
  function decide(game, random = Math.random) {
    const p = game.players[game.turn];
    if (!p.seen && (game.round >= 2 || random() < 0.45)) return ['look'];
    const weak = p.seen && evaluate(p.cards).key[0] === 0;
    if (weak && random() < (game.round === 1 ? 0.12 : 0.32)) return ['fold'];
    const others = active(game).filter(other => other !== p);
    if (game.round >= 2 && random() < (weak ? 0.13 : 0.41)) {
      return ['compare', others[Math.floor(random() * others.length)].id];
    }
    if (game.level < 4 && random() < (weak ? 0.06 : 0.21)) return ['raise', game.level + 1];
    return ['call'];
  }
  return { deal, act, decide, evaluate, compare, label, symbol, suit, active, cost, levels, kinds };
})();
if (typeof module !== 'undefined') module.exports = ThreeCard;
