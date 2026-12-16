// This layer is shared by all three panels and stays clear of the native tab bar.
function createWeather({
  PI,
  T,
  abs,
  alpha,
  arc,
  ball,
  bow,
  c,
  candy,
  colors,
  cos,
  cut,
  dot,
  enamel,
  fill,
  flower,
  flyingBat,
  gardenPlant,
  ghost,
  glow,
  goose,
  group,
  guppy,
  haze,
  heartLine,
  idx,
  line,
  magpie,
  maple,
  max,
  min,
  path,
  plane,
  polar,
  rect,
  repeat,
  ripple,
  silkLamp,
  sin,
  star,
}) {
  const phase = (v) => v - Math.floor(v);
  const hash = (x, k = 0) => phase(43758.5453123 * sin(12.9898 * x + 78.233 * k + 3.2));
  const clamp = (v) => max(0, min(1, v));
  const fadeIn = (p, r = 0.12) => clamp(min(p, 1 - p) / r);
  const ease = (v) => {
    v = clamp(v);
    return v * v * (3 - 2 * v);
  };
  function shades(a, b, x0 = 0, y0 = -6, x1 = 4, y1 = 7) {
    let g = c.createLinearGradient(x0, y0, x1, y1);
    g.addColorStop(0, a);
    g.addColorStop(1, b);
    return g;
  }
  function taper(pts, a, b, width) {
    let p = pts[0],
      q = pts[pts.length - 1],
      g = c.createLinearGradient(...p, ...q);
    g.addColorStop(0, a + "00");
    g.addColorStop(0.4, a + "7a");
    g.addColorStop(0.86, b + "e6");
    g.addColorStop(1, b + "00");
    path(pts, g, width);
  }
  function trail(fn, p, len, col, col2, thick, spark = false) {
    let pts = [];
    repeat(27, (i) => pts.push(fn(p - len * (1 - i / 26))));
    taper(pts, col, col2, thick);
    if (spark)
      repeat(9, (i) => {
        let a = i / 9;
        alpha(1 - a, () => ball(...fn(p - a * len), 0.8 * (1 - a) + 0.43, col2));
      });
  }
  function gleam(x, y, r, col, rot = 0) {
    glow(x, y, 2.65 * r, col + "5a");
    group(x, y, r, rot, () => {
      fill("M0-1.2Q.08-.12 .88 0Q.08 .1 0 1.2Q-.08 .1-.88 0Q-.08-.12 0-1.2", col);
      ball(0, 0, 0.21, "#fffce7");
    });
  }
  function dewdrop(x, y, s, a = 0) {
    group(x, y, s, a, () => {
      fill(
        "M0-6C1-4 4-.8 4 2C4 7.33-4 7.33-4 2C-4-.8-1-4 0-6",
        shades("#baf9fd", "#19adc8"),
        "#4bb9cb",
        0.44,
      );
      dot(-1.6, 0.43, 0.85, 1.63, "#ffffffed", 0.43);
    });
  }
  function bamboo(x, y, s, a, shade = 0) {
    group(x, y, s, a, () => {
      let tones = [
        ["#b6db52", "#12835e"],
        ["#90db91", "#088b76"],
        ["#68ce8b", "#056653"],
      ];
      let [l, d] = tones[shade % 3];
      fill("M-11 1Q-4-7 12-1Q5-.3 1 1.9Q-6 5-11 1", shades(l, d, -3, -3, 0, 4));
      line("M-11 1Q-2-1 8-1", "#fff7c9b0", 0.64);
    });
  }
  function petal(x, y, s, a, col, hi = "#fff4de") {
    group(x, y, s, a, () => {
      fill("M-6-2Q-3-9 1-6Q6-7 7-3Q8 3-2 7Q-6 4-6-2Z", shades(hi, col, -4, -7, 3, 4));
      fill("M-6-2Q-4 1 0 1L-2 7Q-6 4-6-2Z", col + "9b");
      line("M-5-3Q-3-6 0-5", "#fff7", 0.73);
    });
  }
  function blossom(x, y, s, a, col = "#ffb42b") {
    group(x, y, s, a, () => {
      repeat(4, () => {
        c.rotate(PI / 2);
        fill("M0 0C-6 0-7-9-1-8Q4-8 0 0", shades("#ffeaa1", col, 0, -8, 0, -1));
      });
      ball(0, 0, 1.65, "#bc641e");
      ball(-0.52, -0.67, 0.68, "#fff5a4");
    });
  }
  function premiumHeart(x, y, r, a = 0, tint = "#ed4368") {
    group(x, y, r, a, () => {
      fill("M0 8C-15-2-6-11 0-5C6-11 15-2 0 8", shades("#ffa5ae", tint));
      dot(-3.9, -3.4, 1.85, 0.83, "#fff9", -0.63);
    });
  }
  function flightDove(x, y, s, p) {
    group(x, y, s, -0.1, () => {
      let g = shades("#fff", "#d5dff0", 0, -9, 0, 5);
      for (let i = 0; i < 2; i++) {
        if (i === 1) {
          fill("M-6 0L-14-2L-12 4L-5 2C3 7 6 0 10-1L7-2Q7-6 4-5L-1-2Z", g, "#bf8b64", 0.56);
          ball(5.4, -3, 0.66, "#7b4932");
        }
        group(-1, 0.4, i ? 0.96 : 0.81, i ? -0.1 : 0.5, () => {
          c.scale(1, 0.18 + 0.85 * sin(p + i * 0.7));
          fill("M5 0Q3-9-11-15L-8-10L-12-12L-8-7L-11-8Q-7 2 2 2", i ? g : "#f8edd3", "#cf9b63", 0.7);
        });
      }
    });
  }
  // Full motion loops every 16 seconds. Stagger each panel's starting phase.
  function buildAmbient(w, h, layer, scroll, j, q, t, l) {
    let f = phase(t / (l === 1 ? 32 : 16) + j * 0.09375),
      a = f * T;
    const id = idx;
    function many(n, fn) {
      repeat(Math.round(n * (l === 1 ? 0.55 : 1) * min(1.28, max(0.85, h / 695))), fn);
    }
    function rain(n, fn, rate = 2, up = false) {
      many(n, (i) => {
        let p = phase(f * (rate + (i % 3)) + hash(i, 4));
        let x = 12 + 366 * hash(i, 3),
          y = (up ? 1 - p : p) * (h + 44) - 22,
          z = 0.51 + 0.52 * hash(i, 2);
        let wind = sin(a * ((i % 2) + 1) + p * T + 5 * i);
        if (i % 6 < 2) x = i % 6 === 0 ? 11 : 379;
        alpha(fadeIn(p, 0.055), () => fn(x, y, z, i, p, wind));
      });
    }
    let rows = [];
    for (let [, y, , height] of layer.bounds)
      for (let lineY of [y, y + height]) {
        let yy = lineY - scroll;
        if (yy < 15 || yy > h - 4 || rows.some((v) => abs(v - yy) < 22)) continue;
        rows.push(yy);
      }
    rows.sort((a, b) => a - b);
    // Weight nearby card edges so that wakes follow the layout while scrolling.
    function seam(slope) {
      let y = h * slope;
      let z = 0.044,
        total = y * z;
      for (let row of rows) {
        let weight = Math.exp(-((row - y) ** 2) / (h * 0.043) ** 2);
        z += weight;
        total += weight * row;
      }
      return total / z;
    }
    const lanes = [0.116, 0.335, 0.56, 0.782, 0.934].map(seam);
    function beat(i, k = 1) {
      return phase(f * k + hash(i, 18));
    }
    function pulse(n, col, k = 2) {
      many(n, (i) => {
        let v = 0.5 + 0.5 * sin(i + a * (k + (i % 3)));
        alpha(0.27 + 0.59 * v, () =>
          gleam(
            w * hash(i, 8),
            h * hash(i, 9),
            1.32 + v * (1.86 + 1.12 * hash(i, 11)),
            col[i % col.length],
            0.24 * sin(a + i),
          ),
        );
      });
    }
    const ctx = {
      w,
      h,
      rows,
      lanes,
      seam,
      f,
      a,
      beat,
      many,
      rain,
      pulse,
      l,
      q,
      j,
      scroll,
    };
    [
      winterStars,
      milkyWay,
      lightMarket,
      midnightSpells,
      balloonPark,
      roses,
      tulips,
      forest,
      hugs,
      chalk,
      heights,
      newYears,
      drizzle,
      workshop,
      river,
      laurel,
      parade,
    ][id](ctx);
  }
  function river({ w, h, a, f, rain, many, lanes, q, l }) {
    const strength = 1 + sin(PI * q) * 0.26;
    for (let i = 0; i < 5; i++) {
      let direction = i % 2 === 0 ? 1 : -1,
        dy = lanes[i],
        ph = a * (2 + (i % 2)) + i * 4;
      c.save();
      c.globalAlpha *= i === 2 ? 1 : i === 4 ? 0.61 : 0.85;
      let head = 0.5 + 0.64 * sin(a * (1 + (i % 2)) + i * 2.19);
      function feather(col) {
        let tint = c.createLinearGradient(0, 0, w, 0);
        for (let z = 0; z <= 16; z++) {
          let ratio = z / 16,
            level = 0.055 + 0.945 * Math.exp(-(((ratio - head) * 2.47) ** 2));
          let v = col.length === 9 ? parseInt(col.slice(7), 16) : 255;
          tint.addColorStop(
            ratio,
            col.slice(0, 7) +
              Math.round(level * v)
                .toString(16)
                .padStart(2, "0"),
          );
        }
        return tint;
      }
      let fn = (p, k = 0) => [
        direction > 0 ? w * p : w * (1 - p),
        dy + (7 + (i % 2) * 5) * sin(8 * p - ph + k * 0.15) + 3.7 * sin(p * 18 + ph * 0.5 + k * 0.33) + 2 * k,
      ];
      let silk = i === 2;
      if (silk) {
        let cols = ["#007e72", "#d69625", "#e65c45", "#fff4cb", "#287cb3"];
        for (let k = 0; k < 5; k++) {
          let pts = [];
          repeat(84, (b) => {
            let [x, y] = fn(b / 83);
            pts.push([x, y + 3.6 * cos(b * 0.18 + ph * 0.5 + k * 1.25)]);
          });
          alpha(0.53, () => path(pts, cols[k], 1.12));
        }
      } else {
        let g = feather("#17be9a30");
        let surfPts = [];
        repeat(81, (b) => surfPts.push(fn(b / 80)));
        fill(
          "M" +
            surfPts.map((v) => v.join(" ")).join("L") +
            "L" +
            surfPts
              .slice()
              .reverse()
              .map((v) => [v[0], v[1] + 5].join(" "))
              .join("L") +
            "Z",
          g,
        );
        for (let k = 0; k < 4; k++) {
          let p = [];
          repeat(81, (b) => p.push(fn(b / 80, k)));
          path(p, feather(["#19a88aa0", "#fffeffec", "#26c4bca4", "#30aece4a"][k]), k === 1 ? 1.54 : 0.9);
        }
      }
      repeat(l === 0 ? 2 : 1, (k) => {
        let p = phase(f * (3 + (i % 2)) + k * 0.49 + i * 0.371);
        const [x, y] = fn(p);
        alpha(fadeIn(p, 0.04) * (silk ? 1 : 0.34 + 0.66 * Math.exp(-(((x / w - head) * 2.47) ** 2))), () => {
          trail(fn, p, 0.093, "#22c5b5", silk ? "#f6ac27" : "#00a185", 1.5);
          gleam(x, y, 2.3 + 1.4 * sin(a * 8 + i + k), "#fff6b1");
          if (!silk)
            repeat(5, (z) => {
              let t = phase(f * 12 + z * 0.2);
              alpha(0.83 * sin(t * PI), () =>
                enamel(
                  x - direction * t * (8 + z * 3),
                  y - ((z % 3) + 1) * 13 * t * (1 - t),
                  1.11 + (z % 3) * 0.38,
                  1.7 + (z % 3) * 0.48,
                  "#37cebd",
                  "#fff",
                  "#039d9d",
                  -0.5 * direction,
                ),
              );
            });
        });
      });
      c.restore();
    }
    rain(
      35,
      (x, y, z, i, p, g) => {
        let xx = x + (i % 6 < 2 ? 7 : 39) * g;
        let n = sin(a * 3 + i);
        alpha(((0.45 + 0.38 * z) * strength) / 1.24, () =>
          bamboo(xx, y, z * (0.81 + 0.24 * n), i + g * 1.3 + a * (i % 2 ? 1 : -1), i),
        );
        if (i % 4 === 0) dewdrop(xx + 7, y + 8, z * 0.45, 0.62 * g);
      },
      1,
    );
    many(19, (i) => {
      let p = phase(f * 3 + i * 0.57);
      alpha(0.72 * sin(p * PI), () => ripple(w * hash(i, 2), h * hash(i, 3), p, 15, "#2fbbaa"));
    });
  }
  function newYears({ w, h, f, a, many, pulse, lanes, l }) {
    let colors = ["#ed8751", "#5865ee", "#ffaf1d", "#f86b91", "#468acf"];
    let pos = [0.17, 0.77, 0.5, 0.08, 0.68, 0.32, 0.9];
    for (let i = 0; i < 7; i++) {
      let v = phase(f * 3 + (i * 3) / 7 + 0.39),
        x = w * pos[i],
        y = lanes[i % 5] - (i % 2 ? 8 : 3),
        r = 32 + 13 * hash(i, 1);
      if (v > 0.87) continue;
      let col = colors[i % 5],
        dx = 8 * sin(i * 17);
      if (v < 0.27) {
        let t = v / 0.27,
          fn = (p) => [x + dx * (p - 1), y + 100 * (1 - p) ** 2];
        alpha(min(1, 5 * t), () => {
          trail(fn, t, 0.27, col, "#ffaa3e", 1.3, true);
          gleam(...fn(t), 3.1, "#ffc251");
        });
      } else {
        let t = (v - 0.27) / 0.6,
          n = 1 - (1 - t) ** 3,
          fade = 1 - ease(t ** 1.1);
        if (t < 0.2) alpha(1 - 5 * t, () => glow(x, y, 22, "#ffb427b6"));
        repeat(l === 0 ? 27 : 15, (k) => {
          let ang = (T * k) / (l === 0 ? 27 : 15),
            len = r * (k % 3 === 0 ? 0.64 : 1) * (0.84 + 0.23 * hash(k, i));
          let end = x + len * n * cos(ang),
            ey = y + len * n * sin(ang) + 18 * t * t;
          let cn = k % 3 === 0 ? "#fda91b" : col;
          alpha(0.82 * fade, () => {
            let p = max(0, n - 0.34 * (1 - t));
            path(
              [
                [x + p * len * cos(ang), y + p * len * sin(ang) + 10 * t * t],
                [end, ey],
              ],
              cn,
              k % 3 === 0 ? 1.23 : 0.93,
            );
            if (k % 3 === 1) gleam(end, ey, 1.48 + sin(k + i + 12 * t), cn);
            else ball(end, ey, 1.4, cn);
          });
        });
      }
    }
    pulse(26, ["#fd9d15", "#9e91f0", "#ffb69e"], 4);
    many(14, (i) => {
      let p = phase(f * (1 + (i % 3)) + hash(i)),
        y = h * p;
      alpha(0.62 * fadeIn(p), () =>
        group(w * hash(i, 2) + 13 * sin(p * T + i), y, 0.56 + hash(i, 4) * 0.38, i + a, () => {
          line("M0-8C-9-5 6-3 0 0C-6 2 4 5-2 9", colors[i % 5], 1.9);
          line("M-3-5L0-3M-2 2L1 5", "#fff9", 0.7);
        }),
      );
    });
  }
  function drizzle({ a, w, h, f, rain, rows, many, lanes }) {
    let tilt = 0.22 + 0.085 * sin(a * 2);
    many(118, (i) => {
      let p = phase(f * (5 + (i % 4)) + hash(i, 6)),
        y = h * p,
        x = w * hash(i, 2) + h * (0.5 - p) * tilt * 0.47 + 8 * sin(a * 2);
      let length = 6 + hash(i, 1) * 16;
      let col = i % 3 ? "#4395a4" : "#72aaa6";
      let g = shades(col + "00", col, x, y, x - tilt * length, y + length);
      alpha(0.39 + hash(i, 7) * 0.35, () =>
        path(
          [
            [x, y],
            [x - tilt * length, y + length],
          ],
          g,
          0.8 + 0.62 * hash(i, 3),
        ),
      );
    });
    for (let k = 0; k < rows.length; k++) {
      let y = rows[k];
      for (let i = 0; i < 3; i++) {
        let p = phase(f * (4 + i) + hash(k + i * 100, 1)),
          x = 15 + ((w - 30) * (i + 0.12 + 0.78 * hash(k + i * 14, 3))) / 3;
        if (p < 0.36) {
          let n = 1 - p / 0.36;
          alpha(0.71 * (1 - n), () => dewdrop(x + tilt * n * 76, y - 76 * n, 0.54, -tilt * -1));
        } else {
          let t = (p - 0.36) / 0.64;
          ripple(x, y + 1, t, 16 + 8 * hash(i, k), "#53a7a0");
          if (t > 0.16) ripple(x, y + 1, (t - 0.16) / 0.84, 12, "#62a6bc");
          if (t < 0.22)
            for (let d of [-1, 1])
              dot(x + (d * 5 * t) / 0.22, y - sin((PI * t) / 0.22) * 4, 1, 1.6, "#67b9b5", 0.57 * d);
        }
      }
    }
    rain(
      17,
      (x, y, z, i, p, k) => alpha(0.66, () => bamboo(x + k * 21, y, z * 0.82, 1.28 + sin(17 * p + i), i)),
      1,
    );
    for (let i = 0; i < 2; i++) {
      let t = phase(f + i * 0.49 + 0.1),
        x = -48 + 490 * t,
        y = lanes[1 + i * 2] + sin(t * T) * 45;
      group(x, y, 1, 0.39 * cos(t * T), () => {
        for (let d of [1, -1])
          group(0, 0, 1, 0, () => {
            c.scale(1, d * 0.9 * sin(a * 19 + i));
            fill("M3 0Q2-9-10-16Q-4-6-6-1Z", "#224958");
          });
        fill("M-4 0L-20-5L-10 0L-18 5L-2 2Q6 4 11 0L8-1Q5-4 2-2Z", "#163543");
        dot(2, 1, 4.3, 1.41, "#f5f6dd");
      });
    }
  }
  function workshop({ w, h, a, f, lanes, many, beat }) {
    function brass(x, y, s, r, col) {
      group(x, y, s, r, () => {
        let metal = shades(col[0], col[1], -5, -12, 8, 13);
        c.save();
        c.lineWidth = 3.35;
        c.strokeStyle = metal;
        repeat(10, () => {
          c.rotate(T / 10);
          rect(-1.8, -14, 3.6, 4, metal);
        });
        c.restore();
        for (let k = 0; k < 5; k++) group(0, 0, 1, (T * k) / 5, () => rect(-1.34, -9.7, 2.68, 8, metal));
        arc(0, 0, 10.5, 0, T, metal, 3.15);
        arc(0, 0, 4, 0, T, metal, 2.3);
        arc(0, 0, 9.4, -2, -0.5, "#fff9", 0.9);
      });
    }
    for (let k = 0; k < 5; k++) {
      let y = lanes[k],
        d = k % 2 ? -1 : 1,
        x = d > 0 ? 13 : w - 13;
      if (k === 1 || k === 4) continue;
      if (k === 2) {
        d = -1;
        x = w - 13;
      }
      let f0 = phase(f * 3 + k * 0.39);
      alpha(0.75, () => {
        let metalA = ["#7397a7", "#1d4661"],
          metalB = ["#ffca65", "#d55a17"];
        brass(x, y - 7, 0.88, a * 2, metalA);
        brass(x + d * 15.2, y + 5, 0.68, -a * 2 + 0.33, metalB);
        group(x + d * 16, y + 5, 1, 0, () => {
          c.scale(d, 1);
          let extent = 112 + ((55 * k) % 150);
          path(
            [
              [12, 0],
              [extent, 0],
            ],
            "#a87b453d",
            1.16,
          );
          let tx = f0 * (extent - 14) + 14;
          if (f0 < 0.88) {
            let g = shades("#ff8b0000", "#ff991a", tx - 34, 0, tx, 0);
            path(
              [
                [tx - 34, 0],
                [tx, 0],
              ],
              g,
              1.6,
            );
            gleam(tx, 0, 3.2 + cos(a * 26), "#ff8a00");
            repeat(10, (i) => {
              let t = phase(f * 17 + i * 0.37),
                vx = 3 + hash(i, k) * 23,
                vy = hash(i * 3, k) * 28 + 6;
              alpha(1 - t, () =>
                path(
                  [
                    [tx - t * vx, -vy * t + 17 * t * t],
                    [tx - (t + 0.23) * vx, -vy * (t + 0.23) + 17 * (t + 0.23) ** 2],
                  ],
                  i % 2 ? "#ff7900" : "#ffb335",
                  1.23,
                ),
              );
            });
          }
        });
      });
    }
    many(23, (i) => {
      let p = beat(i, 2 + (i % 2));
      alpha(0.64 * fadeIn(p), () =>
        group(hash(i, 3) * w + 4 * cos(T * p + i), h * (1 - p), 0.53 + 0.46 * hash(i), a + i, () => {
          if (i % 4 === 0) {
            let pts = [];
            repeat(7, (j) => pts.push([6 * cos((j * T) / 6), 6 * sin((j * T) / 6)]));
            path(pts, "#bb7736", 2);
            ball(0, 0, 2, "#f3bd58");
          } else star(0, 0, 2.3 + hash(i, 6) * 1.75, "#ec9220", 4);
        }),
      );
    });
  }
  function laurel({ w, h, a, f, rain, pulse, many, lanes }) {
    rain(
      35,
      (x, y, z, i, p, k) => {
        x += k * (i % 6 === 0 ? 7 : 28);
        if (i % 3 === 1) alpha(0.62, () => petal(x, y, z * 0.69, i + a * 2, "#efa41f", "#ffeb88"));
        else alpha(0.76, () => blossom(x, y, z * 0.77, i + a));
      },
      1,
    );
    many(7, (i) => {
      let t = phase(f * (1 + (i % 2)) + i * 0.3861),
        y = h * (1.04 - 1.12 * t);
      let x =
        [17, 342, 179, 96, 258, 369, 223, 25][i % 8] +
        (i % 8 === 0 ? 7 : 16) * sin(a * 2 + i * 4) +
        6 * cos(T * t * 2 + i);
      let s = 0.68 + hash(i, 4) * 0.49;
      alpha(0.84 * fadeIn(t, 0.11), () =>
        group(x, y, s, 0.12 * sin(3 * a + i), () => {
          glow(0, 1, 23, "#ffb01dc9");
          let g = shades("#e4451e", "#ffdc53", 0, -10, 0, 9);
          fill("M-8-10Q0-13 8-10L6 8Q0 12-6 8Z", g, "#ed751b", 0.66);
          line("M-4-10L-3 8M4-10L3 8", "#fff6a79a", 0.72);
          dot(0, 8, 5.9, 1.69, "#b63c16");
          dot(0, 6.6, 1.88, 3.5 + sin(9 * a), "#fffbbe");
        }),
      );
    });
    pulse(27, ["#ffc33b", "#ffa315", "#ffc760"], 3);
    for (let i = 0; i < 3; i++) {
      let x = (i % 2 === 0 ? 1 : -1) * (62 + 31 * sin(i + a)) + (i % 2 ? w : 0);
      alpha(0.48, () => haze(x, lanes[i + 1] + 7 * sin(a + i), 0.83, "#f2b23e83"));
    }
  }
  function parade({ w, h, a, f, rain, lanes }) {
    for (let i = 0; i < 3; i++) {
      let base = lanes[i * 2],
        d = i % 2 === 0 ? 1 : -1;
      let fn = (p) => [
        d === 1 ? p * w : w - p * w,
        base + 16 * sin(8 * p - 2 * a + i * 3) + 5 * sin(15 * p + a),
      ];
      let top = [],
        bottom = [];
      repeat(95, (k) => {
        let p = k / 94,
          [x, y] = fn(p);
        let width = 2 + 4 * cos(p * 7 + a) ** 2 + 3 * abs(p - 0.5);
        top.push([x, y]);
        bottom.push([x, y + width * (0.33 + 0.67 * cos(7 * p - a))]);
      });
      let g = c.createLinearGradient(0, 0, w, 0);
      for (let [t, v] of [
        [0, "#e2201ad6"],
        [0.17, "#ff693d80"],
        [0.37, "#dd06162f"],
        [0.54, "#f45d262b"],
        [0.76, "#b8101030"],
        [1, "#df070abe"],
      ])
        g.addColorStop(t, v);
      fill(
        "M" +
          top
            .concat(bottom.reverse())
            .map((p) => p.join(" "))
            .join("L") +
          "Z",
        g,
      );
      path(top, "#efa421a3", 0.85);
      let p = phase(f * 3 + i * 0.27);
      alpha(fadeIn(p), () => {
        trail(fn, p, 0.19, "#ec4821", "#ffc11e", 1.4);
        star(...fn(p), 5.1, "#ffbd27", 5, 0.23);
      });
    }
    for (let i = 0; i < 2; i++) {
      let s = phase(f * 2 + i * 0.5);
      for (let j = 0; j < 3; j++) {
        let x = s * (w + 114) - 35 - 26 * j,
          y = (i ? 0.83 : 0.42) * h - 125 * s + 11 * j + 8 * sin(T * s * 2 + j);
        flightDove(x, y, 0.96 - 0.151 * j, a * 26 + j);
      }
    }
    rain(32, (x, y, z, i, p, g) => {
      alpha(0.69, () =>
        group(x + 20 * g, y, z, i + a * 3, () => {
          if (i % 3 === 0) star(0, 0, 6.1, "#f3ad0f", 5);
          else rect(-1.82, -4, 3.64, 8, shades("#ffaf48", "#e9251c"));
        }),
      );
    });
  }
  function winterStars({ w, a, rain, lanes }) {
    rain(
      91,
      (x, y, z, i, p, g) => {
        let xx = x + g * (i % 6 < 2 ? 7 : 26);
        if (i % 3 === 0)
          alpha(0.87, () => {
            polar(xx, y, 0.61 * z, 6, "#78bad5", a + i);
            polar(xx - 0.5, y - 0.43, 0.63 * z, 6, "#fff", a + i);
          });
        else {
          glow(xx, y, z * 6, "#76b6d699");
          dot(xx, y, z * 2, z * 2, "#fffeff");
        }
      },
      1,
    );
    for (let i of [0, 2, 4]) {
      let y = lanes[i],
        d = i === 2 ? -1 : 1,
        o = d === 1 ? 0 : w;
      group(o, y, 1, 0, () => {
        c.scale(d, 1);
        let pts = [],
          n = i === 2 ? 9 : 6;
        for (let j = 0; j <= n * 13; j++)
          pts.push([j * 2, -3 + 7 * sin((PI * j) / (n * 13)) + 1.3 * sin(a * 2 + j * 0.04)]);
        alpha(0.74, () => path(pts, "#1c7156", 0.95));
        repeat(n, (k) => {
          let [x, y] = pts[6 + 13 * k],
            p = 0.5 + 0.5 * sin(a * 5 + i + 2 * k);
          group(x, y, 1, 0.19 * cos(a * 2 + k), () => {
            rect(-1.6, 0, 3.2, 3, "#7e613d");
            let col = ["#e93840", "#ffc638", "#179869"][k % 3];
            if (p > 0.3) alpha(p, () => glow(0, 5, 11, col + "9f"));
            enamel(0, 5, 2.66, 3.9, col, "#fff", "#8e4f38");
          });
        });
      });
    }
    for (let k = 0; k < 5; k++)
      group(k % 2 === 0 ? 13 : 376, lanes[k] - 5, 0.86, 0.24 * cos(a * 3 + k), () => {
        line("M0-9V-2", "#ca7516", 1);
        ball(0, 7, 2, "#da7518");
        fill("M-7 6Q-4 4-5 0C-5-7 5-7 5 0Q5 4 7 6Z", shades("#fff4a4", "#f69207"), "#dd8517", 0.64);
        bow(0, -6, 0.54);
      });
  }
  function milkyWay({ w, h, a, f, lanes, pulse }) {
    for (let d of [-1, 1]) {
      let fn = (t) => [w * (1 + d) * 0.5 - d * (23 + 18 * sin(t * 13 + a * d) + 9 * cos(t * 20 - a)), t * h];
      for (let k = 0; k < 3; k++) {
        let pts = [];
        repeat(85, (i) => {
          let [x, y] = fn(i / 84);
          pts.push([x + k * 5 * sin(i * 0.23 + a), y]);
        });
        path(pts, k === 0 ? "#a88cdd63" : "#b494e239", k === 0 ? 1.12 : 0.79);
      }
      repeat(51, (i) => {
        let p = phase(i * 0.618 + f * (d > 0 ? 1 : -1)),
          [x, y] = fn(p);
        let wave = 0.5 + 0.5 * sin(5 * a + i);
        x += 13 * sin(i * 27 + a);
        alpha(0.32 + 0.59 * wave, () => {
          if (i % 8 === 0) gleam(x, y, 2 + 1.8 * wave, d === 1 ? "#8f68dc" : "#ee6999");
          else ball(x, y, 0.49 + 0.74 * wave, i % 2 ? "#6f64d6" : "#ee77bd");
        });
      });
    }
    for (let i = 0; i < 3; i++) {
      let t = phase(2 * f + i * 0.336),
        pct = ease(t / 0.67);
      let y = lanes[i * 2],
        x0 = 164 + 58 * sin(i * 5);
      let fn = (x) => [x, y + (0.08 * (x - x0)) ** 2 * 0.135 - 13];
      let curve = [];
      repeat(66, (j) => curve.push(fn((w * j) / 65)));
      path(curve, "#9180dd42", 0.86);
      for (let d of [-1, 1]) {
        let start = d === 1 ? 26 : w - 26;
        let track = (p) => fn(start + (x0 - start) * p),
          [x, y] = track(pct);
        let col = d === 1 ? "#716cf4" : "#ef609a";
        alpha(fadeIn(t), () => {
          trail(track, pct, 0.41, "#b88ffd", col, 1, true);
          gleam(x, y, 5 + 0.96 * sin(a * 3), col, 0.22);
        });
      }
      if (t > 0.6) {
        let q = (t - 0.6) / 0.4;
        alpha(sin(q * PI), () => {
          premiumHeart(x0, y - 13 - 17 * q, 0.98);
          glow(x0, y - 18, 18, "#f9a0c380");
        });
      }
    }
    pulse(26, ["#a190ea", "#fcc052", "#ffb4c7"]);
    let t = phase(f * 2),
      x = (w + 60) * t - 36;
    for (let k = 0; k < 3; k++)
      magpie(x - 20 * k, lanes[2] + 22 * cos(t * T) + 6 * k, 0.56 - 0.055 * k, -0.17);
  }
  function lightMarket({ w, h, a, f, lanes, many }) {
    for (let i = 0; i < 5; i++) {
      let x = i % 2 ? 375 : 13,
        y = lanes[i];
      alpha(0.88, () => {
        cut(x - 17, y - 29, 34, 62, () => silkLamp(x, y, 0.88 + 0.11 * sin(i), 0.15 * sin(a * 2 + i)));
      });
    }
    for (let k = 0; k < 4; k++) {
      let p = phase(f * (k % 2 ? 2 : 1) + 0.23 * k + 0.26),
        d = k % 2 ? 1 : -1,
        x = d === 1 ? (w + 74) * p - 37 : w + 37 - (w + 74) * p,
        y = lanes[k + 1] - 3 + 14 * cos(T * p * 2 + k) + 4 * sin(6 * a);
      group(x, y, 0.26 + 0.039 * (k % 3), 0.13 * sin(p * T * 2), () => {
        c.scale(-d, 1);
        glow(-8, 0, 44, "#ff902092");
        guppy(-5, 0, 1, 0);
        glow(-15, 0, 27, "#ffc754ac");
      });
      for (let i = 0; i < 3; i++) ripple(x - 16 * d, y + 13, phase(f * 7 + 0.33 * i), 19, "#ee9e43");
    }
    many(42, (i) => {
      let t = phase(f * (2 + (i % 2)) + hash(i, 2)),
        x = hash(i, 4) * w + 14 * cos(t * T + i),
        y = h * (1 - t);
      alpha(0.73 * fadeIn(t), () => {
        glow(x, y, 6, "#ffb33695");
        if (i % 6 === 0) fill("M" + x + " " + y + "l3 4-3 4-3-4Z", "#eb522c");
        else ball(x, y, 1.12 + 0.87 * cos(i * 2 + a), "#f99815");
      });
    });
  }
  function midnightSpells({ w, h, a, f, lanes, many, pulse }) {
    many(12, (i) => {
      let d = i % 2 === 0 ? -1 : 1,
        p = phase(f * (1 + (i % 3)) + hash(i, 2));
      let x = (d > 0 ? p : 1 - p) * (w + 50) - 25,
        y = hash(i, 3) * h + 24 * sin(T * p * 2 + i) + 6 * cos(T * p * 7);
      alpha(0.78, () =>
        group(x, y, 0.54 + 0.48 * hash(i), 0.27 * cos(T * p * 2 + i), () => flyingBat(0, 0, 1, a * 19 + i)),
      );
    });
    for (let i = 0; i < 5; i++) {
      let t = phase(f * 2 + 0.227 * i),
        side = i % 2 === 0 ? -1 : 1,
        d = sin(PI * t);
      let x = side === 1 ? w + 8 - 27 * d : -8 + 27 * d,
        y = lanes[i] + 17 * sin(a * 2 + i);
      alpha(0.95 * fadeIn(t), () =>
        group(x, y, 0.62 + 0.29 * hash(i), side * 0.24 * d, () => {
          glow(0, 0, 21, "#9676daab");
          ghost(0, 0, 1, 0.2 * sin(a * 5));
        }),
      );
    }
    many(14, (i) => {
      let r = phase(f * 2 + hash(i)),
        x = w * hash(i, 2) + 18 * sin(a + i),
        y = h * (1 - r);
      alpha(0.63 * fadeIn(r), () => candy(x, y, 0.52 + hash(i) * 0.21, a * 2 + i));
    });
    pulse(19, ["#f38b16", "#9569ea"]);
  }
  function balloonPark({ w, h, rain, a, f, many }) {
    rain(
      14,
      (x, y, z, i, p, g) => {
        let r = 8.7 * z,
          co = colors[i % 6];
        alpha(0.81, () =>
          group(x + 17 * g, y, 1, 0.11 * cos(p * T * 2), () => {
            let curve = [];
            repeat(14, (k) => curve.push([sin(k * 0.65 + a * 3 + i) * 2.8, r * 1.16 + k * 1.79]));
            path(curve, "#91665aaa", 0.72);
            fill("M0 " + r + "l2 4h-4Z", co);
            enamel(0, 0, r, r * 1.23, co, "#fff9df", co);
            dot(-0.39 * r, -0.55 * r, 0.135 * r, 0.33 * r, "#ffffffb8", 0.42);
          }),
        );
      },
      1,
      true,
    );
    many(27, (i) => {
      let t = phase(f * (1 + (i % 2)) + hash(i, 4)),
        x = hash(i, 3) * w + 24 * sin(t * T * 2 + i),
        y = (1 - t) * h,
        r = 3.9 + 6.9 * hash(i, 1);
      let co = colors[i % 6];
      let p = phase(t * 2);
      if (p < 0.89)
        alpha(fadeIn(p, 0.09) * 0.66, () => {
          arc(x, y, r, 0, T, co + "ae", 0.8);
          arc(x, y, r * 0.97, 0.5, 2.9, "#56bee3", 1.15);
          ball(x, y, r * 0.83, co + "24");
          arc(x, y, r * 0.71, 3.64, 4.65, "#fff", 1.58);
          ball(x - r * 0.61, y - r * 0.88, 1.47, "#fff");
        });
      else {
        let v = (p - 0.89) / 0.11;
        repeat(7, (k) =>
          alpha(1 - v, () =>
            ball(x + (r + 9 * v) * cos((k * T) / 7), y + (r + 9 * v) * sin((k * T) / 7), 1.46, colors[k % 6]),
          ),
        );
      }
    });
  }
  function roses({ w, h, a, f, rain, lanes, many }) {
    rain(
      35,
      (x, y, z, i, t, g) => {
        alpha(0.72 * fadeIn(t), () =>
          group(x + g * (i % 6 < 2 ? 8 : 28), y, z, a + i, () => {
            c.scale(0.67 + 0.32 * sin(a * 4 + i), 1);
            petal(0, 0, 1.09, i + g, i % 3 ? "#e9365a" : "#a80e38", "#ff9aae");
          }),
        );
      },
      1,
    );
    for (let i = 0; i < 3; i++) {
      let p = phase(f * (i % 2 ? 1 : 2) + i / 3 + 0.08),
        d = i % 2 ? -1 : 1;
      let fn = (t) => [
        (d === 1 ? t : 1 - t) * (w + 60) - 30,
        lanes[i * 2] + 25 * sin(T * t * 1.3 + i) + 5 * sin(a * 2),
      ];
      let [x, y] = fn(p);
      c.save();
      c.setLineDash([2, 4]);
      trail(fn, p, 0.29, "#f88894", "#e04066", 1.19);
      c.restore();
      group(x, y, 0.77, d * 0.34 * cos(p * 8.16 + i), () => {
        fill("M-13-8H13V8H-13Z", shades("#fffefa", "#ffcaca"), "#cf5b6b", 0.92);
        line("M-12 7L0-2L12 7M-12-7L0 2L12-7", "#e76a76", 1);
        premiumHeart(0, 0, 0.58);
      });
    }
    many(16, (i) => {
      let t = phase(f * 3 + hash(i)),
        x = w * hash(i, 2) + 9 * sin(t * T + i),
        y = h * (1 - t);
      alpha(0.45 * fadeIn(t), () => premiumHeart(x, y, 0.47 + 0.32 * sin(a * 4 + i)));
    });
  }
  function tulips({ a, w, h, many, rain, f, lanes, pulse }) {
    let cols = [
      ["#6246c4", "#ffd0f9"],
      ["#eb5d5c", "#ffe386"],
      ["#984bb5", "#ffaad3"],
    ];
    many(10, (i) => {
      let p = phase(f * (1 + (i % 2)) + hash(i, 5));
      let cx = i % 3 === 0 ? 21 : i % 3 === 1 ? w - 20 : hash(i, 2) * w;
      let x = cx + sin(p * T * 2 + i) * 23 + cos(5 * a + i) * 13,
        y = h * (1 - p) + 14 * sin(a * 4 + i);
      let [edge, inside] = cols[i % 3];
      alpha(0.86 * fadeIn(p), () =>
        group(x, y, 0.62 + 0.41 * hash(i), 0.46 * sin(p * T * 3 + i), () => {
          for (let d of [-1, 1])
            group(0, 0, 1, 0, () => {
              c.scale(d * (0.64 + 0.34 * sin(a * 24 + i)), 1);
              fill("M0 2C2-10 15-17 13-6Q12-1 8 0C15 5 7 14 0 2Z", shades(edge, inside), edge, 0.86);
              fill("M1 1Q4-8 11-9Q10-3 1 1", inside);
              ball(6, 4, 2, inside);
              ball(9, -6, 1.1, "#fff");
            });
          dot(0, 0, 1.1, 5, "#5b2b65");
          line("M-3-7L0-4L3-7", "#743c70", 0.81);
        }),
      );
    });
    rain(
      20,
      (x, y, z, i, p, g) =>
        alpha(0.64, () => petal(x + 18 * g, y, z, i + g * 4, i % 2 ? "#be65de" : "#ff805f", "#ffe4f8")),
      1,
    );
    for (let i = 0; i < 5; i++)
      group(i % 2 ? 376 : 13, lanes[i], 0.74 + 0.08 * sin(a * 2 + i), 0.19 * cos(a * 3 + i), () => {
        line("M0 2V-16", "#62a16d", 1.57);
        bamboo(5, -3, 0.75, -0.92);
        flower(0, -18, 1, 0.13 * sin(a * 2 + i), 1);
      });
    pulse(14, ["#9748b1", "#e397ff"]);
  }
  function forest({ a, w, h, f, many, lanes, rain }) {
    for (let i = 0; i < 10; i++) {
      let p = phase(f * 2 + i * 0.321),
        x = i % 2 ? 368 - 7 * hash(i) : 20 + 7 * hash(i, 4),
        y = lanes[i % 5];
      if (i >= 5) x = 62 + 259 * hash(i, 3);
      if (p < 0.34) {
        let n = p / 0.34;
        alpha(sin(n * PI * 0.8), () => {
          dewdrop(x + 8 * sin(n * PI), y - 98 + 98 * n * n, 0.89, 0.08 * cos(n * PI));
        });
      } else {
        let t = (p - 0.34) / 0.66;
        if (t < 0.3) ripple(x, y, t / 0.3, 17, "#248a7f");
        alpha(0.87 * fadeIn(t), () => gardenPlant(x, y, 0.75 + 0.23 * sin(i), ease(t * 2.2)));
      }
    }
    rain(
      28,
      (x, y, z, i, t, g) => {
        group(x + 23 * g, y, z, i + 3 * a, () => {
          bamboo(6, 0, 0.66, 0, 1);
          bamboo(-4, 5, 0.62, 1.9, 0);
          enamel(-3, 0, 2.4, 1.8, "#df9337", "#fbc86f", "#af5924");
        });
      },
      1,
    );
    many(25, (i) => {
      let p = phase(f * 3 + i * 0.613);
      alpha(0.49 * sin(p * PI), () => dewdrop(w * hash(i, 3), p * h, 0.43 + hash(i, 4) * 0.26, 0.15));
    });
  }
  function hugs({ w, h, a, f, many, lanes }) {
    for (let i = 0; i < 6; i++) {
      let p = phase(f * 2 + i * 0.256),
        x = i % 2 ? 375 : 15,
        y = ((i + 0.57) * h) / 6;
      alpha(0.85 * fadeIn(p), () =>
        group(x, y, 0.7 + 0.29 * sin(p * PI), 0.27 * sin(a * 2 + i), () => {
          bamboo(7, 9, 0.86, -0.58);
          bamboo(-7, 7, 0.69, 0.71, 2);
          let scale = 0.7 + 0.28 * ease(p * 3);
          flower(0, 0, scale, 0.18 * cos(i + a));
        }),
      );
    }
    for (let i = 0; i < 4; i++) {
      let p = phase(f * 2 + i * 0.218);
      let x = [142, 198, 74, 268][i] + 31 * sin(a + i),
        y = lanes[i + 1] - 3;
      alpha(0.75 * fadeIn(p), () => {
        let tip = heartLine(x, y, 0.89 + 0.09 * sin(a * 6 + i), min(1, 1.85 * p), "#ea7978", 1.36);
        gleam(...tip, 2.8, "#ffc375");
        if (p > 0.53)
          alpha(sin(((p - 0.53) * PI) / 0.47), () =>
            premiumHeart(x, y, 0.78 + 0.16 * sin(9 * a + i), 0.06, "#ed5a77"),
          );
      });
    }
    many(24, (i) => {
      let t = phase(f * (1 + (i % 2)) + hash(i, 3));
      alpha(0.53 * sin(PI * t), () =>
        premiumHeart(
          hash(i) * w + 5 * cos(a * 2 + i),
          h * (1 - t),
          0.77 * hash(i, 1) + 0.24,
          0.32 * sin(i + a),
        ),
      );
    });
  }
  function chalk({ a, w, h, f, many, lanes }) {
    for (let i = 0; i < 4; i++) {
      let t = phase(f * 2 + 0.243 * i),
        d = i % 2 ? -1 : 1;
      let fn = (p) => [
        (d === 1 ? p : 1 - p) * (w + 66) - 33,
        lanes[i + 1] - 62 * (p - 0.5) + 24 * sin(p * T * 1.4 + i) + 6 * cos(a + i),
      ];
      c.save();
      c.setLineDash([3, 4]);
      trail(fn, t, 0.38, "#2d969b", "#2a8278", 1.16);
      c.restore();
      let [x, y] = fn(t);
      group(x, y, 0.78 + 0.16 * cos(i), d * (-0.15 + 0.51 * cos(t * T * 1.4 + i)), () => {
        c.scale(d, 1);
        plane(0, 0, 0.98, 0);
      });
    }
    for (let i = 0; i < 9; i++) {
      let x = 12 + (i % 2) * (w - 24),
        y = ((i + 0.56) * h) / 9;
      let t = phase(f * 2 + hash(i));
      alpha(fadeIn(t) * 0.78, () =>
        group(x, y, 0.6 + 0.27 * hash(i, 7), -0.39 + 0.6 * hash(i, 2), () => {
          if (i % 2) {
            c.save();
            c.setLineDash([44]);
            c.lineDashOffset = 44 * (1 - ease(t * 3));
            line("M-10 0L-4 7Q4-5 14-12", "#e45037", 2.77);
            c.restore();
          } else {
            star(0, 0, 10, "#f6ad36", 5);
            star(0, -0.5, 6.5, "#ffeb89", 5);
          }
        }),
      );
    }
    many(30, (i) => {
      let p = phase(f * 2 + i * 0.371);
      alpha(0.55 * fadeIn(p), () =>
        ball(
          hash(i, 2) * w + 7 * sin(i + a * 3),
          h * p,
          1 + hash(i, 9) * 0.58,
          i % 3 ? "#fabb49" : "#66bfac",
        ),
      );
    });
  }
  function heights({ a, w, f, rain, lanes }) {
    for (let i = 0; i < 3; i++) {
      let t = phase(f + i * 0.33),
        x = (1 - t) * (w + 130) - 44,
        y = lanes[i + 1] + 66 * (0.5 - t);
      repeat(5, (j) => {
        let d = j - 2;
        goose(x + abs(d) * 18, y + d * 7, 0.65 + 0.06 * abs(d), d * 2);
      });
    }
    rain(
      31,
      (x, y, z, i, p, g) => {
        let xx = x + g * (i % 6 < 2 ? 9 : 31) + 7 * cos(3 * a + i);
        alpha(0.82 * fadeIn(p), () =>
          group(xx, y, z * 0.81, 0.57 * sin(a * 3 + i) + a + i, () => {
            c.scale(0.72 + 0.27 * cos(p * 12 + i), 1);
            if (i % 4 === 0) {
              fill("M0 1Q-13-2-10-10Q-5-15 0-11Q5-15 11-10Q13-3 0 1", shades("#ffc62f", "#ee8b13"));
              line("M0 9V0L-4-10M0 0L4-10", "#c67518", 0.84);
            } else maple(0, 0, 1, 0.04);
          }),
        );
      },
      1,
    );
    for (let i = 0; i < 4; i++) {
      let x = i % 2 ? w - 10 : 11,
        y = lanes[i + 1];
      alpha(0.87, () => {
        bamboo(x, y + 12, 0.88, 0.51);
        flower(x, y, 0.78 + 0.07 * sin(2 * a + i), 0.25 * sin(a + i), 2);
      });
    }
  }

  return buildAmbient;
}
module.exports = { createWeather };
