const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const seed = require("../config/asset-seed");
const source = require("../../frontend/scripts/mini-asset-source.cjs");
const { FESTIVALS } = require("../utils/festivals");
const { buildWeather } = require("../components/fb-festival/weather");

const css = fs.readFileSync(path.join(__dirname, "../components/fb-festival/weather.wxss"), "utf8");
const styles = item => Object.fromEntries(item.style.split(";").map(rule => rule.split(":")));

test("each festival pairs two online sprites with its own combination of animations", () => {
  const motions = new Set();
  for (const { id } of FESTIVALS) {
    const items = buildWeather(id, 0, "full");
    assert.deepEqual(items, buildWeather(id, 0, "full"));
    assert.equal(new Set(items.map(item => item.id)).size, items.length);
    const names = new Set();
    for (const item of items.map(styles)) {
      for (const animation of [item["--track"], item["--motif"]]) {
        assert.ok(css.includes("@keyframes " + animation + " {"), animation);
        names.add(animation);
      }
    }
    motions.add([...names].join(","));
    const sources = new Set(items.map(item => item.src));
    for (const variant of [0, 1]) {
      const src = "festival-weather/" + id + "-" + variant + ".png";
      assert.ok(sources.has(src), src);
      assert.ok(seed[src] && fs.existsSync(source(src)), src);
    }
  }
  assert.equal(motions.size, FESTIVALS.length);
});

test("weather spans the viewport, ignores touches and pauses both tracks when hidden", () => {
  assert.match(css, /\.weather\s*\{[^}]*position:\s*fixed/);
  for (const name of ["weather", "flight", "mote"]) {
    assert.match(css, new RegExp("\\." + name + "\\s*\\{[^}]*pointer-events:\\s*none"));
  }
  assert.match(css, /\.weather\.paused \.flight, \.weather\.paused \.mote\s*\{\s*animation-play-state:\s*paused/);
  assert.match(css, /@keyframes fest-fall[\s\S]*?100vh/);
  assert.match(css, /@keyframes fest-lift[\s\S]*?100vh/);
  assert.match(css, /@keyframes fest-across[\s\S]*?100vw/);
});

test("across all panels both levels cover left, center and right with fewer softer, slower motifs in light mode", () => {
  for (const { id } of FESTIVALS) {
    for (const tab of [-1, 0, 1, 2]) {
      const full = buildWeather(id, tab, "full").map(styles);
      const light = buildWeather(id, tab, "light").map(styles);
      assert.ok(full.length <= 20 && light.length < full.length, id);
      assert.deepEqual(buildWeather(id, tab, "off"), []);
      light.forEach((style, i) => {
        assert.ok(Number(style["--peak"]) < Number(full[i]["--peak"]));
        assert.ok(parseFloat(style["--duration"]) > parseFloat(full[i]["--duration"]));
      });
      for (const group of [full, light]) {
        const x = group.filter(item => item.left).map(item => parseFloat(item.left));
        assert.ok(x.some(v => v < 25) && x.some(v => v > 75), id);
        assert.ok(x.some(v => v >= 30 && v <= 70), id);
        for (const item of group) {
          const width = parseFloat(item["--size"]);
          const delay = parseFloat(item["--delay"]);
          assert.ok(width > 0 && width <= 26, id);
          assert.ok(Number(item["--peak"]) <= 0.5, id);
          assert.ok(delay < 0 && -delay < parseFloat(item["--duration"]), id);
        }
      }
    }
  }
  for (const id of ["default", "winter", "new-year", "unknown"]) {
    assert.deepEqual(buildWeather(id, 0, "full"), []);
  }
});
