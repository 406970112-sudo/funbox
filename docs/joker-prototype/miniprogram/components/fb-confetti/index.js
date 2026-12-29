const { shouldCelebrate } = require("../../utils/ui-motion");

const COLORS = ["#2d5bff", "#ef4b38", "#f59e0b", "#22c55e", "#7c3aed", "#ff765e"];
const GOLD = ["#ffdf6b", "#fff2b0", "#ffbf33", "#fff5db", "#f9a722"];

function buildPieces(seed, colors) {
  const pieces = [];
  for (let i = 0; i < 20; i += 1) {
    const angle = (-145 + (i / 19) * 110) * (Math.PI / 180);
    const dist = 160 + ((i * 37 + seed) % 140);
    const dx = Math.round(Math.cos(angle) * dist);
    const dy = Math.round(Math.sin(angle) * dist - 40);
    const rot = ((i * 73) % 360) + 180;
    const delay = (i % 5) * 35;
    pieces.push({
      key: `${seed}-${i}`,
      style: `--dx:${dx}rpx;--dy:${dy}rpx;--rot:${rot}deg;animation-delay:${delay}ms;background:${colors[i % colors.length]};`,
    });
  }
  return pieces;
}

Component({
  properties: {
    trigger: { type: Number, value: 0 },
    gold: { type: Boolean, value: false },
    anchored: { type: Boolean, value: false },
  },

  data: {
    active: false,
    pieces: [],
  },

  observers: {
    "trigger": function (val) {
      if (val) return this.burst();
      if (this.properties.anchored && this.data.active) {
        clearTimeout(this._timer);
        this._timer = null;
        this.setData({ active: false, pieces: [] });
      }
    },
  },

  lifetimes: {
    detached() {
      if (this._timer) clearTimeout(this._timer);
      this._timer = null;
    },
  },

  methods: {
    burst() {
      if (!shouldCelebrate()) return;
      if (this._timer) clearTimeout(this._timer);
      const seed = (this._seed || 0) + 1;
      this._seed = seed;
      this.setData({ active: true, pieces: buildPieces(seed, this.properties.gold ? GOLD : COLORS) });
      this._timer = setTimeout(() => {
        this._timer = null;
        this.setData({ active: false, pieces: [] });
      }, 1150);
    },
  },
});
