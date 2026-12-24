// Compute the paths once. WXSS moves the coins, so only the counter crosses the
// view bridge during flight. Positions are relative to the scrollable page.
function planFlight([root, from, to], bonus) {
  if (![root, from, to].every(r => r && r.width > 0 && r.height > 0 &&
    Number.isFinite(r.left) && Number.isFinite(r.top))) return null;
  const x = from.left + from.width / 2;
  const y = from.top + from.height / 2;
  const dx = to.left + to.width / 2 - x;
  const dy = to.top + to.height / 2 - y;
  const unit = root.width / 375;
  const launch = bonus ? 222 : 165;
  const duration = bonus ? 775 : 710;
  const gap = bonus ? 78 : 90;
  const first = launch + duration;
  const sizes = bonus ? [38, 28, 34, 27, 36, 25, 33] : [38, 28, 34, 27, 36];
  const last = first + (sizes.length - 1) * gap;
  const coins = sizes.map((size, i) => {
    const spread = [0, 2, -1, 1, -2, .6, -.6][i];
    const sway = bonus ? -6 + 10 * spread : 41 + 14 * spread;
    let style = `--wait:${launch + i * gap}ms;--diameter:${(size * unit).toFixed(2)}px;`;
    for (let step = 1; step <= 5; step++) {
      const t = step / 5;
      const bend = Math.sin(Math.PI * t) * unit;
      const advance = bonus ? .33 * t + .67 * t * t : .64 * t + .36 * t * t;
      const tx = dx * advance + sway * bend * (1.23 - .43 * t);
      const ty = dy * (1 - (1 - t) ** 1.48) + (4 * spread - (bonus ? 11 : 4)) * bend;
      style += `--p${step}:${tx.toFixed(2)}px,${ty.toFixed(2)}px;`;
      if (step === 1) style += `--start-angle:${Math.atan2(tx, -ty)}rad;`;
      if (step === 4) style += `--end-angle:${Math.atan2(dx - tx, ty - dy)}rad;`;
    }
    return style;
  });
  const flight = {
    coins,
    style: `--launch:${launch}ms;--travel:${duration}ms;--first:${first}ms;--last:${last}ms;`,
    origin: `left:${x - root.left}px;top:${y - root.top}px;`,
  };
  return { flight, first, last, gap, stamp: launch + 106 };
}

function stopSignEffect(page) {
  if (!page.signTimers) return;
  for (const timer of page.signTimers) clearTimeout(timer);
  page.signTimers = null;
  page.setData({ signGain: 0, signBalance: page.data.wallet.balance, stamped: false, flight: null });
}

function startSignEffect(page, token, fallback, taskOrigin, done) {
  const { signGain, wallet } = page.data;
  const timers = page.signTimers = [];
  const current = () => page.signTimers === timers && page.live(token);
  function later(ms, fn) {
    const timer = setTimeout(() => { if (current()) fn(); }, ms);
    timers.push(timer);
    return timer;
  }
  function skip() {
    if (!current()) return;
    stopSignEffect(page);
    fallback();
  }
  // A failed layout query must never leave a confirmed reward looking pending.
  const timeout = later(500, skip);
  wx.nextTick(() => {
    if (!current()) return;
    const query = wx.createSelectorQuery().in(page);
    query.select(taskOrigin ? ".tasks" : ".center").boundingClientRect();
    query.select(taskOrigin || ".today .reward-art").boundingClientRect();
    query.select(".balance-slot").boundingClientRect();
    query.exec(rects => {
      if (!current()) return;
      const plan = planFlight(rects || [], taskOrigin ? signGain >= 20 : wallet.days === 7);
      if (!plan) return skip();
      clearTimeout(timeout);
      const { flight, first, last, gap, stamp } = plan;
      page.setData({ flight });
      if (!taskOrigin) later(stamp, () => page.setData({ stamped: true }));
      // Other credits/debits may have arrived since the page opened. Only
      // animate this credit, always ending at the server's actual balance.
      flight.coins.forEach((_, i) => {
        const received = Math.round(signGain * (i + 1) / flight.coins.length);
        later(first + i * gap + 50, () => page.setData({ signBalance: wallet.balance - signGain + received }));
      });
      later(last + 700, () => { stopSignEffect(page); done?.(); });
    });
  });
}

module.exports = { startSignEffect, stopSignEffect };
