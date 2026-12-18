(() => {
  const {deal, act, decide, label, symbol, suit, evaluate, active, cost, levels} = ThreeCard;
  const $ = selector => document.querySelector(selector);
  const panel = $('#panel');
  const overlay = $('#overlay');
  const signed = n => n > 0 ? '+' + n : String(n);
  const avatar = p => '<img class="avatar" src="../../miniprogram/assets/avatars/' + p.avatar + '.jpg" alt="">';
  const button = (id, text, style = '', disabled = false) =>
    '<button class="action ' + style + '" data-do="' + id + '"' + (disabled ? ' disabled' : '') + '>' + text + '</button>';
  const pair = (a,b) => '<div class="pair">' + a + b + '</div>';
  const cancel = () => button('close', '取消');
  const backs = '<div class="fan">' + '<div class="card back"></div>'.repeat(3) + '</div>';
  const eye = '<svg viewBox="0 0 28 22"><path d="M2 11Q14-6 26 11Q14 28 2 11Z"/><circle cx="14" cy="11" r="3.5" fill="currentColor"/></svg>';
  const red = card => suit(card) % 2 ? 'red' : '';
  const faces = cards => '<div class="fan">' + cards.map(c =>
    '<div class="card face ' + red(c) + '"><b>' + label(c) + '<small>' + symbol(c) +
    '</small></b><span>' + symbol(c) + '</span></div>').join('') + '</div>';
  const mini = cards => '<div class="cards">' + cards.map(c =>
    '<b class="' + red(c) + '">' + label(c) + symbol(c) + '</b>').join('') + '</div>';

  const people = [
    ['我','boy-cap'], ['小满','girl-sundress'], ['阿哲','boy-glasses'], ['可可','girl-braids'],
    ['小宇','boy-shirt'], ['安安','girl-earmuffs'], ['团子','panda'], ['橘子','cat']
  ].map(([name,avatar]) => ({name,avatar}));

  // 相对于整个屏幕的横向中心、纵向顶边百分比，从本人左手边顺时针排列。
  const seats = {
    2: [[50,21]],
    3: [[23,23.6],[77,23.6]],
    4: [[16.5,40],[50,20],[83.5,40]],
    5: [[15,44],[30,21],[70,21],[85,44]],
    6: [[16,48],[17.5,26.5],[50,19.8],[82.5,26.5],[84,48]],
    7: [[14,52],[14,34.8],[33,19.8],[67,19.8],[86,34.8],[86,52]],
    8: [[14,52.4],[14,36.4],[21,20.4],[50,19.8],[79,20.4],[86,36.4],[86,52.4]]
  };
  const tables = new Map();
  const newHand = (size, number) => deal(number, Math.random, people.slice(0,size));
  let size = 6;
  let game = newHand(size,1);
  const sizes = $('#sizes');
  sizes.innerHTML = Object.keys(seats).map(n =>
    '<button data-do="size" data-id="' + n + '">' + n + '人</button>').join('');

  function switchTable(n) {
    if (size === n) return;
    clearTimeout(timer);
    tables.set(size,game);
    size = n;
    game = tables.get(n) || newHand(n,1);
    render('switch');
  }
  let fast = false;
  let timer, sheet, choice, previous;
  const mine = () => game.players[0];

  function render(effect) {
    const me = mine();
    const ready = game.turn === 0;
    const over = !!game.result;
    $('#round').textContent = '第 ' + game.number + ' 局 · 第 ' + game.round + ' 轮';
    $('main').dataset.size = size;
    for (const btn of sizes.children) btn.setAttribute('aria-pressed', Number(btn.dataset.id) === size);
    $('#seats').className = effect === 'switch' ? 'settling' : '';
    $('#seats').innerHTML = game.players.slice(1).map(p => {
      const playing = game.turn === p.id;
      const [x,y] = seats[size][p.id - 1];
      const tag = p.out || (playing ? '思考中' : p.last);
      return '<div style="left:' + x + '%;top:' + y + '%" class="seat' +
        (playing ? ' playing' : '') + (p.out ? ' out' : '') + '">' +
        avatar(p) + '<div class="label">' + p.name + '<strong class="points">' + p.balance + '</strong></div>' +
        '<div class="holding">' + backs + (tag ? '<span class="tag">' + tag + '</span>' : '') + '</div></div>';
    }).join('');
    const amount = $('#amount');
    const total = over ? game.result.amount : game.pot;
    amount.classList.toggle('changed', Number(amount.textContent) !== total);
    amount.textContent = total;
    const hand = $('#hand');
    hand.className = effect === 'look' ? 'reveal' : '';
    if (me.seen || over) {
      hand.innerHTML = faces(me.cards) + '<span class="plate type">' + evaluate(me.cards).type + '</span>';
    } else {
      hand.innerHTML = ready ? '<button data-do="look" aria-label="看牌">' + backs +
        '<span class="action look">' + eye + '看牌</span></button>' : backs;
    }
    const status = over ? '本局结束' : ready ? '轮到你了' :
      (me.out ? '观战 · ' : '') + game.players[game.turn].name + '行动中';
    $('#status').textContent = status;
    $('#profile').innerHTML = avatar(me) + '<div>我<strong class="points">' + me.balance + '</strong></div>';
    $('#paid').textContent = over ? '净分 ' + signed(me.balance - 100) : '已投入 ' + me.paid;
    $('footer').innerHTML = over ? button('result','本局结算') + button('next','再来一局','primary') :
      me.out ? button('history','对局记录') + button('skip','直接看结果','primary wide') :
      ready ? button('fold','弃牌','danger') + button('compare','比牌') +
        button('raise',game.level === 4 ? '已封顶' : '加注','secondary',game.level === 4) +
        button('call','跟注 ' + cost(game),'primary') :
      button('history',game.events.at(-1).text,'secondary wide');
    schedule();
  }

  function schedule() {
    clearTimeout(timer);
    if (sheet || document.hidden || game.turn <= 0) return;
    timer = setTimeout(() => {
      const [action, value] = decide(game);
      play(action,value);
    }, fast ? 160 : size > 6 ? 480 : 620);
  }

  function play(action, value) {
    const actor = game.turn;
    if (!act(game, actor, action, value)) return;
    dismiss();
    render(action === 'look' && !actor ? 'look' : '');
    if (game.result) open('result');
    else if (action === 'compare' && (actor === 0 || value === 0)) open('verdict');
  }

  function options(items, confirm) {
    const list = items.map(({id, content}) =>
      '<button class="line choice option ' + (id === choice ? 'chosen' : '') +
      '" data-do="select" data-id="' + id + '" aria-pressed="' + (id === choice) + '">' + content +
      '<span class="end">' + (id === choice ? '✓' : '') + '</span></button>').join('');
    return '<div class="' + (items.length >= 5 ? 'targets' : 'options') + '">' + list + '</div>' +
      pair(cancel(),button('pay',confirm,'primary',choice == null));
  }

  function showContent() {
    const me = mine();
    switch (sheet) {
      case 'raise': {
        const list = levels.filter(n => n > game.level).map(n => ({
          id:n, content: '升到 ' + n + ' 档 <em>本次投入 ' + cost(game,n) + ' 分</em>'
        }));
        return ['加注','<p>当前 ' + game.level + ' 档，' + (me.seen ? '看牌后按两倍投入。' : '闷牌按档位投入。') +
          '只扣所选分数。</p>' + options(list,'确认加注')];
      }
      case 'compare': {
        const list = active(game).filter(p => p.id !== 0).map(p => ({
          id:p.id, content:avatar(p) + p.name + ' <small>' + (p.seen ? '已看牌' : '闷牌') + '</small>'
        }));
        return ['选择比牌对手','<p>花费两倍跟注分。输的一方出局，同牌算发起方输。</p>' +
          options(list,'比牌 · ' + cost(game)*2 + ' 分')];
      }
      case 'verdict':
        return [me.out ? '你比牌落败' : '你比牌获胜','<p>' + game.events.at(-1).text + '。</p>' +
          '<p>本局结束后可查看所有手牌。</p>' + pair('',button('close',me.out ? '继续观战' : '继续','primary'))];
      case 'fold':
        return ['确认弃牌？','<p>已投入的 ' + me.paid + ' 分留在底池。弃牌后可以观战，也可以直接看结果。</p>' +
          pair(cancel(),button('giveup','确认弃牌','secondary'))];
      case 'rules':
        return ['玩法说明','<p>你和 ' + (size - 1) + ' 位电脑对手各拿三张牌，最后留在桌上的玩家赢得底池。切换人数会保留各桌进度。</p>' +
          [
            ['开局','每局每人重置为 100 分，先各投入 1 分。从你开始顺时针行动。分数仅供练习。'],
            ['看牌','翻开自己的牌免费，不占回合。看牌后本局投入按闷牌的两倍计算。'],
            ['跟注','闷牌按当前档位投入，起始 1 档。加注可直接升到更高档，最高 4 档。'],
            ['比牌','花两倍跟注分，选一位对手比大小，败方出局。同牌发起方负。弃牌不退分。'],
            ['开牌','打满 5 轮后自动开牌。同牌平分，余分从本人座位起顺时针分给并列者。'],
            ['牌型','豹子 ＞ 顺金 ＞ 金花 ＞ 顺子 ＞ 对子 ＞ 单张。A 最大，QKA 最大顺，A23 最小顺，KA2 不成顺，235 无特例。'],
            ['同类型','对子先比对子，再比单张。顺子比顺序，其他牌从大到小逐张比较。花色不分大小。']
          ].map(([k,v]) => '<div class="line rule"><em>' + k + '</em><p>' + v + '</p></div>').join('') +
          pair('',button('close','知道了','primary'))];
      case 'history':
        return ['第 ' + game.number + ' 局记录','<p>最近行动在前，右侧为当时的底池。</p>' +
          game.events.slice().reverse().map(e => '<div class="line event"><small>第' + e.round +
          '轮</small><span>' + e.text + '</span><em class="end">' + e.pot + '</em></div>').join('')];
      case 'result': {
        const winners = game.result.winners;
        const title = winners.length > 1 ? '平分底池' : winners[0] === 0 ? '你赢了！' : game.players[winners[0]].name + '获胜';
        return [title,'<p>' + game.result.reason + ' · 底池 ' + game.result.amount + ' 分</p>' +
          game.players.map(p => '<div class="line result">' + avatar(p) +
            '<span class="name">' + p.name + '</span>' + mini(p.cards) +
            '<span>' + evaluate(p.cards).type + '<br><small>' + (p.out || (winners.includes(p.id) ? '胜出' : '落败')) +
            '</small></span><em class="end">' + signed(p.balance - 100) + '</em></div>').join('') +
          '<p>下一局每人重新获得 100 练习分。</p>' + pair(button('history','回看记录'),button('next','再来一局','primary'))];
      }
      case 'menu':
        return ['单机练习','<p>同桌的其他玩家均为电脑。各桌进度分别保留，刷新后重置。练习分不计入账户。</p>' +
          '<button data-do="speed" class="line">电脑行动速度<em class="end">' + (fast ? '快速' : '正常') + ' ⇄</em></button>' +
          pair(button('back','重新开始'),button('close','返回牌桌','primary'))];
      case 'back':
        return ['退出本局？','<p>清空当前 ' + size + ' 人桌的手牌和记录，其他桌进度保留。</p>' +
          pair(cancel(),button('leave','退出本局','secondary'))];
      case 'start':
        return ['炸金花 · 单机练习','<p>' + size + ' 人桌，每局最多 5 轮。每位玩家起始 100 分。</p>' +
          pair('',button('new','开始练习','primary'))];
    }
  }

  function open(key, keepChoice = false) {
    clearTimeout(timer);
    if (!sheet) previous = document.activeElement;
    sheet = key;
    if (!keepChoice) choice = null;
    const [title,html] = showContent();
    const scroll = keepChoice ? panel.scrollTop : 0;
    overlay.hidden = false;
    panel.innerHTML = '<h2 id="title">' + title + '</h2>' + (key === 'start' ? '' :
      '<button class="close" data-do="close" aria-label="关闭"><svg viewBox="0 0 24 24"><path d="m6 6 12 12M6 18 18 6"/></svg></button>') + html;
    panel.dataset.view = key;
    panel.scrollTop = scroll;
    for (const child of $('main').children) child.inert = child !== overlay;
    (panel.querySelector('.chosen') || panel.querySelector('button')).focus({preventScroll:true});
  }

  function dismiss() {
    sheet = null;
    overlay.hidden = true;
    for (const child of $('main').children) child.inert = false;
    previous?.focus({preventScroll:true});
    previous = null;
    schedule();
  }

  function reset(number) {
    game = newHand(size,number);
    dismiss();
    render();
    $('main').classList.add('dealing');
    setTimeout(() => $('main').classList.remove('dealing'), 300);
  }

  $('main').addEventListener('click', e => {
    if (e.target === overlay && sheet !== 'start') return dismiss();
    const btn = e.target.closest('button');
    if (!btn || btn.disabled) return;
    const id = btn.dataset.do;
    switch (id) {
      case 'close': return dismiss();
      case 'size': return switchTable(Number(btn.dataset.id));
      case 'speed': fast = !fast; return open('menu');
      case 'next': return reset(game.number + 1);
      case 'leave': reset(1); return open('start');
      case 'new': return dismiss();
      case 'select': choice = Number(btn.dataset.id); return open(sheet, true);
      case 'giveup': return play('fold');
      case 'pay': return play(sheet, choice);
      case 'call': case 'look': return play(id);
      case 'skip':
        if (!mine().out) return;
        while (!game.result) act(game, game.turn, ...decide(game));
        render();
        return open('result');
      default: open(id);
    }
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && sheet && sheet !== 'start') dismiss();
  });
  document.addEventListener('visibilitychange', schedule);
  render();
})();
