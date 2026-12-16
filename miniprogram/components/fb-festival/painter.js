const { createWeather } = require("./weather");
const { trace } = require("./path");

// Each canvas owns an independent clock. Header and weather use a 390px
// design width. Miniatures sit on the baseline 17px above the bottom edge.
// u is the phase of the idle loop in radians, q is tap progress from 0 to 1.
function createPainter(c, festival, images) {
  const idx = festival.index;
  function ellipse(x, y, rx, ry, rot, start, end) {
    if (c.ellipse) return c.ellipse(x, y, rx, ry, rot, start, end);
    c.save();
    c.translate(x, y);
    c.rotate(rot);
    c.scale(rx, ry);
    c.arc(0, 0, 1, start, end);
    c.restore();
  }
  const { sin, cos, PI, min, max, abs } = Math,
    T = 2 * PI;
  let u = 0;
  function group(x, y, s, r, fn) {
    c.save();
    c.translate(x, y);
    c.rotate(r);
    c.scale(s, s);
    fn();
    c.restore();
  }
  function alpha(a, fn) {
    c.save();
    c.globalAlpha *= a;
    fn();
    c.restore();
  }
  function grad(h, a, b) {
    let g = c.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, a);
    g.addColorStop(1, b);
    return g;
  }
  function fill(d, col, line, w = 1) {
    trace(c, d);
    if (col) {
      c.fillStyle = col;
      c.fill();
    }
    if (line) {
      c.strokeStyle = line;
      c.lineWidth = w;
      c.stroke();
    }
  }
  function line(d, col, w = 1) {
    fill(d, null, col, w);
  }
  function dot(x, y, w, h, col, r = 0) {
    c.beginPath();
    ellipse(x, y, w, h, r, 0, T);
    c.fillStyle = col;
    c.fill();
  }
  function ball(x, y, s, col) {
    dot(x, y, s, s, col);
  }
  function rect(x, y, w, h, col) {
    c.fillStyle = col;
    c.fillRect(x, y, w, h);
  }
  function repeat(n, f) {
    for (let i = 0; i < n; i++) f(i);
  }
  function star(x, y, s, col, k = 4, ang = 0) {
    group(x, y, s, ang, () => {
      let p = "M0 -1";
      repeat(k * 2, (i) => {
        let a = ((i + 1) * PI) / k,
          l = i % 2 ? 1 : k === 4 ? 0.24 : 0.45;
        p += "L" + sin(a) * l + " " + -cos(a) * l;
      });
      fill(p, col);
    });
  }
  function leaf(x, y, r, angle, col) {
    group(x, y, r, angle, () => {
      fill("M-11 1Q-3-6 11-1Q1 5-11 1", col);
      line("M-10 1L8-1", "#ffffff65", 0.55);
    });
  }
  const cycle = () => u / T,
    mod = (x) => ((x % 1) + 1) % 1,
    serif = '"STKaiti","Kaiti SC","Songti SC",serif';
  function txt(s, x, y, size, color, font = serif, weight = 900, align = "left") {
    c.save();
    c.fillStyle = color;
    c.font = weight + " " + size + "px " + font;
    c.textAlign = align;
    c.fillText(s, x, y);
    c.restore();
  }
  function glow(x, y, r, col) {
    let g = c.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, col);
    g.addColorStop(1, "#fffed000");
    ball(x, y, r, g);
  }
  const colors = ["#f66058", "#ffbc3d", "#3ec5ba", "#8b76df", "#f97698", "#53a0e9"];
  const face = (x, y) => {
    for (let d of [-1, 1]) {
      dot(x + d * 4, y, 1.23, 1.75, "#502439");
      dot(x + d * 6, y + 2.6, 1.87, 1, "#ff8b8e");
    }
    line("M" + (x - 1.6) + " " + (y + 2) + "q1.6 2.3 3.2 0", "#792e32", 1);
  };
  function heart(x, y, s, color, r = 0) {
    group(x, y, s, r, () => {
      fill("M0 8C-16-3-5-12 0-5C5-12 16-3 0 8Z", color);
      dot(-4, -3, 1, 1.6, "#ffffffab", 0.6);
    });
  }
  function magpie(x, y, s, a, crane = false) {
    group(x, y, s, a, () => {
      let flap = sin(u * 13 + x * 0.004),
        b = crane ? "#634139" : "#1c295c";
      fill("M-3-1L-20-6L-7 0L-17 2L-1 2Z", b);
      group(-1, -1, 0.87, 0.7 * flap, () => fill("M4 0Q1-11-13-13Q-7-4-3 1Z", "#7684b4", b, 0.9));
      dot(0, 0, 7, 3.8, b);
      dot(0, 1, 4.5, 2.8, "#fff7e6");
      ball(6, -2, 3, b);
      fill("M8-3L13-1L8-1Z", "#eda345");
      ball(7, -2.8, 0.59, "white");
      group(0, 0, 1, 0, () => {
        c.scale(1, flap);
        fill("M3-1Q-3-13-16-14L-11-8L-14-8Q-5 4 3 0Z", b);
        fill("M-9-9Q-3-8 0-3Q-7-4-9-9", "#fff");
      });
    });
  }
  function ghost(x, y, s, a = 0) {
    group(x, y, s, a, () => {
      fill(
        "M-11 10V-3C-11-19 11-19 11-3Q10 6 15 10Q11 13 7 9Q4 15 0 10Q-5 15-7 10Q-13 15-11 10",
        "#fffafc",
        "#bc9ad8",
        1.1,
      );
      face(0, -3);
      dot(-10, 1, 5, 2.5, "#fffafc", 0.6);
      dot(10, 1, 5, 2.5, "#fffafc", -0.6);
    });
  }
  function bat(x, y, s) {
    group(x, y, s, 0, () => {
      c.scale(1, 0.58 + 0.38 * sin(15 * u + x * 0.02));
      fill("M0-2Q4-9 14-7Q8-4 10 1Q5-2 4 4L0 6L-4 4Q-5-2-10 1Q-8-4-14-7Q-4-9 0-2", "#211735");
    });
  }
  function balloon(x, y, s, i) {
    group(x, y, s, 0.14 * cos(3 * u + i), () => {
      line("M0 10C-6 16 6 24-2 30", "#7a6364", 0.72);
      dot(0, 0, 8, 10, colors[i % 6]);
      fill("M0 9L-2 12H2Z", colors[i % 6]);
      dot(-3, -4, 1.4, 2.6, "#fff9", 0.5);
    });
  }
  function wheelRide(x, y, s) {
    group(x, y, s, 0, () => {
      line("M-16 41L0 0L16 41M-19 41H19", "#dc4645", 4);
      for (let k of [34, 28, 12]) {
        c.beginPath();
        c.arc(0, 0, k, 0, T);
        c.strokeStyle = k === 28 ? "#ffcd3e" : "#cd5647";
        c.lineWidth = 2;
        c.stroke();
      }
      repeat(10, (i) => {
        let a = (i * T) / 10 + ((u * 2) / 10) * 5,
          x = 34 * cos(a),
          y = 34 * sin(a);
        line("M0 0L" + x + " " + y, "#fff9df", 1.55);
        group(x, y, 1, 0, () => {
          fill("M-5 1H5V6Q5 10 0 10Q-5 10-5 6Z", colors[i % 5], "#fff6d9", 1);
          rect(-3, 3, 6, 3, "#fff7e5");
          ball(0, 0, 1.6, "#e75842");
        });
      });
      ball(0, 0, 8, "#fe9129");
      star(0, 0, 6, "#fffbce", 5);
    });
  }
  function mail(x, y, s, a, open) {
    group(x, y, s, a, () => {
      fill("M-15 10V-9H15V10Z", "#ffb0ad", "#c73b58", 1.25);
      if (open) fill("M-15-9L0-19L15-9", "#e78988", "#c73b58", 1);
      if (open) {
        rect(-12, -9 - 8 * open, 24, 16, "#fff8e7");
        heart(0, -4 - 8 * open, 0.66, "#ee3058");
      }
      fill("M-15-9L0 1L15-9V10H-15Z", "#fff2de", "#d97c72", 1);
      line("M-14 9L0-1L14 9", "#cf7f7a", 1);
      if (!open) heart(0, 1, 0.75, "#bd1236");
    });
  }
  function butterfly(x, y, s, a) {
    group(x, y, s, a, () => {
      for (let d of [-1, 1])
        group(0, 0, 1, 0, () => {
          c.scale(d * (0.61 + 0.38 * sin(12 * u)), 1);
          fill("M0 0C7-17 20-11 10-1C19 6 8 15 0 1Z", "#6942a6", "#482878", 0.85);
          dot(7, -4, 3, 5, "#e8a1e7", 0.7);
          ball(6, 4, 2.8, "#fea68a");
          ball(11, -7, 1, "#fff8e6");
        });
      dot(0, 0, 1.2, 6, "#471a4e");
      line("M0-4L-3-8M0-4L3-8", "#471a4e", 0.7);
    });
  }
  function sprout(x, y, s, a = 0) {
    group(x, y, s, a, () => {
      line("M0 10Q2 0-1-12", "#2c8844", 2);
      for (let d of [-1, 1])
        group(0, d > 0 ? -5 : 0, 1, 0, () => {
          c.scale(d, 1);
          fill("M0 0Q1-13 15-12Q13 1 0 0", d > 0 ? "#55a334" : "#86be37", "#338242", 0.7);
          line("M0 0L11-9", "#edf68a", 0.9);
        });
    });
  }
  function flower(x, y, s, a, n = 0) {
    group(x, y, s, a, () => {
      if (n === 1) {
        fill("M-10-10Q0-8 6-14Q14 7 1 9Q-14 8-10-10", "#e23c6a");
        fill("M-11-10Q4-7 3 9Q-10 8-11-10", "#ff8f96");
        fill("M10-11Q15 4-1 9Q0-5 10-11", "#ff5f64");
        return;
      }
      for (let k = 0; k < 3; k++)
        group(0, 0, 1 - k * 0.27, k * 0.37, () =>
          repeat(11, () => {
            c.rotate(T / 11);
            fill(
              n === 2 ? "M0 0Q-5-16 0-16Q5-16 0 0" : "M0 1Q-6-6-5-12L-2-11L0-14L2-11L5-12Q6-6 0 1",
              n === 2 ? ["#e5811b", "#ffb419", "#ffdd55"][k] : ["#d72046", "#ff5c68", "#ff9493"][k],
              n === 2 ? "#ffeb8a" : "#ffd2bd",
              0.52,
            );
          }),
        );
      ball(0, 0, 2.3, n === 2 ? "#cc6921" : "#c32c44");
    });
  }
  function plane(x, y, s, a) {
    group(x, y, s, a, () => {
      fill("M-15-10L20-2L-10 11L-6 2Z", "#fff9de", "#9b7554", 0.6);
      fill("M-6 2L20-2L-3 6L-8 12Z", "#8abfca");
      fill("M-3 5L20-2L0 12Z", "#fff");
    });
  }
  function maple(x, y, s, a) {
    group(x, y, s, a, () => {
      fill(
        "M0-14L3-7L6-9L5-3L11-6L10-2L14-1L6 4L9 7L1 6L0 12L-1 6L-9 7L-6 4L-14-1L-10-2L-11-6L-5-3L-6-9L-3-7Z",
        "#e9531f",
      );
      line("M0-10V11M-8-2L0 4L8-2", "#ffae43", 1);
    });
  }
  const paper = "#fff2cc";
  function cut(x, y, w, h, fn) {
    c.save();
    c.beginPath();
    c.rect(x, y, w, h);
    c.clip();
    fn();
    c.restore();
  }
  function arc(x, y, r, start, end, col, w = 1) {
    c.beginPath();
    c.arc(x, y, r, start, end);
    c.strokeStyle = col;
    c.lineWidth = w;
    c.stroke();
  }
  function path(points, col, w = 1) {
    c.beginPath();
    for (let p of points) c.lineTo(...p);
    c.strokeStyle = col;
    c.lineWidth = w;
    c.stroke();
  }
  function polar(x, y, s, count, col, a = 0) {
    group(x, y, s, a, () =>
      repeat(count, () => {
        c.rotate(T / count);
        line("M0-1V-10M-3-8L0-5L3-8", col, 1.2);
      }),
    );
  }
  function lamp(x, y, s, col) {
    group(x, -1, s, 0.09 * sin(u * 2 + x), () => {
      line("M0 0V" + y, paper, 1);
      group(0, y, 1, 0, () => {
        line("M0 15V34", "#ffb23b", 2);
        rect(-2, 28, 4, 10, "#ed6732");
        dot(0, 0, 24, 18, col);
        for (let r of [8, 16]) {
          c.beginPath();
          ellipse(0, 0, r, 18, 0, 0, T);
          c.strokeStyle = "#fff4b099";
          c.lineWidth = 0.8;
          c.stroke();
        }
        rect(-7, -19, 14, 4, "#ffb637");
        rect(-7, 15, 14, 4, "#ffb637");
        glow(0, 0, 20, "#ffeb776b");
      });
    });
  }
  function guppy(x, y, s, a) {
    group(x, y, s, a, () => {
      group(31, 0, 1, 0.14 * sin(3 * u), () => {
        fill(
          "M0 0Q25-53 72-26Q49-26 39-8Q71-21 82 9Q56-4 44 9T15 8Q35 37 60 30Q31 49 0 0",
          "#f76224",
          "#ffce62",
          2,
        );
        repeat(4, (i) =>
          group(i * 2, i * 2, 1, 0, () =>
            line("M0 0Q29-42 58-30M10 1Q40-9 61-6M13 4Q27 29 47 29", "#ffbd4b", 1),
          ),
        );
      });
      fill("M-18-14Q-4-47 34-37Q21-31 36-10L14 11Q18 35 38 37Q4 43-5 20", "#ff9125", "#ffdc6b", 1.6);
      fill("M-49 0C-43-33 4-41 43 0C18 29-34 39-49 0", "#f35220", "#ffdf88", 2.2);
      cut(-40, -28, 80, 57, () => {
        trace(c, "M-49 0C-43-33 4-41 43 0C18 29-34 39-49 0");
        c.clip();
        repeat(6, (i) =>
          repeat(6, (j) => arc(i * 10 - 13, j * 10 - 27 + 5 * (i % 2), 6, -PI / 2, PI / 2, "#ffd551", 1.6)),
        );
      });
      fill("M-48 0Q-46-20-23-24Q5-7-21 24Q-40 19-48 0", "#ffac30", "#ffe389", 1.8);
      ball(-30, -7, 9, paper);
      ball(-31, -7, 6, "#691726");
      ball(-33, -9, 2, "#fff");
      line("M-45 2Q-43 6-39 5M-48 2Q-58 9-50 14", "#99182a", 1.4);
      fill("M-8 4Q9-3 18 17Q2 18-8 4", paper);
    });
  }
  function goose(x, y, s, a) {
    group(x, y, s, 0.03, () => {
      let w = sin(u * 6 + a) * 7;
      path(
        [
          [-12, w],
          [-5, w * 0.4 - 2],
          [0, 2],
          [5, w * 0.4 - 2],
          [12, w],
        ],
        "#4a3027",
        1.7,
      );
      line("M-2 1L5 3", "#4a3027", 1.6);
    });
  }
  function candy(x, y, s, r) {
    group(x, y, s, r, () => {
      fill("M-5-2L-12-6V6L-5 2H5L12 6V-6L5-2Z", "#fe8326");
      ball(0, 0, 6, "#ffdc54");
      for (let i of [-1, 0, 1]) dot(i * 3, 0, 1, 5 - abs(i), "#e3426c", 0.3);
    });
  }
  function soup(x, y, s) {
    group(x, y, s, 0, () => {
      for (let i = 0; i < 3; i++)
        group(-14 + i * 14, -5 - (i === 1 ? 4 + 8 * abs(sin(3 * u)) : 0), 1, 0, () => {
          ball(0, 0, 10, "#f7dbad");
          ball(0, -1, 9, "#fffdf2");
          face(0, -2);
        });
      fill("M-26-4Q-23 9-10 13H10Q24 9 26-4Z", "#d93427");
      line("M-22 0H22M-11 13H11", "#ffc444", 2);
      flower(0, 6, 0.27, 0, 2);
    });
  }
  const milk = "#fffcf2";
  function egg(x, y, w, h, f, o = "#cb8243", a = 0, b = 1.16) {
    c.beginPath();
    ellipse(x, y, w, h, a, 0, T);
    c.fillStyle = f;
    c.fill();
    if (o) {
      c.lineWidth = b;
      c.strokeStyle = o;
      c.stroke();
    }
  }
  function bow(x, y, s, col = "#dc3537") {
    group(x, y, s, 0.1 * sin(3 * u), () => {
      for (let d of [-1, 1])
        group(0, 0, 1, 0, () => {
          c.scale(d, 1);
          fill("M0 0Q9-9 10-5L11 4Q10 7 0 1L7 8L4 8L3 11L0 0", col, "#9c342b", 0.7);
          line("M4-1L8-3", "#ff9183", 1.2);
        });
      ball(0, 0, 2.8, "#ffb836");
    });
  }
  function gear(x, y, s, a, col) {
    group(x, y, s, a, () => {
      repeat(10, () => {
        c.rotate(T / 10);
        rect(-2, -14, 4, 5, col);
      });
      egg(0, 0, 11, 11, col, null);
      ball(0, 0, 7.7, "#fff1ce");
      repeat(5, () => {
        c.rotate(T / 5);
        rect(-1.25, -9, 2.5, 10, col);
      });
      ball(0, 0, 4, col);
      ball(0, 0, 1.65, "#ffe7ab");
    });
  }
  function firework(x, y, s, t, col) {
    let q = mod(cycle() * 2 + t),
      r = 4 + 19 * q;
    alpha(sin(PI * q), () =>
      group(x, y, s, 0.18, () => {
        repeat(14, (i) => {
          c.rotate(T / 14);
          let d = r * (i % 2 ? 0.81 : 1);
          line("M0 " + d * 0.47 + "V" + d, col, 1.1);
          ball(0, d + 2.6, 0.8, col);
        });
      }),
    );
  }
  function lantern(x, y, s) {
    group(x, y, s, 0.13 * sin(3 * u + x), () => {
      glow(0, 0, 22, "#ffc83d8a");
      fill("M-6-8Q0-11 6-8L5 7Q0 10-5 7Z", grad(7, "#ff7d2b", "#ffda69"), "#ffbc73", 0.66);
      dot(0, 7, 4.8, 1.8, "#ad471d");
      dot(0, 5, 2.2, 4, "#ffffa3");
    });
  }
  function dove(x, y, s) {
    group(x, y, s, 0, () => {
      fill("M-10-3L-3-1Q4-3 7-5Q11-4 10-2L14-1L10 0Q3 6-3 2L-12 4Z", "#fff9eb", "#e9a05b", 0.65);
      group(0, 0, 1, 0.65 * sin(7 * u), () => fill("M4-1Q-1-12-14-10Q-7 3 4 1", "#fffbea", "#eca963", 0.52));
      ball(7, -3, 0.7, "#9e3429");
    });
  }
  function spring(x, y, s) {
    group(x, y, s, 0, () => {
      for (let i = 0; i < 5; i++) {
        let k = 12 + i * 9 + sin(i * 4) * 8;
        group(-9 * i, 0, 1, 0.19 * sin(u * 2 + i * 0.4), () => {
          line("M0-1Q-5 8 0 " + k, "#438765", 0.85);
          repeat(4, (t) =>
            leaf(
              t % 2 ? -5 : 0,
              k * (0.3 + 0.21 * t),
              0.52,
              (t % 2 ? 1 : -1) * 1.17,
              t % 2 ? "#79b369" : "#4b9e77",
            ),
          );
        });
      }
    });
  }
  function osmanthus(x, y, s) {
    group(x, y, s, 0.08 * sin(u * 2), () => {
      line("M10-1Q-8 9-47 19M-13 10L-30 1", "#91683d", 1.4);
      leaf(-35, 14, 0.99, -0.6, "#679352");
      leaf(-11, 14, 0.92, 0.67, "#448859");
      leaf(-20, 4, 0.76, 0.28, "#77a659");
      repeat(9, (i) =>
        group(-4 - i * 4.8, 7 + i * 1.7 + sin(i * 2) * 5, 0.84 + 0.15 * cos(i), i, () => {
          repeat(4, () => {
            c.rotate(PI / 2);
            dot(0, -2.3, 1.8, 2.58, i % 2 ? "#ffbc31" : "#f89a0e");
          });
          ball(0, 0, 1.3, "#ce6527");
        }),
      );
    });
  }
  function switchMark(x, y, s, top) {
    group(x, y, s, 0, () => {
      let b = sin(u * 2);
      switch (idx) {
        case 0:
          line("M-36 3Q-16 19 20-5", "#29775a", 2);
          repeat(9, (i) => leaf(i * 6 - 34, 5 + 6 * sin(i * 0.42), 0.74, i % 2 ? 0.8 : -1, "#207957"));
          bow(-12, 11, 0.85);
          for (let k = 0; k < 3; k++) ball(k * 6 - 4, 10 + 4 * sin(k * 3.6), 3, "#e33824");
          break;

        case 1:
          line("M-60 4Q-31 29 6-4", top ? "#ffdfac" : "#b87abc", 1);
          repeat(4, (i) =>
            star(-49 + 14 * i, 10 + 5 * sin(i), 2.2 + 1.6 * cos(i + u * 2) + 1, top ? "#ffcc7e" : "#bd80cc"),
          );
          heart(-24, 18, 0.64, "#ff6d9d");
          break;

        case 2:
          lamp(-12, 23, 0.84, "#ff5322");
          lamp(-41, 20, 0.58, "#ff9b19");
          break;

        case 3:
          for (let i = 1; i <= 4; i++) arc(8, 0, i * 10, PI / 2, PI, top ? "#ffffff80" : "#935da8aa", 0.8);
          repeat(5, (i) =>
            line(
              "M8 0L" + (8 - cos(i * 0.39) * 40) + " " + 40 * sin(i * 0.39),
              top ? "#fff8" : "#ad69c2",
              0.6,
            ),
          );
          bat(-26, 17 + 4 * b, 0.76);
          break;

        case 4:
          line("M-69-2Q-28 19 8-1", "#e8633e", 1.1);
          repeat(6, (i) =>
            group(-60 + i * 12, 3 + 6 * sin(i * 0.57), 1, 0.13 * sin(u * 3 + i), () =>
              fill("M-5 0H5L0 10Z", colors[i]),
            ),
          );
          break;

        case 5:
          line("M-64 0Q-36 24 8 0", "#e07989", 1);
          repeat(4, (i) =>
            heart(-51 + i * 14, 11 + 3 * sin(i) + b, 0.65, i % 2 ? "#e13c5a" : "#ff8697", 0.14 * b),
          );
          break;

        case 6:
        case 8:
          for (let i = 0; i < 3; i++) {
            let k = -5 - i * 16;
            line("M0-3L" + k + " " + (14 + i * 3), "#38875d", 1.35);
            leaf(k + 6, 9, 0.74, 0.84, "#449571");
            flower(k, 10 + i * 4, 0.81 - 0.1 * i, 1 + 0.14 * b, idx === 6 ? 1 : 0);
          }
          break;

        case 7:
        case 12:
          spring(0, 0, 0.85);
          break;

        case 9:
          plane(-19 + 8 * b, 15, 0.8, -0.43);
          c.save();
          c.setLineDash([2, 3]);
          line("M-65 8Q-51 28-28 19", top ? paper : "#458067", 1);
          c.restore();
          break;

        case 10:
          maple(-38, 13, 0.67, b * 0.25);
          maple(-15, 8, 1, 0.67 + b * 0.12);
          flower(-2, 15, 0.59, 0.1, 2);
          break;

        case 11:
          firework(-35, 21, 0.89, 0.23, top ? "#ffc462" : "#df9231");
          star(-12, 12, 5 + b, "#fcaf19");
          star(-56, 8, 3 - b, "#f5714b");
          break;

        case 13:
          gear(-21, 6, 1.04, 2 * u, "#244c60");
          gear(-41, 15, 0.67, -3 * u, "#f67815");
          break;

        case 14:
          repeat(6, (i) =>
            leaf(-5 - i * 7, 6 + (i % 2) * 8, 0.99, 1.28 + i * 0.14, i % 2 ? "#2d8854" : "#83b549"),
          );
          line("M-41-2Q-34 17 1-1", "#9b6831", 1.5);
          break;

        case 15:
          osmanthus(-4, 0, 0.91);
          break;

        case 16:
          star(-16, 12, 10, "#fbb129", 5, u * 0.05);
          star(-35, 19, 5, "#ef4b20", 5);
          star(-49, 9, 3, "#f3a634", 5);
      }
    });
  }
  function cast(x, y, w, a = 0.18) {
    group(x, y, 1, 0, () => {
      c.scale(1, 0.113);
      let g = c.createRadialGradient(0, 0, 0, 0, 0, w);
      g.addColorStop(0, "rgba(61,35,30," + a + ")");
      g.addColorStop(1, "rgba(55,41,26,0)");
      ball(0, 0, w, g);
    });
  }
  function sprite(i, x, b, w, r = 0) {
    const img = images[i];
    if (!img || !img.width) return;
    const h = (w * img.height) / img.width;
    group(x, b, 1, r, () => c.drawImage(img, -w / 2, -h, w, h));
  }
  function blip(x, y, s, col = "#fff5be", r = 0) {
    glow(x, y, s * 2.1, col + "70");
    group(x, y, s, r, () => fill("M0-1.18Q.07-.09 .8 0Q.06 .12 0 1.18Q-.08 .1-.8 0Q-.06-.12 0-1.18", col));
  }
  function ripple(x, y, f, w, col) {
    alpha(0.88 * (1 - f), () => {
      c.beginPath();
      ellipse(x, y, w * (0.05 + 0.95 * f), w * 0.22 * f + 0.14, 0, 0, T);
      c.strokeStyle = col;
      c.lineWidth = 0.35 + 1.2 * (1 - f);
      c.stroke();
    });
  }
  function dropArc(x, y, d, n, f, col = "#24bbbe") {
    repeat(n, (i) => {
      let t = mod(f + 0.057 * i);
      let scale = 1 + sin(i * 4) * 0.41;
      let a = (0.4 + i * 0.13) * d;
      let dy = (1 - 2 * t) * -4 * scale;
      alpha(sin(t * PI), () =>
        enamel(
          x + a * t,
          y - abs(d) * scale * 1.95 * t * (1 - t),
          0.55 + scale * 0.25,
          1.27 + 0.38 * scale,
          col,
          "#eaffff",
          "#23aea3",
          Math.atan2(dy, Math.sign(d)) - 0.5 * PI,
        ),
      );
    });
  }
  // Rotate each oar about the rower's hand and splash on the drive stroke.
  function festivalBoat(q) {
    const e = sin(PI * q),
      s = q * q * (3 - 2 * q),
      p = 7 * u + T * 3 * s;
    const x = 3.7 * sin(u * 2) + e * 3 - 1,
      y = 3.7 + 1.07 * cos(p - 0.44);
    for (let i = 0; i < 9; i++) {
      let t = mod(p / T + i * 0.2361);
      alpha(0.3 + 0.5 * sin(t * PI), () =>
        group(0, 3 + (i % 3) * 2.9, 1, 0, () => {
          let left = 39 - (i % 4) * 26 - 35 * t;
          scratch(left + 10, 0, 1.32, 0, i % 3 ? "#48b9af" : "#fff");
        }),
      );
    }
    cast(x, 4, 64, 0.26);
    group(x, y, 1, 0.012 * sin(p), () => {
      sprite(14, 0, 0, 122);
      repeat(3, (i) => {
        let a = p - 0.075 * i,
          drive = sin(a),
          z = cos(a),
          handX = -26 + i * 21.4 + 3 * z,
          handY = -16.1 - 1.3 * max(0, -drive);
        let bladeX = handX + 8.5 * z,
          bladeY = 1 + 4 * drive;
        let theta = Math.atan2(handX - bladeX, bladeY - handY);
        group(handX, handY, 1, theta, () => {
          let len = Math.hypot(bladeX - handX, bladeY - handY);
          line("M0-1.1V" + len, "#763711", 2.2);
          line("M-.36-1V" + len, "#ffd48a", 0.84);
          group(0, len - 4, 1, 0, () => {
            fill("M-.9-2Q-2.3 0-2.1 3L-1.9 5Q0 6 2 5L2.1 3Q2.4 0 .9-2Z", "#e2531d", "#943a12", 0.64);
            line("M0-1V4M-1.6 3H1.6", "#ffc634", 0.7);
          });
          enamel(0, -0.8, 2, 1.6, "#ffe9c5", "#fffce5", "#cd904e", -0.14);
        });
        if (drive > 0) {
          alpha(drive, () => {
            dot(bladeX, 1.54, 5, 1, "#61cfbe");
            dot(bladeX - 0.4, 0.87, 3.7, 0.7, "#fffde7");
          });
          if (drive > 0.2) dropArc(bladeX, 1, -8 - e * 4, 4, mod(a / T) * 1.6);
        }
      });
    });
    for (let i = 0; i < 4; i++) {
      let f = mod(p / T + i * 0.27),
        xx = 47 - f * 14 - 13 * i;
      alpha(0.77 * sin(f * PI), () => scratch(xx + 6, 5 + (i % 2) * 2, 0.86, 0, "#179b9d"));
    }
    dropArc(43 + x, 3, 13 + 7 * e, 6, mod(p / T));
    dropArc(-45 + x, 4, -14, 4, mod(p / T + 0.27), "#5bbbad");
    if (q)
      alpha(e, () => {
        dropArc(48, 3, 16, 6, q * 3);
        dropArc(-49, 3, -20, 7, q * 3);
      });
  }
  function chrysanthemumBurst(x, y, r, t, a, b) {
    if (t <= 0 || t >= 1) return;
    if (t < 0.15) {
      let s = t / 0.15;
      line("M" + x + " " + (y + 30 * (1 - s)) + "v8", a, 1);
      blip(x, y + 30 * (1 - s), 2.4, a);
      return;
    }
    t = (t - 0.15) / 0.85;
    let m = 1 - (1 - t) ** 3;
    repeat(21, (i) => {
      let phi = (i * T) / 21,
        k = (i % 3 ? 0.97 : 0.63) * r;
      let dx = k * cos(phi),
        dy = k * sin(phi);
      alpha(1 - t ** 1.3, () => {
        let f = max(0, m - 0.27 * (1 - t));
        path(
          [
            [x + dx * f, y + dy * f + 4 * t * t],
            [x + dx * m, y + dy * m + 8 * t * t],
          ],
          i % 3 ? a : b,
          0.85,
        );
        ball(x + dx * m, y + dy * m + 8 * t * t, i % 2 ? 1.04 : 0.64, i % 2 ? a : b);
      });
    });
  }
  function newDay(q) {
    let v = mod(cycle() * 2),
      time = q ? mod(q - 0.26) : v,
      hand = q ? min(1, q / 0.26) : min(1, v * 1.65);
    const y = 4.3;
    for (let i = 0; i < 2; i++)
      chrysanthemumBurst(
        i ? 44 : -45,
        -25 + i * 4,
        19,
        mod(time * 1.16 + 0.55 * i),
        i ? "#ff9424" : "#765df4",
        "#fc6587",
      );
    cast(0, 3, 48);
    sprite(11, 0, y, 85);
    let cy = y - ((350 - 185) * 85) / 619;
    egg(0.1, cy, 8.35, 8.7, "#fff3d4", "#c38939", 0, 0.5);
    group(0.1, cy, 1, 0, () => {
      repeat(12, () => {
        c.rotate(T / 12);
        rect(-0.35, -7.9, 0.74, 1.32, "#783c16");
      });
      group(0, 0, 1, -0.46 + 0.46 * hand, () => line("M0 0V-4.7", "#132451", 1.34));
      group(0, 0, 1, -T * (1 - hand), () => line("M0 1V-6.7", "#bd4323", 0.99));
      ball(0, 0, 1, "#a04e22");
    });
    if (hand >= 1) glow(0, cy, 16, "#ffd87880");
    if (q > 0.24) chrysanthemumBurst(17, -32, 15, (q - 0.24) / 0.72, "#ff9a2c", "#db5175");
  }
  function rainPond(q) {
    let e = sin(q * PI);
    cast(0, 5, 58);
    for (let i = 0; i < 3; i++) ripple(0, 3, mod(i / 3 + cycle() * 2), 58, "#4aab96");
    for (let i = 0; i < 5; i++) {
      let f = mod(cycle() * 3 + i * 0.293),
        x = [-46, 47, -55, 39, 62][i];
      if (f < 0.44) {
        let y = -43 + f * 95;
        line("M" + x + " " + y + "l-2 6", "#58aca9aa", 1.2);
      } else ripple(x, 0, (f - 0.44) / 0.56, 13, "#469995");
    }
    sprite(12, -2, 3, 76);
    alpha(0.67, () =>
      repeat(2, (i) => {
        let t = mod(cycle() * 2 + i * 0.42);
        alpha(sin(t * PI), () =>
          line("M" + (-13 + i * 12) + " " + (-25 - t * 12) + "q3 -3 0 -6t1 -5", "#ffffff", 1.58),
        );
      }),
    );
    if (q) {
      repeat(3, (i) => {
        if (q > 0.11 * i) ripple(-2, 3, q - 0.11 * i, 72, "#06877b");
      });
      magpie(-76 + q * 160, -23 - 14 * e, 0.61, 0.29 * cos(q * PI));
    }
  }
  function cone(x, y, s) {
    group(x, y, s, 0, () => {
      fill("M-5 1L-1-14H1L5 1Z", "#ff7122", "#de5911", 0.56);
      fill("M-3-4L-2-8H2L3-4Z", "#fff6dc");
      line("M-6 1H6", "#763b2a", 2);
      line("M-5 .2H5", "#ffb84a", 1);
    });
  }
  function work(q) {
    cycle();
    let e = sin(q * PI),
      x = -8 + 9 * sin(2 * u) + 13 * e;
    let cy = 4;
    cast(x, cy, 49);
    cone(-58, 3, 0.82);
    sprite(13, x, cy, 83);
    repeat(8, (i) => {
      let d = mod(i / 8 + x / 24);
      path(
        [
          [x - 37 + 38 * d, cy - 0.44],
          [x - 36.5 + 38 * d, cy - 1.5],
        ],
        "#a59886",
        0.82,
      );
    });
    repeat(10, (i) => {
      let hit = Math.max(37 + (i % 3) * 2, x + 35),
        xpos = hit + (i % 4) * 3.8 + (i >> 2) * 1.1;
      let r = 2.7 - (i >> 2) * 0.27;
      let y = 2.35 - (i >> 2) * 3 - sin(i * 2.9) * 0.5;
      enamel(xpos, y, r, r * 0.84, "#e7a359", "#ffe4af", "#95512d", 0.7 * i);
      if (q && i % 2 === 0) {
        let m = mod(q * 3 + i * 0.21);
        alpha(e * (1 - m) * 0.38, () => ball(x + 27 + m * 13, 1 - 11 * m, 1 + 2 * m, "#b88755"));
      }
    });
    if (q)
      alpha(e, () => {
        cone(-43, 2, 0.93);
        blip(-43, -14, 2.95, "#ffb01b");
      });
  }
  function midMoon(q) {
    let hop = abs(sin(2 * u)) ** 5 * 3.8 + sin(q * PI) * abs(sin(q * PI * 2)) * 5;
    let mx = 29,
      my = -24;
    glow(mx, my, 29 + 4 * sin(2 * u), "#ffcd567d");
    let g = c.createRadialGradient(mx - 4, my - 6, 1, mx, my, 17);
    g.addColorStop(0, "#fff9cf");
    g.addColorStop(1, "#ffbc3c");
    ball(mx, my, 16, g);
    arc(mx, my, 18, u, u + 2.6, "#eba841", 0.75);
    blip(mx + 18 * cos(u), my + 18 * sin(u), 2.6, "#ffd05b");
    for (let i = 0; i < 3; i++) {
      let t = mod(cycle() + 0.37 * i);
      alpha(sin(t * PI), () => lantern(-49 + 5 * sin(u + i), 5 - 40 * t, 0.52 + i * 0.09));
    }
    cast(0, 4, 44, 0.23 - 0.01 * hop);
    sprite(15, -2, 6 - hop, 73);
    group(36 + 8 * sin(u), -13, 0.41, 0, () => {
      fill("M-25 0Q-22-7-10-7C-3-22 12-16 13-8Q26-8 33 0Z", "#fffbe9", "#dd9d28", 1.3);
      line("M-22 4H13M14 4H27", "#eca73a", 1.5);
    });
    if (q) alpha(sin(q * PI) ** 0.5, () => lantern(45 + 5 * sin(T * q), 9 - 51 * q, 1.18));
  }
  function national(q) {
    let e = sin(q * PI);
    for (let d of [-1, 1])
      group(d * 30, -4, 1, 0, () => {
        c.scale(d, 1);
        repeat(3, (i) => {
          let p = [];
          repeat(39, (k) => p.push([k * (0.87 + 0.14 * e), -k * 0.29 + 5 * sin(0.15 * k + u * 2) + i * 1.7]));
          path(p, i === 1 ? "#eb3322" : i ? "#c92422" : "#ffad41", i === 1 ? 3.3 : 1);
        });
      });
    let t = cycle();
    repeat(q ? 5 : 2, (i) => {
      let a = mod((q || t) + i * 0.223);
      alpha(min(1, a * 10, (1 - a) * 10), () =>
        dove(148 * a - 74, -16 - 25 * sin(PI * a) + 3 * sin(i), 0.62 + 0.15 * cos(i)),
      );
    });
    cast(0, 4, 55);
    sprite(16, 0, 4, 99);
  }
  function scene(l, q) {
    if (l === 2) q = 0;
    c.imageSmoothingEnabled = true;
    c.imageSmoothingQuality = "high";
    const list = [
      sleighScene,
      pairScene,
      carpScene,
      catScene,
      flightScene,
      loveScene,
      bouquetScene,
      gardenScene,
      hugScene,
      schoolScene,
      autumnScene,
      newDay,
      rainPond,
      work,
      festivalBoat,
      midMoon,
      national,
    ];
    list[idx](q);
  }
  function enamel(x, y, w, h, base, light, shadow, rot = 0) {
    group(x, y, 1, rot, () => {
      c.scale(1, h / w);
      let g = c.createRadialGradient(-w * 0.37, -w * 0.48, 0, 0, 0, w);
      g.addColorStop(0, light);
      g.addColorStop(0.36, base);
      g.addColorStop(0.91, shadow);
      g.addColorStop(1, base);
      ball(0, 0, w, g);
    });
  }
  function scratch(x, y, s, a, col) {
    group(x, y, s, a, () => fill("M-15 0Q-9-1-3-.55Q6 .4 15-.5Q5 1.1 0 .6Q-8-.36-15 0", col));
  }
  function sleighScene(q) {
    let x = 18 * sin(u),
      y = -1.8 + 4.5 * cos(2 * u),
      e = sin(q * PI);
    if (q) {
      x += e * 8;
      y -= 2.1 * e;
    }
    cast(x, 4, 44, 0.11);
    repeat(16, (i) => {
      let t = mod(cycle() * 4 + i * 0.368);
      alpha(sin(PI * t) ** 0.5, () =>
        blip(x - 19 - 37 * t, -1 - 6 * sin(PI * t) + 3 * sin(i), 0.85 + 0.9 * abs(cos(i + u)), "#eaaa35"),
      );
    });
    if (q)
      repeat(3, (i) => {
        let a = min(1, max(0, (q - 0.08 * i) * 2));
        alpha(min(1, 5 * (1 - q), a * 3), () =>
          sprite(
            17,
            -45 + i * 18 + 4 * sin(a * 4),
            4 - 22 * (1 - a) - 4 * abs(sin(PI * 2 * a)) * (1 - a),
            14 + i * 1.2,
            0.5 * cos(a * 5) * (1 - a),
          ),
        );
      });
    sprite(0, x, y, 68, 0.047 * sin(2 * u));
    glow(x + 30, y - 21, 4 + 1.5 * sin(4 * u), "#ff592ba8");
  }
  function pairScene(q) {
    let t = q ? min(1, q * 1.65) : 0.5 + 0.5 * sin(u * 2 - 0.8);
    for (let d of [-1, 1]) {
      let x = d * (63 - 61 * t),
        y = -3 - 34 * sin(t * 1.57);
      repeat(27, (i) => {
        let f = max(0, t - i / 75);
        ball(d * (63 - 61 * f), -3 - 34 * sin(f * 1.57), 0.72 - i * 0.021, d < 0 ? "#8662d1" : "#ee80a9");
      });
      blip(x, y, 2.7, d < 0 ? "#7b61da" : "#ee80a9");
      for (let k = 0; k < 3; k++)
        scratch(35 * d + 4 * sin(2 * u + k), 4 + 2 * k, 0.7 - k * 0.14, 0, "#8465ba70");
    }
    if (t > 0.87) glow(0, -33, (15 * (t - 0.87)) / 0.13, "#ffba53b0");
    sprite(1, 0, 4, 74);
    if (q > 0.57)
      alpha(sin(((q - 0.57) / 0.43) * PI), () => {
        let r = 1 + (q - 0.57) * 6;
        arc(0, -34, 6 * r, 0, T, "#dc94c160", 0.78);
        repeat(10, (i) => blip(10 * r * cos(i * 2.4), -28 + 8 * r * sin(i * 2.4), 1.7, "#f6978c"));
      });
  }
  function silkLamp(x, y, s, a) {
    group(x, y, s, a, () => {
      line("M0-69V15", "#ac5021", 0.6);
      glow(0, 0, 19, "#ffb4349f");
      enamel(0, 0, 10.5, 9, "#ff7425", "#fff52d", "#cd2712");
      for (let j of [4, 8]) arcLamp(j);
      function arcLamp(j) {
        c.beginPath();
        ellipse(0, 0, j, 8.8, 0, 0, T);
        c.strokeStyle = "#ffe992b0";
        c.lineWidth = 0.69;
        c.stroke();
      }
      for (let d of [-1, 1]) enamel(0, d * 8.8, 4.4, 1.25, "#f59a31", "#ffdd70", "#ac431a");
      for (let k of [-1, 0, 1]) line("M0 12L" + k * 1.7 + " 19", "#e64c13", 1.24);
      ball(0, 12, 1.6, "#ffb226");
    });
  }
  function carpScene(q) {
    let e = sin(q * PI),
      x = -3 + 10 * sin(u) + e * 7;
    cast(x, 4, 35, 0.11);
    for (let i = 0; i < 2; i++)
      silkLamp(i ? 49 : -51, -21 + 6 * cos(u * 2 + i * 2), 0.73, 0.18 * sin(2 * u + i * 3));
    if (q)
      for (let i = 0; i < 3; i++) {
        let t = min(1, max(0, 1.2 * q - 0.079 * i));
        alpha(sin(t * PI), () => silkLamp(-40 + i * 40, 7 - 48 * t, 0.62, sin(i + u * 3) * 0.24));
      }
    sprite(2, x, 3 + 1.8 * sin(u * 2), 64, 0.07 * cos(u * 2));
    glow(x + 10, -18, 15 + 8 * e, "#ffba2bc4");
  }
  function catScene(q) {
    let e = sin(PI * q);
    let x = 0;
    cast(0, 4, 39);
    for (let i = 0; i < (q ? 6 : 2); i++) {
      let t = mod(i * 0.311 + (q ? 1.8 * q : cycle() * 2));
      alpha(sin(PI * t), () =>
        flyingBat(-66 + 132 * t, -20 - 12 * sin(PI * t) + 7 * cos(i * 4), 0.54 + 0.13 * cos(i), u * 13 + i),
      );
    }
    sprite(3, x, 5, 63);
    glow(-2, -5, 8 + 6 * sin(u * 3) ** 2 + e * 6, "#ffab25d4");
    if (q)
      repeat(6, (i) => {
        let a = i % 2 === 1 ? 1 : -1,
          d = sin(i * 7) * 12;
        alpha(min(1, 5 * (1 - q)), () =>
          candy(
            a * (20 + min(1, q * 1.8) * (28 + d)),
            4 - abs(sin(q * 2 * PI)) * 35 * (1 - q),
            0.55,
            7 * q + i,
          ),
        );
      });
  }
  function flyingBat(x, y, s, a) {
    group(x, y, s, 0, () => {
      for (let d of [-1, 1])
        group(0, 0, 1, d * 0.45 * sin(a), () => {
          c.scale(d, 1);
          fill("M0-1Q5-10 15-7Q10-5 11 0Q6-2 5 3Q3 1 1 4", "#432666");
        });
      fill("M-3-5L0-3L3-5L2 3L0 6L-2 3Z", "#251438");
    });
  }
  function flightScene(q) {
    let x = 13 * sin(u) + sin(q * PI) * 7,
      y = 2 + 3 * sin(2 * u);
    cast(x, 5, 35, 0.11);
    for (let i = 0; i < 5; i++) {
      let p = [];
      for (let t = 0; t <= 1; t += 0.04)
        p.push([x - 19 - (47 + x) * t, y - 21 + i * 1.65 + 4 * sin(8 * t - 2 * u) - 7 * t * sin(q * PI)]);
      alpha(q ? 0.42 + 0.52 * sin(PI * q) : 0.47, () => path(p, colors[i], 1.65));
    }
    sprite(4, x, y, 60);
    group(x + 23.2, y - 15.7, 1, 16 * u + T * q * 4, () => {
      for (let i = 0; i < 3; i++) {
        c.rotate(T / 3);
        enamel(0, -5, 1.35, 4.2, "#ffe3ac", "#fffae0", "#aa6131", 0.07);
      }
      enamel(0, 0, 2.7, 2.7, "#f8af3a", "#fff6b4", "#bc541e");
    });
    if (q)
      repeat(4, (i) => {
        let t = max(0, min(1, 1.23 * q - i * 0.076));
        alpha(sin(t * PI), () => balloon((i % 2 ? 1 : -1) * (40 + 4 * i), 9 - 49 * t, 0.78, i));
      });
  }
  function heartLine(x, y, s, progress, col, thick) {
    let pts = [];
    for (let i = 0; i <= 160 * progress; i++) {
      let a = PI + (T * i) / 160;
      pts.push([
        x + 16 * s * sin(a) ** 3,
        y - s * (13 * cos(a) - 5 * cos(2 * a) - 2 * cos(3 * a) - cos(4 * a)),
      ]);
    }
    path(pts, col, thick);
    return pts[pts.length - 1];
  }
  function loveScene(q) {
    cast(-4, 4, 32);
    let t = mod(cycle() * 2),
      f = q ? min(1, q * 2) : min(1, t * 1.4);
    let v = heartLine(-6, -20, 1.49, f, "#df57729e", 1.24);
    blip(...v, 2.3, "#fa6078");
    sprite(5, -5, 4, 54, -0.06);
    let phase = q ? min(1, q * 3) : 1;
    group(34, -10 - (1 - phase) * 24, 0.81, -0.29, () => {
      alpha(q ? min(1, phase * 4) : 0.54, () => {
        for (let r of [11, 13.5]) arc(0, 0, r, 0, T, "#ba2c50", 0.72);
        heart(0, -4, 0.46, "#ba2c50");
        txt("2·14", 0, 6, 7, "#ba2c50", "Georgia", 900, "center");
        for (let r of [-3, 0, 3]) group(14, r, 1, 0, () => line("M0 0Q4-3 9 0T18 0", "#ba2c50", 0.95));
      });
    });
  }
  function bouquetScene(q) {
    cast(0, 4, 34);
    let t = q ? T * q : u,
      e = sin(q * PI);
    sprite(6, -2, 4, 57);
    butterfly(26 + 16 * cos(t), -21 + 6 * sin(2 * t), 0.68, 0.4 * cos(t));
    butterfly(-37 + 9 * sin(2 * t), -12 + 6 * cos(t), 0.45, -0.33);
    if (q) butterfly(-62 + 120 * q, 1 - 28 * e, 0.7, 0.47 * cos(t));
  }
  function gardenPlant(x, y, s, f) {
    group(x, y, s, 0, () => {
      let g = f * 29;
      cast(0, 1, 11);
      line("M0 0Q-2 " + -g * 0.71 + " 0 " + -g, "#277941", 1.36);
      for (let i = 0; i < 4; i++)
        group(0, -g * (0.23 + 0.23 * i), max(0.001, min(1, 3 * f - 0.57 * i)), 0.1 * sin(u * 3), () => {
          if (i % 2) c.scale(-1, 1);
          let col = grad(4, "#70b947", "#277744");
          fill("M0 0Q0-10 13-10Q13-1 0 0", col);
          line("M0 0L9-7", "#acd960", 0.74);
        });
    });
  }
  function gardenScene(q) {
    let t = 0.5 - 0.5 * cos(u),
      f = q ? min(1, 1.9 * q) : t;
    cast(-3, 3, 39);
    sprite(7, -2, 5, 64);
    gardenPlant(40, 3, 0.87, 0.15 + 0.84 * f);
    gardenPlant(-47, 3, 0.67, 0.2 + 0.78 * f);
    for (let i = 0; i < 4; i++) {
      let v = mod(3 * cycle() + i * 0.23);
      alpha(sin(v * PI), () => enamel(34 + i * 4, -37 + 17 * v, 1, 1.72, "#80d6f7", "#f9fefc", "#2aaccf"));
    }
    if (q > 0.38) flower(40, -23, 0.65 * min(1, (q - 0.38) * 3, 7 * (1 - q)), 0.04, 2);
  }
  function hugScene(q) {
    let f = q ? min(1, 1.27 * q) : min(1, cycle() * 1.41),
      h = sin(q * PI);
    let pt = heartLine(0, -21, 1.39, f, "#ef817c", 1.1);
    blip(...pt, 2.1, "#ed4b74");
    cast(0, 4, 36);
    sprite(8, -1, 4, 57);
    for (let d of [-1, 1]) {
      let x = d * (35 + 6 * h),
        y = -4 - 13 * h;
      line("M" + (x - d * 9) + " 3L" + x + " " + y, "#3e8151", 1.3);
      leaf(x + d * 4, 1 - h * 7, 0.67, d * -0.73, "#4a9a67");
      flower(x, y, 0.44 + 0.28 * h, 0.04 * sin(u * 2));
    }
  }
  function schoolScene(q) {
    let f = q ? q : cycle(),
      x = -67 + 134 * f,
      y = -10 - 25 * sin(f * PI) + 6 * sin(2 * T * f);
    cast(0, 4, 34);
    c.save();
    c.setLineDash([2, 3]);
    line("M-62-14C-41-21-33-43 0-34S19-4 55-20", "#658e80", 0.91);
    c.restore();
    alpha(min(1, f * 9, (1 - f) * 11), () => plane(x, y, 0.67, -0.38 * cos(2 * T * f)));
    sprite(9, 0, 5, 48);
  }
  function autumnScene(q) {
    let f = q ? q : cycle();
    cast(0, 4, 43);
    repeat(5, (i) =>
      goose(-68 + 120 * f + 8 * abs(i - 2), -35 + 6 * (i - 2) + 3 * sin(u * 2), 0.46, i * 0.43),
    );
    sprite(10, 0, 4, 68);
    repeat(4, (i) => {
      let a = mod(i * 0.237 + f * 2);
      alpha(sin(PI * a), () =>
        maple((i % 2 ? 44 : -44) + 10 * cos(a * T + i), -38 + 44 * a, 0.29 + i * 0.045, 4 * a + i),
      );
    });
  }
  // The discovery banner has room for a taller scene beside the headline.
  function panorama(w, h, j) {
    let x = j === 1 ? 332 : 282,
      v = sin(u * 2);
    if (j === 1) {
      if (idx === 14) handReed(390, 0, 0.99, "#26784c");
      else switchMark(374, 0, 1.12, true);
      if (idx === 0) {
        sprite(17, 326, 69, 40);
        polar(308, 26, 0.72, 6, "white", u);
      }
      if (idx === 1) {
        magpie(328 + 8 * v, 55 + 7 * sin(u), 0.9, -0.1);
        star(303, 24, 5, "#ffe28a");
      }
      if (idx === 2) {
        soup(315, 53, 0.89);
        blip(348, 43, 4, "#facc67");
      }
      if (idx === 3) {
        enamel(317, 40, 16, 16, "#ffc456", "#ffd789", "#f89921");
        flyingBat(314 + 12 * cos(u), 43 + 7 * v, 0.97, 13 * u);
      }
      if (idx === 4) wheelRide(333, 49, 0.72);
      if (idx === 5) mail(317, 48, 0.93, 0.1, (1 + v) * 0.4);
      if (idx === 6 || idx === 8) butterfly(315 + 14 * cos(u), 48 + 7 * v, 0.74, 0.3 * v);
      if (idx === 7) sprout(330, 51, 0.97 + 0.2 * v);
      if (idx === 10) repeat(3, (i) => goose(302 + 14 * i + cos(u) * 14, 41 + i * 4, 0.62, i));
      if (idx === 11) {
        firework(347, 57, 1.18, 0.64, paper);
        firework(295, 28, 1, 0.18, "#fca28c");
      }
      if (idx === 12) magpie(316 + 13 * cos(u), 54 + 6 * v, 0.84, -0.25);
      if (idx === 13) alpha(0.38, () => skyline(288, 78, 0.55, "#b46827"));
      if (idx === 14) {
        alpha(0.37, () => surf(272, 78, 0.72, "#5aba9d", 7));
        silkKnot(318, 33, 1.25);
        ripple(341, 76, mod(cycle() * 2), 24, "#22ad93");
      }
      if (idx === 15) {
        glow(320, 34, 31 + 5 * v, "#ffe288a4");
        enamel(320, 34, 15, 15, "#ffe585", "#fffbe4", "#ffc050");
        haze(316 + 9 * sin(u), 47, 0.53, "#f4deaaae");
        let t = mod(cycle() + 0.17);
        alpha(sin(PI * t), () => lantern(355 + 3 * v, 83 - 67 * t, 0.84));
      }
      if (idx === 16) {
        dove(315 + 13 * cos(u), 38 + 6 * v, 1.14);
        dove(345 + 14 * cos(u), 58 + 5 * v, 0.77);
      }
    } else {
      group(x, 0, 1, 0, () => {
        if (idx === 11) firework(0, 24, 0.59, 0.23, paper);
        if (idx === 16) star(0, 25, 7, "#ffd665", 5, -0.23 + v * 0.13);
        if (idx === 0) {
          polar(0, 23, 0.82, 6, milk, u);
          polar(-10, 42, 0.38, 6, milk, -u);
        }
        if (idx === 15) {
          glow(0, 22, 16 + 3 * v, "#ffef918f");
          enamel(0, 22, 7.5, 7.5, "#ffe285", "#fffce4", "#fcb047");
          star(-7, 14, 2 + v, milk);
        }
        if (idx === 1) {
          star(-2, 16, 4 + v, "#ffe4a6");
          star(6, 32, 2.7 - v, "#ffecab");
          star(-7, 37, 1.6, "#ffafde");
        }
        if (idx === 2) lamp(0, 26, 0.47, "#ff932b");
        if (idx === 3) bat(1, 25 + 7 * v, 0.66);
        if (idx === 4) balloon(-1, 14 + 4 * v, 0.76, 1);
        if (idx === 5 || idx === 8) heart(0, 24 + 3 * v, 0.84, "#f06477", 0.22 * v);
        if (idx === 6) butterfly(0, 25 + 5 * v, 0.62, 0.15 * v);
        if (idx === 7 || idx === 12) {
          leaf(-2, 18 + 6 * v, 0.73, -1 + v, "#70ac51");
          leaf(4, 34 + 3 * v, 0.53, 0.67 - v, "#3a9461");
        }
        if (idx === 9) plane(-1, 25 + 6 * v, 0.55, -0.51);
        if (idx === 10) maple(-1, 22 + 5 * v, 0.62, u);
        if (idx === 14) silkKnot(1.55, 19, 0.61);
        if (idx === 13) gear(0, 26, 0.61, 2 * u, "#dc883f");
      });
      if (!j) {
        if (idx === 0) {
          line("M14 41Q69 55 126 44T246 43T377 40", "#ffd79d96", 0.7);
          repeat(17, (i) =>
            ball(23 + i * 21, 44 + 4 * cos(i * 0.68 - 1.7), 1.9, sin(i + u * 3) > 0 ? "#ffe28e" : "#fa8568"),
          );
        }
        if (idx === 14)
          alpha(0.22, () => {
            surf(0, 46, 0.93, "#2db38e", 3);
            surf(195, 45, 0.95, "#279b8b", 3);
          });
        if (idx === 11) {
          chrysanthemumBurst(26, 44, 14, mod(cycle() * 2 + 0.79), paper, "#ffcd53");
          chrysanthemumBurst(352, 44, 13, mod(cycle() * 2 + 0.26), "#ffcb64", paper);
        }
        if (idx === 15 || idx === 1)
          repeat(9, (i) => star(23 + i * 42, 43 + 2 * cos(i), 1.6 + sin(i + u * 4), "#ffdea1"));
      }
    }
  }
  function surf(x, y, s, tone, n = 6) {
    group(x, y, s, 0, () =>
      repeat(n, (k) => {
        let pts = [];
        repeat(96, (i) => {
          let z = i / 95;
          pts.push([i * 2, 4.5 * k + 9 * sin(7 * z + u + k * 0.19) + 3 * cos(15 * z - u - 0.12 * k) - 9 * z]);
        });
        path(pts, k % 3 ? tone : "#fff", k % 3 ? 0.93 : 1.25);
      }),
    );
  }
  function skyline(x, y, s, color) {
    group(x, y, s, 0, () => {
      let p = "M0 0";
      repeat(17, (i) => {
        let h = 11 + 21 * abs(sin(13 * i));
        p += "h2v-" + h + "h9v" + h;
      });
      fill(p + "h2v17H0Z", color);
      line("M46-13V-52L34-37H75L46-52M46-37L42-47M70-37V-29", color, 1.5);
      rect(67, -29, 6, 4, color);
    });
  }
  function haze(x, y, s, shade) {
    group(x, y, s, 0, () => {
      fill("M-59 6Q-44 5-37-2Q-29-9-18-6C-14-16 0-17 6-9Q17-10 21-4Q35 3 62 1Q40 9 21 6T-59 6", shade);
      line(
        "M-61 6Q-39 4-35-4Q-29-10-19-6C-13-18 3-17 6-9Q11-2 3 0Q-6-2-2-7M6-9Q15-11 21-4Q35 3 62 1M-38 8Q-26 6-15 8T21 8",
        "#fff9df",
        1.06,
      );
    });
  }
  function silkKnot(x, y, s) {
    group(x, y, s, 0.1 * sin(u * 2), () => {
      let hot = "#de502a",
        trim = "#ffcd63";
      path(
        [
          [-9, -45],
          [-8, -22],
          [0, -13],
          [8, -22],
          [9, -45],
        ],
        "#b17128",
        1.45,
      );
      path(
        [
          [-5, -45],
          [-5, -22],
          [0, -13],
          [5, -22],
          [5, -45],
        ],
        "#e45224",
        0.98,
      );
      enamel(0, -15, 3.8, 4, "#fc7632", paper, "#a83018");
      for (let d of [-1, 1])
        group(9 * d, -3, 0.73, 0, () => {
          line("M0-2V23", "#d47921", 1.12);
          enamel(0, 14, 2.8, 3.1, "#e65024", paper, "#9c211a");
          enamel(0, 21, 2.4, 2.8, "#f8b430", paper, "#a55b1e");
        });
      for (let i = 0; i < 11; i++) {
        let v = (i - 5) * 0.75;
        path(
          [
            [v * 0.38, 11],
            [v * 0.62, 19],
            [v + 2.5 * sin(u * 2 + i * 0.2), 31 + 1.42 * cos(i)],
          ],
          ["#006e6b", "#04ad86", "#5ed7b1", "#f5b731", "#dc5530"][i % 5],
          1.35,
        );
      }
      enamel(0, 14, 3.2, 4, "#ffa019", "#fffcda", "#a34d16");
      let g = c.createLinearGradient(-10, -10, 12, 10);
      g.addColorStop(0, "#abd568");
      g.addColorStop(0.46, "#139977");
      g.addColorStop(1, "#075549");
      fill("M-13 0Q-11-6 0-13Q11-6 13 0Q11 6 0 13Q-10 7-13 0Z", g, "#cc8418", 1.3);
      line("M-11 0L0-10L11 0L0 10Z", trim, 1.22);
      line("M-8 0L0-7L8 0L0 7Z", "#e35727", 1.45);
      group(0, 0, 1, 0, () =>
        repeat(5, () => {
          c.rotate(T / 5);
          dot(0, -2.6, 1.44, 2.23, "#fff4cc");
        }),
      );
      enamel(0, 0, 1.78, 1.78, hot, paper, "#b73929");
    });
  }
  function handReed(x, y, s, tone) {
    group(x, y, s, 0.04 * sin(u), () => {
      line("M10-5Q-14 8-66 25M-35 14Q-48 17-60 13M-9 3Q-9 12-16 23", tone, 1.27);
      for (let [x, y, a, b] of [
        [-5, 2, 0.84, 1.1],
        [-16, 7, 0.88, 0.88],
        [-9, 4, 1.8, 0.79],
        [-28, 11, 1.18, 1.12],
        [-34, 14, 0.96, 0.85],
        [-43, 16, 2.08, 0.98],
        [-59, 23, 1.36, 0.84],
        [-54, 14, -3, 0.72],
        [-54, 22, 2.55, 0.89],
        [-13, 18, 1.05, 0.76],
        [-31, 13, 1.81, 0.97],
      ])
        group(x, y, b, a + 0.094 * sin(2 * u + x * 0.04), () => {
          let g = c.createLinearGradient(0, 0, 30, 0);
          g.addColorStop(0, tone);
          g.addColorStop(1, "#76ae5b");
          fill("M0 0Q16-7 33 6Q24 4 18 4Q7 4 0 0", g);
          line("M0 0Q18-2 29 4", "#fff8", 0.48);
        });
    });
  }

  let buildAmbient;
  return function (kind, tab, w, h, elapsed, level, progress, layout) {
    u = (level === 2 ? 0.19 : (elapsed / (level === 1 ? 16 : 8)) % 1) * T;
    c.clearRect(0, 0, w, h);
    c.save();
    c.lineCap = "round";
    c.lineJoin = "round";
    if (kind === "scene")
      group(w / 2, h - 17, tab === 2 ? 0.63 : tab === 1 ? 0.91 : 1, 0, () => scene(level, progress));
    else if (kind === "header") panorama(w, h, tab);
    else if (level !== 2) {
      c.globalAlpha = (level === 1 ? 0.62 : 1) * (tab < 0 ? 0.33 : 1);
      if (!buildAmbient)
        buildAmbient = createWeather({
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
        });
      buildAmbient(w, h, layout, layout.scroll, Math.max(0, tab), progress, elapsed, level);
      // Clip artwork around live text, controls and avatars in scroll coordinates.
      for (const [x, y, width, height] of layout.boxes) {
        const top = y - layout.scroll;
        if (top + height < 0 || top > h) continue;
        c.clearRect(x, top, width, height);
      }
    }
    c.restore();
  };
}

module.exports = {
  createPainter,
};
