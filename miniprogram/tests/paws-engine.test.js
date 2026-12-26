const test = require("node:test");
const assert = require("node:assert/strict");
const { fresh, tick, step, sceneAt, offers, claim, bullseye } = require("../packages/paws/engine");

const center = board => board.x + board.w / 2;
const events = (game, type) => game.events.filter(event => event.type === type).map(event => event.value);

function advance(game, seconds, direction = 0) {
  for (let frame = 0; frame < Math.round(seconds / step); frame++) tick(game, direction, step);
}

// 只留一块落脚板，便于分开验证碰撞、得分和道具，不给其他平台触发拾取的机会。
function platform(kind = "grass", starter = "") {
  const game = fresh(starter);
  const board = game.standing;
  Object.assign(board, { kind, f: 2, y: 201, dir: 1 });
  Object.assign(game, { boards: [board], waiting: false, standing: null, events: [] });
  return game;
}

function fallOnto(game, offset = 0) {
  const board = game.boards[0];
  Object.assign(game, { standing: null, x: center(board) + offset, y: board.y - 0.5, vy: 120 });
  tick(game, 0, step);
}

test("真实关卡只用左右移动能逐层通关，十景轮换，第 10 至 90 层各开一次宝箱", t => {
  let seed;
  t.mock.method(Math, "random", () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  });
  for (const initial of [1, 11, 937]) {
    seed = initial;
    const game = fresh();
    game.origin = 8;
    const rows = Array.from({ length: 101 }, () => []);
    for (const board of game.boards) {
      assert.ok(board.x >= 0 && board.x + board.w <= 240);
      rows[board.f].push(board);
    }
    const route = rows.map(row => row.find(p => ["grass", "belt", "goal"].includes(p.kind)) || row[0]);
    assert.ok(route.slice(1).every(Boolean));
    const landings = [], chests = [], scenes = [sceneAt(game)];
    advance(game, 1, 1);
    assert.deepEqual([game.t, game.x, game.cam], [0, 120, 0]);
    game.waiting = false;
    for (let frame = 0; frame < 120 / step && !game.done; frame++) {
      if (game.chest) {
        assert.equal(claim(game, offers(game)[0]), true);
        game.waiting = false;
      }
      const target = route[game.level + 1];
      // 站立时走下本层靠近目标的一边，腾空后向目标中心修正。终点横跨全屏。
      const from = game.standing ? center(game.standing) : game.x;
      tick(game, target.kind === "goal" ? 1 : Math.sign(center(target) - from), step);
      for (const event of game.events) {
        if (event.type === "step") landings.push(game.level);
        if (event.type === "chest") chests.push(event.value);
      }
      game.events.length = 0;
      if (sceneAt(game) !== scenes.at(-1)) scenes.push(sceneAt(game));
    }
    assert.equal(game.done, true);
    assert.equal(game.reason, "抵达第 100 层");
    assert.deepEqual(landings, Array.from({ length: 99 }, (_, i) => i + 2));
    assert.deepEqual(chests, [10, 20, 30, 40, 50, 60, 70, 80, 90]);
    assert.deepEqual(scenes, [8, 9, 0, 1, 2, 3, 4, 5, 6, 7]);
    assert.deepEqual([game.hp, game.combo, game.maxCombo, game.chest], [5, 99, 99, 0]);
  }
});

test("开箱冻结倒计时，三选一避开已有护盾和翅膀，领取后等待再次操作", () => {
  const game = platform("grass", "shield");
  game.level = 9;
  game.boards[0].f = 10;
  game.buffs.wing = 1;
  game.buffs.magnet = 2;
  assert.deepEqual(offers(game), []);
  fallOnto(game);
  const choices = offers(game);
  assert.deepEqual([...choices].sort(), ["clock", "magnet", "star"]);
  assert.equal(choices.at(-1), "magnet");
  assert.deepEqual(offers(game), choices);
  const waiting = structuredClone(game);
  advance(game, 1, 1);
  assert.deepEqual(game, waiting);
  assert.equal(claim(game, "wing"), false);
  assert.equal(game.chest, 10);
  assert.equal(claim(game, "star"), true);
  assert.equal(claim(game, "clock"), false);
  advance(game, 1, -1);
  assert.deepEqual([game.chest, game.waiting, game.buffs.star, game.buffs.clock], [0, true, 8, 0]);
  game.waiting = false;
  fallOnto(game);
  assert.deepEqual(events(game, "chest"), [10]);
  assert.deepEqual(events(game, "loot"), ["star"]);
});

test("正中草地额外得一枚金币，每五连击奖励三枚，重复踩同一层不刷分", () => {
  const game = platform();
  game.combo = game.maxCombo = 4;
  fallOnto(game, 9);
  assert.deepEqual([game.perfect, game.combo, game.maxCombo, game.coins, game.picked], [1, 5, 5, 4, 0]);
  assert.equal(bullseye(game, game.standing), false);
  fallOnto(game);
  assert.deepEqual([game.perfect, game.combo, game.coins], [1, 5, 4]);
  assert.deepEqual(events(game, "perfect"), [1]);
  assert.deepEqual(events(game, "combo"), [5]);
  game.boards[0].f++;
  fallOnto(game, 10);
  assert.deepEqual([game.perfect, game.combo, game.coins], [1, 6, 4]);
});

test("擦边后及时回移可落脚，迟到或遇到尖刺不能吸回平台", () => {
  for (const [kind, delay, landed] of [["grass", 0, true], ["grass", 0.1, false], ["spike", 0, false]]) {
    const game = platform(kind);
    fallOnto(game, -game.boards[0].w / 2 - 8);
    assert.equal(game.standing, null);
    advance(game, delay);
    advance(game, 0.05, 1);
    assert.equal(!!game.standing, landed);
    assert.equal(game.hp, 5);
  }
});

test("传送带按箭头移动，弹簧弹起，碎木板延迟断裂后继续下坠", () => {
  for (const dir of [-1, 1]) {
    const game = platform("belt");
    game.boards[0].dir = dir;
    fallOnto(game);
    advance(game, 0.5);
    assert.ok(Math.abs(game.x - 120 - dir * 25.5) < 1e-6);
    assert.equal(game.perfect, 0);
  }
  const spring = platform("spring");
  fallOnto(spring);
  assert.equal(spring.standing, null);
  assert.ok(spring.vy < 0);
  advance(spring, 0.3);
  assert.ok(spring.y < spring.boards[0].y);
  const wood = platform("crumble");
  fallOnto(wood);
  advance(wood, 0.7);
  assert.equal(wood.standing, wood.boards[0]);
  advance(wood, 0.2);
  assert.equal(wood.boards[0].gone, true);
  assert.equal(wood.standing, null);
  assert.ok(wood.vy > 0);
  assert.equal(events(wood, "break").length, 1);
});

test("护盾只消耗一次，免疫期不重复扣血，尖刺中断连击，触顶最多扣两颗心", () => {
  const game = platform("spike", "shield");
  fallOnto(game);
  assert.deepEqual([game.hp, game.buffs.shield, game.combo], [5, 0, 1]);
  fallOnto(game);
  assert.equal(game.hp, 5);
  assert.equal(events(game, "blocked").length, 1);
  advance(game, 1.1);
  fallOnto(game);
  fallOnto(game);
  assert.deepEqual([game.hp, game.combo, game.maxCombo], [4, 0, 1]);
  assert.deepEqual(events(game, "hurt"), [1]);
  advance(game, 1.1);
  game.cam = game.y - 80;
  tick(game, 0, step);
  assert.equal(game.hp, 2);
  assert.equal(game.standing, null);
  game.hp = 1;
  game.immune = 0;
  game.cam = game.y - 79;
  tick(game, 0, step);
  assert.deepEqual(events(game, "hurt"), [1, 2, 1]);
  assert.deepEqual([game.done, game.hp, game.reason], [true, 0, "爱心用完了"]);
  const ended = structuredClone(game);
  advance(game, 1, 1);
  assert.deepEqual(game, ended);
});

test("磁铁和双倍星可叠加，按实际拾取数量每五枚回一颗心，八秒后失效", () => {
  const game = platform("grass", "magnet");
  const board = game.boards[0];
  board.y = game.y = 354;
  game.standing = board;
  game.hp = 4;
  const coin = offset => ({ x: game.x + offset, y: game.y - 14, used: false });
  board.loot = { ...coin(0), id: "star" };
  board.coins = [coin(-95), coin(-80), coin(80), coin(95), coin(96)];
  tick(game, 0, step);
  assert.deepEqual([game.picked, game.coins, game.hp], [4, 8, 4]);
  assert.ok(game.pickups.every(item => item.pull > 0));
  board.coins.push(coin(0));
  tick(game, 0, step);
  assert.deepEqual([game.picked, game.coins, game.hp], [5, 10, 5]);
  advance(game, 8 - 2 * step);
  assert.equal(game.buffs.magnet, 0);
  assert.ok(game.buffs.star > 0);
  tick(game, 0, step);
  assert.equal(game.buffs.star, 0);
  board.coins.push(coin(80), ...Array.from({ length: 5 }, () => coin(0)));
  tick(game, 0, step);
  assert.deepEqual([game.picked, game.coins, game.hp], [10, 15, 5]);
  assert.equal(events(game, "heal").length, 1);
  assert.deepEqual(events(game, "loot"), ["star"]);
});

test("沙漏减慢平台上升，六秒结束后恢复普通速度", () => {
  const game = platform("grass", "clock");
  const normal = platform();
  fallOnto(game);
  fallOnto(normal);
  const baseline = normal.cam;
  advance(normal, 1);
  advance(game, 1);
  assert.ok(game.cam > 0 && game.cam < normal.cam);
  advance(game, 5);
  assert.equal(game.buffs.clock, 0);
  const before = game.cam;
  advance(game, 1);
  assert.ok(Math.abs((game.cam - before) - (normal.cam - baseline)) < 1e-6);
});

test("翅膀将坠落的小猫救回安全平台并清空连击，再次坠落结束挑战", () => {
  const game = fresh("wing");
  Object.assign(game, { waiting: false, combo: 3, standing: null, y: 395, vy: 120 });
  tick(game, 0, step);
  assert.deepEqual([game.buffs.wing, game.combo, game.done, game.hp], [0, 0, false, 5]);
  assert.ok(game.immune > 0 && ["grass", "belt"].includes(game.standing.kind));
  assert.deepEqual([game.x, game.y, game.vy], [center(game.standing), game.standing.y, 0]);
  Object.assign(game, { standing: null, y: game.cam + 395 });
  tick(game, 0, step);
  assert.equal(events(game, "saved").length, 1);
  assert.deepEqual([game.done, game.reason], [true, "掉出了云海"]);
});
