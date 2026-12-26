const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const seed = require("../config/asset-seed");
const source = require("../../frontend/scripts/mini-asset-source.cjs");
const { LULU_THEMES } = require("../utils/lulu-themes");

const read = file => fs.readFileSync(path.join(__dirname, "../components/fb-lulu-weather", file), "utf8");
const styles = item => Object.fromEntries(item.style.split(";").map(rule => {
  const [key, value] = rule.split(":");
  return [key, parseFloat(value)];
}));

test("噜噜系列的五种天气支持全屏和卡片，首屏可见，轻量时减速减量，关闭时移除", t => {
  let weather;
  global.Component = options => { weather = options; };
  t.after(() => { delete global.Component; });
  require("../components/fb-lulu-weather");
  const layer = { data: { ...weather.data }, setData(patch) { Object.assign(this.data, patch); } };
  const choose = (theme, motion, compact) => {
    weather.observers["theme, motion, compact"].call(layer, theme, motion, compact);
    return layer.data.drops;
  };
  const motifs = { citrus: "fruit", sakura: "petal", dream: "star", surf: "drop", sweet: "heart" };
  for (const theme of LULU_THEMES) {
    for (const compact of [false, true]) {
      const full = choose(theme, "full", compact);
      const light = choose(theme, "light", compact);
      assert.ok(light.length > 0 && light.length < full.length);
      assert.ok(full.length <= (compact ? 10 : 24));
      for (const group of [full, light]) {
        assert.ok(group.some(d => d.kind === motifs[theme.scene]), theme.scene);
        assert.equal(new Set(group.map(d => d.id)).size, group.length);
        for (const drop of group) {
          const { left, "--time": time, "--offset": offset, "--size": size, "--alpha": alpha } = styles(drop);
          assert.ok(size > 0 && size <= (compact ? 28 : 34));
          assert.ok(offset < 0 && offset > -time);
          if (!compact && left > 7 && left < 93) {
            assert.equal(drop.kind, "glint");
            assert.ok(alpha <= .25);
          }
        }
      }
      const images = new Set(full.map(d => d.src).filter(Boolean));
      if (["citrus", "sakura", "dream"].includes(theme.scene)) {
        assert.deepEqual([...images], [theme.icon]);
        assert.ok(seed[theme.icon] && fs.existsSync(source(theme.icon)));
      } else {
        assert.equal(images.size, 0);
      }
      light.forEach((drop, i) => {
        assert.ok(styles(drop)["--time"] > styles(full[i])["--time"]);
        assert.ok(styles(drop)["--alpha"] < styles(full[i])["--alpha"]);
      });
      assert.deepEqual(choose(theme, "off", compact), []);
    }
  }
  for (const other of [null, {}, { scene: "unknown" }]) assert.deepEqual(choose(other, "full"), []);
  weather.pageLifetimes.hide.call(layer);
  choose(LULU_THEMES[1], "light", true);
  assert.equal(layer.data.paused, true);
  weather.pageLifetimes.show.call(layer);
  assert.equal(layer.data.paused, false);
});

test("环境装饰不拦截点击，图片缺失时用微光代替，页面暂停和系统减少动态均生效", () => {
  const css = read("index.wxss");
  const markup = read("index.wxml");
  assert.match(markup, /<fb-asset [^>]*mode="aspectFit"[^>]*>\s*<view class="glint fallback"/);
  assert.doesNotMatch(markup, /<image|<canvas|bind|catch/);
  assert.doesNotMatch(read("index.js"), /setTimeout|setInterval|requestAnimationFrame/);
  assert.doesNotMatch(css, /url\(/);
  assert.match(css, /pointer-events: none/);
  assert.match(markup, /paused \|\| !active/);
  assert.match(css, /\.paused \.lane.*\.paused \.mote.*\.paused \.accent.*animation-play-state: paused/);
  assert.match(css, /prefers-reduced-motion: reduce.*display: none/);
});
