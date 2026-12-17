// The moving layer is independent of the static cover and the scroll position.
// Distribute negative delays across a whole cycle so it is visible on first paint.
const weather = {
  tanjiro:   ["rise", "water", 9],
  zenitsu:   ["sweep", "bolt", 6],
  inosuke:   ["sweep", "claw", 6],
  giyu:      ["rain", "ripple", 7],
  rengoku:   ["rise", "ember", 6],
  shinobu:   ["float", "butterfly", 12],
  uzui:      ["rise", "sound", 9],
  mitsuri:   ["fall", "flower", 10],
  muichiro:  ["sweep", "mist", 15],
  himejima:  ["rise", "beads", 12],
  sanemi:    ["sweep", "leaf", 7],
  iguro:     ["float", "scale", 10],
  kokushibo: ["float", "moon", 10],
  doma:      ["fall", "ice", 11],
  akaza:     ["rise", "compass", 9],
  nakime:    ["rain", "string", 12],
  kaigaku:   ["sweep", "storm", 6],
};

function buildWeather(kind, motion, compact) {
  const preset = weather[kind];
  if (!preset || motion === "off") return { drops: [], flow: "", motif: "" };
  const [flow, motif, pace] = preset;
  const light = motion === "light";
  const count = compact ? (light ? 5 : 10) : (light ? 10 : 24);
  const drops = [];
  for (let i = 0; i < count; i++) {
    const x = (i * 37 + 7) % 98;
    const center = x > 19 && x < 81;
    const duration = (pace + (i * 7 % 13) * .32) * (light ? 1.35 : 1) * (compact ? .72 : 1);
    const phase = (i * .618 + .1) % 1;
    const size = (i % 4 === 0 ? 34 : 14 + i * 13 % 15) * (compact ? .76 : 1);
    const strength = (center ? .46 : .82) * (light ? .7 : 1);
    drops.push({
      id: kind + i,
      style: "--lane:" + x + "%;--size:" + (size / 7.5).toFixed(2) + "vw;--time:" + duration.toFixed(2) +
        "s;--offset:-" + (duration * phase).toFixed(2) + "s;--alpha:" + strength.toFixed(2),
    });
  }
  return { drops, flow, motif };
}

Component({
  properties: { kind: String, motion: String, compact: Boolean },
  data: { drops: [], flow: "", motif: "", paused: false },
  observers: {
    "kind, motion, compact"(kind, motion, compact) {
      this.setData(buildWeather(kind, motion, compact));
    },
  },
  pageLifetimes: {
    hide() { this.setData({ paused: true }); },
    show() { if (this.data.paused) this.setData({ paused: false }); },
  },
});
