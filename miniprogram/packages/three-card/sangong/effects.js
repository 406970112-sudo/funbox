const { dealDelay, dealDuration, chipLanding } = require("../table/effects");
const { nextSeat } = require("../table/view");
const { getInteractionPreferences } = require("../../../utils/ui-motion");
const { revealPlan } = require("./light");
const { stakeMarkers } = require("./chips");

// 弱网时至少给三圈发牌留出这些时间，不足时直接恢复押注落点。
const minDealMs = 1050;
const effectData = { dealFx: null, showcase: null, stakes: [] };

// 第 1 张发给庄家。座位是服务端编号，不随自己的屏幕位置改变。
function dealOrder(count, dealer) {
  const order = [];
  let seat = dealer;
  for (let j = 0; j < count * 3; j++) {
    order.push({ j, seat, slot: Math.floor(j / count) });
    seat = nextSeat(seat, count);
  }
  return order;
}

function measuredTargets({ count, dealer, me }, [board, seats, backs, own]) {
  if (
    !board?.width ||
    !board.height ||
    seats?.length !== count - 1 ||
    backs?.length !== (count - 1) * 3 ||
    own?.length !== 3
  )
    return null;
  const targets = [];
  function fill(seat, cards) {
    if (!cards[1].width || cards.some((r) => !r.width || !r.height)) return;
    // 两侧牌有旋转，外接矩形会变大。取同一牌组的中间牌做宽度参照。
    targets[seat] = cards.map((r) => ({
      x: r.left + r.width / 2 - board.left,
      y: r.top + r.height / 2 - board.top,
      width: cards[1].width,
    }));
  }
  seats.forEach((seat, i) => fill(seat.dataset.seat, backs.slice(i * 3, i * 3 + 3)));
  fill(me, own);
  if (targets.filter(Boolean).length !== count) return null;
  const p = targets[dealer][1];
  const dx = board.width / 2 - p.x,
    dy = board.height / 2 - p.y;
  const norm = Math.hypot(dx, dy) || 1;
  const gap = Math.min(norm * 0.9, Math.max(board.width * 0.135, p.width * 1.23 + board.width * 0.07));
  return {
    origin: [p.x + (dx / norm) * gap + "px", p.y + (dy / norm) * gap + "px"],
    target(seat, slot) {
      const { x, y, width } = targets[seat][slot];
      return [x + "px", y + "px", width + "px"];
    },
  };
}

// 首次布局还没有可测量节点时，沿用炸金花牌桌的 WXSS 尺寸。
function relativeTargets({ me, dealer }, others) {
  const position = (i) => {
    const p = others.find((row) => row.i === i);
    return p ? [p.x + "%", "calc(" + p.y + "% + var(--fan-y))"] : ["50%", "calc(97% - var(--hero) * .68)"];
  };
  const p = others.find((row) => row.i === dealer);
  return {
    origin: p ? [p.x + (50 - p.x) * 0.29 + "%", position(dealer)[1]] : ["50%", "78%"],
    target(seat, slot) {
      const [x, y] = position(seat);
      const width = seat === me ? "var(--hero)" : "var(--mini)";
      return [
        `calc(${x} + ${width} * ${(slot - 1) * (seat === me ? 0.86 : 0.74)})`,
        slot === 1 ? y : `calc(${y} + ${width} * .095)`,
        width,
      ];
    },
  };
}

// 新的押注或重测可能发生在上一批落桌前。保留正在飞行的各座位原有延迟。
function positionStakes(page, patch, previous, flying = [], budget = Infinity) {
  const markers = stakeMarkers(patch, page._sgBoxes, flying);
  const enoughTime = markers.every((s) => !s.fly || s.delay + chipLanding <= budget);
  const now = Date.now();
  const stillFlying = page._sgLandingUntil > now;
  for (const marker of markers) {
    if (marker.fly && !enoughTime) {
      marker.fly = false;
      marker.delay = 0;
    } else if (marker.fly) {
      page._sgLandingUntil = Math.max(page._sgLandingUntil || 0, now + marker.delay + chipLanding);
    } else if (stillFlying) {
      const old = previous.find((s) => s.seat === marker.seat && s.amount === marker.amount);
      if (old?.fly) {
        marker.fly = true;
        marker.delay = old.delay;
      }
    }
  }
  return markers;
}

// 牌桌首次渲染和旋转后测量一次。同一局中押注变化不会移动头像或牌扇。
function measureTable(page, run) {
  if (!page.createSelectorQuery) return;
  const request = (page._sgLayout = {});
  const q = page.createSelectorQuery();
  q.select(".board").boundingClientRect();
  q.selectAll(".board .seat").boundingClientRect();
  q.selectAll(".board .seat .fan .card").boundingClientRect();
  q.selectAll(".board .my-hand .fan .card").boundingClientRect();
  q.selectAll(".board .seat .portrait").boundingClientRect();
  q.select(".dock .self .portrait").boundingClientRect();
  q.exec((boxes) => {
    if (page._sgLayout !== request || (run && page._sgFx !== run)) return;
    if (boxes?.[0]?.width) {
      page._sgBoxes = boxes;
      const data = page.data;
      if (data.stakes?.length && !data.done) {
        page.setData({ stakes: positionStakes(page, data, data.stakes) });
      }
    }
    if (run) layoutDeal(page, run, boxes);
  });
}
function layoutDeal(page, run, boxes) {
  const { count, dealer } = run;

  if (page._sgFx !== run) return;
  const measured = boxes && measuredTargets(run, boxes);
  const points = measured || relativeTargets(run, page.data.others || []);
  const [sx, sy] = points.origin;
  const cards = dealOrder(count, dealer).map(({ j, seat, slot }) => {
    const [tx, ty, end] = points.target(seat, slot);
    return {
      j,
      slot,
      seat,
      style: `--tx:${tx};--ty:${ty};--end:${end};--wait:${dealDelay(count, j)}ms;--flight:390ms;--angle:${(slot - 1) * 15}deg;z-index:${slot === 1 ? 3 : 2}`,
    };
  });
  // 仅初次布置抵消网络和布局耗时。旋转屏幕不重启发牌动画。
  if (run.lag == null) run.lag = Date.now() - run.start;
  page.setData({
    "dealFx.style": `--sx:${sx};--sy:${sy};--lag:${run.lag}ms;--pace:${run.pace}`,
    "dealFx.cards": cards,
    "dealFx.measured": !!measured,
  });
}
function clear(page) {
  const run = page._sgFx;
  if (!run) return;
  page._sgFx = null;
  for (const timer of run.timers) clearTimeout(timer);
}

function finish(page, run) {
  if (page._sgFx !== run) return;
  clear(page);
  page.setData({ [run.key]: null });
  run.done?.();
}

const effectMethods = {
  sgChipError(e) {
    const src = e.currentTarget.dataset.src;
    if (src && this.data.art.chips === src) this.setData({ "art.chips": "" });
  },
  syncStakes(patch, entering, dealRemaining) {
    const previous = entering ? [] : this.data.stakes;
    if (patch.mode !== "table" || patch.done) {
      if (patch.done && previous.length) this._sgReceipts = previous;
      if (this.data.stakes.length) patch.stakes = [];
      return;
    }
    // 每位闲家每局只能确认一次。轮询、聊天及重复的同版本通知均不重播。
    const paid = patch.players.filter((p) => !p.banker && p.wager > 0);
    const fresh = paid.filter((p) => !previous.some((s) => s.seat === p.i && s.amount === p.wager));
    if (!entering && !fresh.length && paid.length === previous.length) return;
    const order = (p) => (patch.me - p.i + patch.count) % patch.count;
    const budget = patch.waitingBet ? Infinity : dealRemaining - minDealMs;
    const flying =
      !entering && budget > 0 && this.data.motion && !this.data.motionClass
        ? fresh.sort((a, b) => order(a) - order(b)).map((p) => p.i)
        : [];
    patch.stakes = positionStakes(this, patch, previous, flying, budget);
  },
  measureStakes() {
    if (this.data.mode === "table" && !this.data.done) measureTable(this);
  },
  playDeal({ count, dealer, me, name, quiet = false, lag = 0, lead = 0 }, done) {
    clear(this);
    const windowMs = dealDuration(count);
    const elapsed = Math.min(windowMs, Math.max(0, lag));
    const reduced = quiet || getInteractionPreferences().motion !== "full";
    // 不改服务器亮牌时间。最后一批筹码落稳再出牌，音效、圈数和飞牌共同使用剩余时间。
    const wait = reduced ? 0 : Math.min(lead, Math.max(0, windowMs - elapsed - minDealMs));
    const duration = windowMs - elapsed - wait;
    const pace = wait ? duration / windowMs : 1;
    const offset = wait ? -wait : elapsed;
    const run = (this._sgFx = {
      key: "dealFx",
      count,
      dealer,
      me,
      pace,
      start: Date.now() - offset,
      done,
      timers: [],
    });
    if (wait)
      run.timers.push(
        setTimeout(() => {
          if (this._sgFx === run) this.setData({ "dealFx.placing": false });
        }, wait),
      );
    let circle = 1;
    for (const n of [2, 3]) {
      const delay = dealDelay(count, (n - 1) * count) * pace - offset;
      if (delay <= 0) circle = n;
      else
        run.timers.push(
          setTimeout(() => {
            if (this._sgFx === run) this.setData({ "dealFx.circle": n });
          }, delay),
        );
    }
    run.timers.push(setTimeout(() => finish(this, run), windowMs - elapsed));
    this.setData(
      {
        showcase: null,
        dealFx: { name, quiet: reduced, placing: !!wait, duration: windowMs * pace, circle, cards: [] },
      },
      () => {
        if (this._sgFx !== run) return;
        if (this.createSelectorQuery) measureTable(this, run);
        else layoutDeal(this, run);
      },
    );
    return { kind: "deal", lag: offset, pace };
  },
  playReveal(options, done) {
    const prefs = getInteractionPreferences();
    const current = this._sgFx;
    const elapsed =
      current?.key === "showcase" && this.data.showcase?.person.i === options.leader?.i
        ? Date.now() - current.start
        : 0;
    const plan = revealPlan({
      elapsed,
      players: this.data.players,
      others: this.data.others,
      stakes: this._sgReceipts || this.data.stakes,
      ...options,
      quiet: !!options.quiet || prefs.motion !== "full",
      celebrate: prefs.celebration,
    });
    if (!plan) {
      done?.();
      return;
    }
    this.audio?.reveal?.(plan, elapsed);
    clear(this);
    const run = (this._sgFx = { key: "showcase", start: Date.now(), done, timers: [] });
    run.timers.push(setTimeout(() => finish(this, run), plan.duration));
    this.setData({ dealFx: null, showcase: plan });
  },
  skipReveal() {
    if (this._sgFx?.key !== "showcase") return;
    this.audio?.cancelCues();
    finish(this, this._sgFx);
  },
  stopEffects() {
    this._sgBoxes = undefined;
    this._sgLayout = this._sgReceipts = null;
    this._sgLandingUntil = 0;
    if (!this._sgFx) return;
    clear(this);
    this.setData({ dealFx: null, showcase: null });
  },
  resizeEffects() {
    const run = this._sgFx;
    if (run?.key === "dealFx") measureTable(this, run);
    else this.measureStakes();
  },
};

module.exports = { effectData, effectMethods, dealOrder, measuredTargets, revealPlan };
