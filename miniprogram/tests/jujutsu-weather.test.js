const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const read = file => fs.readFileSync(path.join(__dirname, "../components/fb-role-weather", file), "utf8");
const spells = { gojo: "orbit", yuji: "flash", megumi: "wake", nobara: "rose", yuta: "vow", sukuna: "shrine" };

function mount(t) {
  let component;
  const previous = global.Component;
  global.Component = options => { component = options; };
  t.after(() => {
    if (previous) global.Component = previous;
    else delete global.Component;
  });
  require("../components/fb-role-weather/index");
  const layer = {
    data: { ...component.data },
    setData(patch) { Object.assign(this.data, patch); },
    choose(key, motion, compact = false) {
      component.observers["kind, motion, compact"].call(this, key, motion, compact);
      return this.data.drops.map(({ id, style }) => ({
        id,
        ...Object.fromEntries(style.split(";").map(rule => {
          const [name, value] = rule.split(":");
          return [name.slice(2), parseFloat(value)];
        })),
      }));
    },
    hide() { component.pageLifetimes.hide.call(this); },
    show() { component.pageLifetimes.show.call(this); },
  };
  return layer;
}

test("六种术式切换后首帧错峰，轻量动效降低数量、明度和速度，海报按比例缩小", t => {
  const layer = mount(t);
  const css = read("jujutsu.wxss");
  for (const [key, motif] of Object.entries(spells)) {
    const full = layer.choose(key, "full");
    assert.equal(layer.data.flow, "spell");
    assert.equal(layer.data.motif, motif);
    assert.ok(css.includes("." + motif + " .grain") || css.includes("." + motif + " .lane .grain"));
    assert.ok(css.includes("." + motif + " .seal"));
    const light = layer.choose(key, "light");
    const poster = layer.choose(key, "full", true);
    const compactLight = layer.choose(key, "light", true);
    assert.deepEqual([full.length, light.length, poster.length, compactLight.length], [24, 10, 10, 5]);
    for (const group of [full, light, poster, compactLight]) {
      assert.equal(new Set(group.map(d => d.id)).size, group.length);
      assert.ok(group.every(d => d.id.startsWith(key) && d.offset < 0 && d.offset > -d.time));
      assert.ok(group.every(d => d.lane >= 0 && d.lane < 100 && d.alpha > 0 && d.alpha <= 1));
      assert.ok(group.some(d => d.offset < -.2 * d.time && d.offset > -.8 * d.time));
    }
    assert.ok(light.every((d, i) => d.time > full[i].time && d.alpha < full[i].alpha));
    assert.ok(poster.every((d, i) => d.size < full[i].size));
    assert.deepEqual(layer.choose(key, "off"), []);
    assert.equal(layer.data.flow, "");
    assert.equal(layer.data.motif, "");
  }

  layer.choose("gojo", "full");
  layer.hide();
  layer.choose("sukuna", "light");
  assert.equal(layer.data.paused, true);
  layer.show();
  assert.equal(layer.data.paused, false);
  layer.choose("sponge", "full");
  assert.equal(layer.data.flow, "tide");
  layer.choose("giyu", "full");
  assert.equal(layer.data.motif, "ripple");
  assert.deepEqual(layer.choose("", "full"), []);
});

test("术式点缀不加载素材、不接管点击，切后台和系统减少动态时停止", () => {
  const css = read("jujutsu.wxss");
  const markup = read("index.wxml");
  assert.match(read("index.wxss"), /@import "\.\/jujutsu\.wxss";/);
  assert.doesNotMatch(css, /url\(|@import/);
  assert.doesNotMatch(markup, /bind|catch|canvas|image|button/);
  assert.match(markup, /aria-hidden="true"/);
  assert.match(markup, /motion === 'full' && flow === 'spell'/);
  assert.match(markup, /wx:if="{{!compact}}" class="seal reflection"/);
  assert.match(css, /\.seal\s*\{[^}]*pointer-events: none/);
  assert.match(css, /\.paused \.core::after \{ animation-play-state: paused/);
  assert.match(css, /prefers-reduced-motion: reduce\) \{ \.spell \{ display: none/);
});
