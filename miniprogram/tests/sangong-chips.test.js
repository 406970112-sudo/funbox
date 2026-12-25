const test = require("node:test");
const assert = require("node:assert/strict");
const { chipsFor, stakeMarkers } = require("../packages/three-card/sangong/chips");
const { seats } = require("../packages/three-card/table/view");

test("普通押注逐枚展示，15 分只有一枚 10 和一枚 5", () => {
  for (const [amount, values] of [
    [15, [10, 5]],
    [8, [5, 2, 1]],
    [19, [10, 5, 2, 2]],
  ]) {
    const group = chipsFor(amount);
    assert.deepEqual(
      group.pieces.map((c) => c.value),
      values,
    );
    assert.equal(group.summary, values.join(" + "));
  }
  for (const amount of [0, -1, 1.5, NaN, Infinity]) assert.equal(chipsFor(amount), null);
});

test("1～9999 分的图集面值与数量相乘求和等于押注，最多四组", () => {
  const rows = [100, 50, 20, 10, 5, 2, 1];
  for (let amount = 1; amount <= 9999; amount++) {
    const { pieces, packed } = chipsFor(amount);
    assert.ok(pieces.length <= 4);
    assert.equal(
      packed,
      pieces.some((c) => c.count > 1),
    );
    if (amount <= 20) assert.equal(packed, false);
    let total = 0;
    for (const { value, count, face } of pieces) {
      assert.ok(rows.includes(value) && Number.isInteger(count) && count >= 1);
      assert.ok(face.endsWith("top:" + -100 * rows.indexOf(value) + "%;"));
      total += value * count;
    }
    assert.equal(total, amount);
  }
});

function table(count, me, dealer) {
  const players = Array.from({ length: count }, (_, i) => ({
    i,
    name: "牌友" + i,
    banker: i === dealer,
    wager: i + 12,
  }));
  const others = seats[count].map(([x, y], i) => ({ ...players[(me + i + 1) % count], x, y }));
  return { mode: "table", count, me, others, players };
}

test("3～8 人换座、换庄后，测量未就绪时仍按屏幕座位落筹，庄家无筹码", () => {
  for (let n = 3; n <= 8; n++) {
    for (let me = 0; me < n; me++) {
      for (let dealer = 0; dealer < n; dealer++) {
        const data = table(n, me, dealer);
        const markers = stakeMarkers(data);
        assert.deepEqual(
          markers.map((m) => m.seat),
          data.players.filter((p) => !p.banker).map((p) => p.i),
        );
        for (const m of markers) {
          const p = data.players[m.seat];
          assert.equal(m.mine, p.i === me);
          assert.equal(m.owner, m.mine ? "我" : p.name);
          assert.equal(m.amount, p.wager);
          assert.match(m.style, /--x:[\d.]+%;--y:[\d.]+%;--d:[\d.]+vw;/);
          const x = parseFloat(m.style.split("--x:")[1]);
          const seatX = m.mine ? 50 : data.others.find((o) => o.i === p.i).x;
          assert.equal(Math.sign(x - 50), Math.sign(seatX - 50));
        }
      }
    }
  }
});

test("测量就绪后按座位标识匹配乱序的牌和头像，从头像飞到对应牌扇内侧", () => {
  const data = table(4, 2, 1);
  const board = { left: 15, top: 75, width: 390, height: 550 };
  const regions = [0, 1, 3].map((seat, i) => ({
    dataset: { seat: String(seat) },
    left: [170, 300, 40][i],
    top: [90, 260, 260][i],
    width: 80,
    height: 110,
  }));
  const fan = (left, top) => [0, 1, 2].map((i) => ({ left: left + i * 20, top, width: 30, height: 40 }));
  const backs = regions.flatMap((r) => fan(r.left + 5, r.top + 70));
  const own = fan(175, 515);
  const portraits = regions.map((r) => ({ left: r.left + 20, top: r.top, width: 40, height: 40 }));
  const self = { left: 35, top: 635, width: 40, height: 40 };
  const boxes = [board, regions, backs, own, portraits, self];
  const [top, mine, left] = stakeMarkers(data, boxes, [3, 2, 0]);
  assert.ok(top.x === 210 && top.y > 200);
  assert.ok(mine.x === 210 && mine.y < 515);
  assert.ok(left.x > 120 && left.x < 210 && left.y > 330 && left.y < mine.y);
  for (const m of [top, mine, left]) {
    const avatar = m.mine ? self : portraits[regions.findIndex((r) => Number(r.dataset.seat) === m.seat)];
    const offset = (key) => parseFloat(m.style.split("--" + key + ":")[1]);
    assert.ok(Math.abs(m.x + offset("ox") - avatar.left - avatar.width / 2) < 0.01);
    assert.ok(Math.abs(m.y + offset("oy") - avatar.top - avatar.height / 2) < 0.01);
  }
  assert.deepEqual(stakeMarkers(data, [board, regions, backs.slice(1), own]), stakeMarkers(data));
});

test("只有本批新押注按指定顺序错峰飞入，未押注、结算和离桌均不显示", () => {
  const data = table(8, 4, 2);
  data.players[1].wager = 0;
  const markers = stakeMarkers(data, [], [6, 4, 0]);
  assert.deepEqual(
    markers.map((m) => m.seat),
    [0, 3, 4, 5, 6, 7],
  );
  const flights = markers.filter((m) => m.fly).sort((a, b) => a.delay - b.delay);
  assert.deepEqual(
    flights.map((m) => m.seat),
    [6, 4, 0],
  );
  assert.ok(
    flights[0].delay > 0 && flights[0].delay < flights[1].delay && flights[1].delay < flights[2].delay,
  );
  assert.ok(markers.filter((m) => !m.fly).every((m) => m.delay === 0));
  assert.ok(stakeMarkers(data).every((m) => !m.fly));
  assert.deepEqual(stakeMarkers({ ...data, done: true }), []);
  assert.deepEqual(stakeMarkers({ ...data, mode: "lobby" }), []);
});
