const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const read = file => fs.readFileSync(path.join(__dirname, "../components/fb-role-weather", file), "utf8");
const motifs = { sponge: "bubble", star: "jelly", squid: "note", gary: "curl", sandy: "grove", krabs: "coin" };

test("海底天气分布在两侧，轻量时减速减量，紧凑预览缩小图案", t => {
  let weather;
  global.Component = options => { weather = options; };
  t.after(() => { delete global.Component; });
  require("../components/fb-role-weather/index");
  const layer = { data: { ...weather.data }, setData(patch) { Object.assign(this.data, patch); } };
  const choose = (key, motion, compact = false) => {
    weather.observers["kind, motion, compact"].call(layer, key, motion, compact);
    return layer.data.drops.map(({ style }) => Object.fromEntries(style.split(";").map(decl => {
      const [name, value] = decl.split(":");
      return [name.slice(2), parseFloat(value)];
    })));
  };

  for (const [key, motif] of Object.entries(motifs)) {
    for (const compact of [false, true]) {
      const full = choose(key, "full", compact);
      assert.equal(layer.data.flow, "tide");
      assert.equal(layer.data.motif, motif);
      assert.equal(full.length, compact ? 4 : 6);
      const light = choose(key, "light", compact);
      assert.equal(light.length, 2);
      for (const group of [full, light]) {
        assert.ok(group.some(d => d.lane < 5) && group.some(d => d.lane > 95));
        assert.ok(group.every(d => d.lane < 5 || d.lane > 95));
        assert.ok(group.every(d => -d.time < d.offset && d.offset < 0));
        assert.ok(group.every(d => d.size > 0 && d.size <= (compact ? 3.5 : 4.6)));
      }
      assert.ok(light.every((d, i) => d.time > full[i].time && d.alpha < full[i].alpha));
      assert.deepEqual(choose(key, "off", compact), []);
      assert.equal(layer.data.motif, "");
    }
  }
  choose("sponge", "full");
  weather.pageLifetimes.hide.call(layer);
  choose("squid", "light");
  assert.equal(layer.data.paused, true);
  weather.pageLifetimes.show.call(layer);
  assert.equal(layer.data.paused, false);
  assert.equal(choose("tanjiro", "full").length, 24);
  assert.equal(layer.data.motif, "water");
  assert.deepEqual(choose("", "full"), []);
});

test("海底装饰无素材依赖和交互入口，支持系统减少动态及切后台暂停", () => {
  const css = read("sea.wxss");
  for (const motif of Object.values(motifs)) assert.ok(css.includes("." + motif + " ."), motif);
  assert.doesNotMatch(css, /url\(|@import/);
  assert.match(css, /prefers-reduced-motion:\s*reduce[\s\S]+\.tide\s*\{\s*display:\s*none/);
  assert.match(read("index.wxss"), /\.paused \.lane.*animation-play-state: paused/);
  assert.doesNotMatch(read("index.wxml"), /bind|catch|image|canvas|button/);
  assert.doesNotMatch(read("index.js"), /setTimeout|setInterval|requestAnimationFrame/);
});
