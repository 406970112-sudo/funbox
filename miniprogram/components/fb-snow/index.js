function buildFlakes(count, speedScale) {
  const flakes = [];
  for (let i = 0; i < count; i += 1) {
    // Deterministic pseudo-random distribution for crisp, even Gemini-style snowfall.
    const slot = (i + 0.5) / count;
    const jitter = (((i * 37) % 19) - 9) * 0.45;
    const x = Math.max(2, Math.min(98, slot * 100 + jitter));

    const tierMod = i % 10;
    const kind = tierMod < 5 ? "far" : tierMod < 8 ? "mid" : "crystal";
    const size = kind === "far"
      ? 6 + (i % 4)
      : kind === "mid"
        ? 11 + (i % 5) * 1.4
        : 22 + (i % 3) * 4;
    const baseDur = kind === "far"
      ? 13 + (i % 5) * 1.6
      : kind === "mid"
        ? 9.2 + (i % 4) * 1.3
        : 7.6 + (i % 3) * 1.1;
    const fallDur = (baseDur / speedScale).toFixed(2);
    // Negative delay pre-populates the sky immediately on theme activation.
    const fallDelay = (-((i * 1.73) % baseDur) / speedScale).toFixed(2);
    const sway = kind === "far" ? 10 + (i % 4) * 2 : kind === "mid" ? 16 + (i % 5) * 3 : 22 + (i % 4) * 4;
    const swayDur = (3.4 + (i % 5) * 0.65).toFixed(2);
    const swayDelay = (-((i * 0.9) % 3.5)).toFixed(2);
    const alpha = kind === "far"
      ? (0.52 + (i % 3) * 0.1).toFixed(2)
      : kind === "mid"
        ? (0.74 + (i % 3) * 0.08).toFixed(2)
        : (0.82 + (i % 2) * 0.12).toFixed(2);

    flakes.push({
      id: `${kind}-${i}`,
      kind,
      fallStyle: `--x:${x.toFixed(1)}%;--fall-dur:${fallDur}s;--fall-delay:${fallDelay}s;`,
      swayStyle: `--size:${size.toFixed(1)}rpx;--sway:${sway}rpx;--sway-dur:${swayDur}s;--sway-delay:${swayDelay}s;--alpha:${alpha};`,
    });
  }
  return flakes;
}

const FULL_FLAKES = buildFlakes(30, 1);
const LIGHT_FLAKES = buildFlakes(14, 0.72);

Component({
  properties: {
    active: { type: Boolean, value: false },
    motion: { type: String, value: "full" },
    paused: { type: Boolean, value: false },
  },

  data: {
    visible: false,
    flakes: [],
  },

  observers: {
    "active, motion": function (active, motion) {
      this.syncSnow(active, motion);
    },
  },

  lifetimes: {
    attached() {
      this.syncSnow(this.data.active, this.data.motion);
    },
  },

  methods: {
    syncSnow(active, motion) {
      if (!active || motion === "off") {
        if (this.data.visible || this.data.flakes.length) {
          this.setData({ visible: false, flakes: [] });
        }
        return;
      }
      const nextFlakes = motion === "light" ? LIGHT_FLAKES : FULL_FLAKES;
      if (!this.data.visible || this.data.flakes !== nextFlakes) {
        this.setData({ visible: true, flakes: nextFlakes });
      }
    },
  },
});
