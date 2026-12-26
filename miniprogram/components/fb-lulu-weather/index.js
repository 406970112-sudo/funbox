// Keep detailed motifs near the gutters. Only soft glints cross card labels.
const motifs = {
  citrus: ["bubble", "fruit", "leaf", "bubble", "glint"],
  sakura: ["petal", "blossom", "petal", "leaf", "petal"],
  dream: ["star", "glint", "star", "violet", "glint"],
  surf: ["bubble", "drop", "shell", "bubble", "glint", "starfish", "bubble", "drop"],
  sweet: ["heart", "sugar", "heart", "berry", "glint", "heart", "candy", "heart"],
};

function particles(scene, compact, light) {
  const count = compact ? (light ? 3 : 8) : (light ? 7 : 18);
  const shapes = motifs[scene];
  return Array.from({ length: count }, (_, i) => {
    const center = !compact && i % 5 === 4;
    const edge = 3.5 + i * 7 % 4;
    const x = compact ? 8 + i * 37 % 85 : center ? 22 + i * 29 % 56 : i % 2 ? 100 - edge : edge;
    const kind = center ? "glint" : shapes[i % shapes.length];
    const image = kind === "star" || kind === "fruit" || kind === "blossom";
    const size = center ? 14 : (compact ? 14 : 20) + i * 11 % 14;
    const duration = ((compact ? 3 : 8) + i * .86 % (compact ? 2 : 5)) * (light ? 1.55 : 1);
    const phase = (.13 + i * .618) % 1;
    const alpha = (center ? .22 : compact ? .82 : .62) * (light ? .62 : 1);
    return {
      id: scene + i, kind,
      src: image ? "lulu/icon-" + scene + ".png" : "",
      style: [
        "left:" + x + "%", "--alt:" + (3 + i * 41 % 91) + "%",
        "--size:" + size + "rpx", "--alpha:" + alpha.toFixed(2),
        "--time:" + duration.toFixed(2) + "s", "--offset:-" + (phase * duration).toFixed(2) + "s",
      ].join(";"),
    };
  });
}

Component({
  properties: {
    theme: Object, compact: Boolean,
    active: { type: Boolean, value: true },
    motion: { type: String, value: "full" },
  },
  data: { drops: [], paused: false },
  observers: {
    "theme, motion, compact"(theme, motion, compact) {
      const scene = theme && theme.scene;
      const visible = motion !== "off" && Array.isArray(motifs[scene]);
      this.setData({ drops: visible ? particles(scene, compact, motion === "light") : [] });
    },
  },
  pageLifetimes: {
    hide() { this.setData({ paused: true }); },
    show() { if (this.data.paused) this.setData({ paused: false }); },
  },
});
