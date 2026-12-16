// Negative delays keep the screen populated without a timer or per-frame setData.
function buildParticles(count, slow) {
  return Array.from({ length: count }, (_, i) => {
    const seconds = (8 + (i * 7) % 6) * (slow ? 1.6 : 1);
    const phase = (i * 0.618) % 1;
    const x = ((i * 13) % count + 0.5) * 100 / count;
    const size = 10 + (i * 3) % 11;
    return {
      id: i,
      kind: i % 4 === 0 ? "petal" : i % 3 === 0 ? "star" : "foil",
      fall: `left:${x.toFixed(2)}%;animation-duration:${seconds}s;animation-delay:-${(seconds * phase).toFixed(2)}s`,
      spin: `width:${size}rpx;height:${size}rpx;animation-duration:${3 + i % 4}s;animation-delay:-${i * 0.7}s`,
    };
  });
}

function particlesFor(level) {
  if (level === "off") return [];
  return level === "light" ? buildParticles(10, true) : buildParticles(32, false);
}

Component({
  properties: {
    motion: { type: String, value: "full" },
  },
  data: { particles: [], paused: false },
  observers: {
    motion(level) {
      this.setData({ particles: particlesFor(level) });
    },
  },
  lifetimes: {
    attached() {
      if (!this.data.particles.length && this.data.motion !== "off") {
        this.setData({ particles: particlesFor(this.data.motion) });
      }
    },
  },
  pageLifetimes: {
    hide() { this.setData({ paused: true }); },
    show() { if (this.data.paused) this.setData({ paused: false }); },
  },
});
