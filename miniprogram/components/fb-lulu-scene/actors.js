// V6 artwork: 4 columns × 2 rows in a 1774 × 887 transparent PNG.
// All pivots and cut lines below are in the source cell's coordinates.
const { sin, PI, max, min, abs } = Math;
const { motion, ease } = require("./motion");
const NECK = [[231,326],[206,329],[203,328],[207,331],[217,341],[211,339],[208,332],[221,335]];
const EYES = [[[169,169],[292,169]], [[153,209],[274,224]]];

function cell(g, image, key) {
  g.drawImage(image, Math.round(key % 4 * 443.5), key < 4 ? 0 : 444, 443, 443, 0, 0, 443, 443);
}

function clip(g, trace, draw) {
  g.save();
  g.beginPath();
  trace(g);
  g.closePath();
  g.clip();
  draw();
  g.restore();
}

function head(g, image, girl) {
  // The arm moves away from the cheek. Restore only the hidden fur with
  // adjacent samples at 1:1 so neither the chin nor the mouth is stretched.
  function patch(trace, x, y, reflected) {
    clip(g, trace, () => {
      g.translate(x, y);
      if (reflected) g.scale(-1, 1);
      cell(g, image, 0);
    });
  }
  if (girl) {
    clip(g, c => {
      c.moveTo(12, 0); c.lineTo(298, 0); c.lineTo(294, 63); c.lineTo(322, 123);
      c.lineTo(340, 128); c.lineTo(421, 127); c.lineTo(421, 311); c.lineTo(347, 311);
      c.quadraticCurveTo(314, 346, 211, 346); c.quadraticCurveTo(122, 346, 77, 315); c.lineTo(12, 315);
    }, () => {
      cell(g, image, 5);
      clip(g, c => {
        c.moveTo(111, 351); c.quadraticCurveTo(106, 272, 161, 276); c.quadraticCurveTo(183, 277, 193, 288);
        c.quadraticCurveTo(217, 290, 242, 282); c.quadraticCurveTo(294, 276, 295, 352);
      }, () => {
        // The kiss pose has the same unobstructed cheek and neckline.
        g.drawImage(image, 117, 715, 107, 77, 105, 271, 107, 77);
        g.translate(413, 0);
        g.scale(-1, 1);
        g.drawImage(image, 117, 715, 107, 77, 105, 271, 107, 77);
      });
    });
  } else {
    clip(g, c => {
      c.moveTo(76, 265); c.lineTo(67, 211); c.lineTo(62, 0); c.lineTo(412, 0);
      c.lineTo(412, 280); c.lineTo(374, 280); c.bezierCurveTo(358, 320, 314, 335, 231, 335);
      c.quadraticCurveTo(102, 336, 76, 265);
    }, () => {
      cell(g, image, 0);
      patch(c => {
        c.moveTo(76, 257); c.quadraticCurveTo(145, 253, 177, 309); c.lineTo(186, 339); c.lineTo(76, 339);
      }, 457, 10, true);
      patch(c => {
        c.moveTo(132, 308); c.lineTo(175, 316); c.lineTo(215, 344); c.lineTo(137, 344);
      }, -43, 15);
      patch(c => {
        c.moveTo(277, 342); c.lineTo(278, 310); c.lineTo(342, 311); c.lineTo(342, 342);
      }, 24, 19);
    });
  }
}

function torso(g, image, girl) {
  if (girl) {
    clip(g, c => {
      c.moveTo(90, 390); c.bezierCurveTo(76, 352, 105, 309, 174, 309); c.lineTo(262, 309);
      c.quadraticCurveTo(325, 309, 324, 379); c.lineTo(303, 423); c.lineTo(95, 423);
    }, () => {
      g.drawImage(image, 628, 811, 41, 47, 80, 302, 250, 56);
      g.drawImage(image, 444, 788, 443, 99, 0, 344, 443, 99);
    });
  } else {
    clip(g, c => {
      c.moveTo(114, 412); c.bezierCurveTo(116, 302, 144, 299, 222, 304);
      c.bezierCurveTo(304, 307, 334, 327, 338, 413); c.lineTo(246, 426);
    }, () => {
      g.drawImage(image, 181, 338, 94, 36, 105, 300, 250, 74);
      g.drawImage(image, 0, 369, 443, 74, 0, 369, 443, 74);
    });
  }
}

const PAWS = [
  [
    c => {
      c.moveTo(53, 303); c.bezierCurveTo(54, 260, 116, 253, 125, 298);
      c.quadraticCurveTo(127, 305, 151, 320); c.bezierCurveTo(197, 355, 155, 404, 104, 376);
      c.quadraticCurveTo(66, 349, 53, 303);
    },
    c => {
      c.moveTo(280, 355); c.bezierCurveTo(282, 315, 326, 312, 344, 335);
      c.bezierCurveTo(383, 373, 354, 410, 320, 400); c.quadraticCurveTo(284, 391, 280, 355);
    },
  ], [
    c => {
      c.moveTo(112, 352); c.quadraticCurveTo(127, 325, 131, 308);
      c.bezierCurveTo(151, 260, 219, 285, 196, 341); c.quadraticCurveTo(185, 372, 164, 388);
      c.bezierCurveTo(139, 408, 100, 385, 112, 352);
    },
    c => {
      c.moveTo(211, 333); c.bezierCurveTo(203, 286, 262, 263, 277, 314);
      c.lineTo(295, 353); c.bezierCurveTo(306, 391, 261, 415, 235, 379);
    },
  ],
];

function accessories(g, image, girl) {
  clip(g, c => {
    if (girl) {
      c.moveTo(298, 23); c.lineTo(430, 23); c.lineTo(430, 127);
      c.lineTo(340, 128); c.lineTo(322, 123); c.lineTo(294, 63);
    } else {
      c.moveTo(4, 205); c.lineTo(66, 211); c.lineTo(75, 265); c.lineTo(46, 294); c.lineTo(3, 313);
    }
  }, () => cell(g, image, girl ? 5 : 0));
}

// All articulated layers share one small surface. Keep the direct drawing
// path for base libraries without 2D offscreen or cross-canvas drawImage.
function createActors(image, target) {
  const parts = [];
  for (const girl of [false, true]) {
    parts.push(g => torso(g, image, girl), g => head(g, image, girl));
    for (const trace of PAWS[Number(girl)]) {
      parts.push(g => clip(g, trace, () => cell(g, image, girl ? 5 : 0)));
    }
    parts.push(g => accessories(g, image, girl));
  }
  const tile = 222;
  let atlas;
  try {
    atlas = wx.createOffscreenCanvas?.({ type: "2d", width: tile * 5, height: tile * 2 });
    if (atlas) {
      const g = atlas.getContext("2d");
      g.scale(.5, .5);
      parts.forEach((draw, i) => {
        g.save();
        g.translate(i % 5 * 444, Math.floor(i / 5) * 444);
        draw(g);
        g.restore();
      });
      // Some clients silently skip cross-canvas copies. Probe one opaque
      // cheek pixel before revealing the canvas, never inside the frame loop.
      if (target?.getImageData) {
        target.drawImage(atlas, tile + 113, 115, 1, 1, 0, 0, 1, 1);
        if (!target.getImageData(0, 0, 1, 1).data[3]) atlas = null;
      }
    }
  } catch { atlas = null; }

  function part(g, i) {
    if (atlas) {
      try {
        g.drawImage(atlas, i % 5 * tile, Math.floor(i / 5) * tile, tile, tile, 0, 0, 444, 444);
        return;
      } catch { atlas = null; }
    }
    parts[i](g);
  }
  return { image, part };
}

function eyelid(g, image, girl, i, amount, gaze) {
  const [x, y] = EYES[Number(girl)][i];
  g.save();
  g.translate(x, y);
  // Preserve the highlights. Close the lid over a round iris instead of
  // squashing it. The curved closed eyes come from the original smiles.
  clip(g, c => {
    c.save(); c.scale(32, 27.5); c.arc(0, 0, 1, 0, 2 * PI); c.restore();
  }, () => {
    if (girl) g.drawImage(image, 621, 620, 63, 60, -39, -35, 78, 70);
    else g.drawImage(image, 191, 134, 75, 68, -39, -35, 78, 70);
    if (amount < .78) {
      const h = 27 * (1 - ease(amount / .81)) + .5;
      clip(g, c => {
        c.save(); c.scale(34, h); c.arc(0, 0, 1, 0, 2 * PI); c.restore();
      }, () => {
        const sx = girl ? 444 + x - 39 : i ? 671 : 130;
        const sy = girl ? 444 + y - 35 : i ? 135 : 134;
        g.drawImage(image, sx, sy, 78, 70, -39 + gaze * 2, -35, 78, 70);
      });
    }
    if (amount > .58) {
      g.globalAlpha = ease((amount - .58) / .21);
      if (!girl && !i) g.scale(-1, 1);
      g.drawImage(image, girl ? (i ? 252 : 130) : 253, girl ? 620 : 134, 78, 70, -39, -35, 78, 70);
    }
  });
  g.restore();
}

function joint(g, x, y, angle, dx, dy, draw) {
  g.save();
  g.translate(x + dx, y + dy);
  g.rotate(angle);
  g.translate(-x, -y);
  draw();
  g.restore();
}

function paint(g, actors, pose, x) {
  const { girl, key, look, tilt, lift, wave, shy, sleep, cheer, swing, idle, special, blink } = pose;
  const { image, part } = actors;
  const [nx, ny] = NECK[key];
  const dx = look * 10 - tilt * 12;
  g.save();
  g.translate(x, 355 + lift * .45);
  g.scale(.994, .994);
  g.translate(-nx, -ny);
  if (key !== 0 && key !== 5) {
    // Keep both paws together with the cheek, pillow or strawberry.
    const drift = sleep ? sin(pose.phase * 3.2) * .055 : 0;
    const rise = cheer ? min(6 * abs(swing), lift + (girl ? 14 : 19)) : 0;
    joint(g, nx, ny - 54, tilt * .81 + drift, dx + swing * 3, lift * .55 - rise + (key === 4 ? 8 : 0),
      () => cell(g, image, key));
    g.restore();
    return;
  }

  joint(g, nx, ny + 33, tilt * .22, 0, 0, () => part(g, key));
  joint(g, nx, ny - 72, tilt, dx, lift * .55, () => {
    part(g, key + 1);
    eyelid(g, image, girl, 0, girl ? max(blink, special) : blink, look);
    eyelid(g, image, girl, 1, max(blink, special), look);
  });
  if (girl) {
    const angle = -.19 * (1 - shy) + .1 * swing * shy;
    joint(g, 144, 366, angle, dx * .48, 4 - 11 * shy, () => part(g, 7));
    joint(g, 264, 366, -angle, dx * .48, 4 - 11 * shy, () => part(g, 8));
  } else {
    const angle = -.43 * (1 - wave) + wave * (.19 + .39 * swing);
    joint(g, 141, 349, angle, dx * .48, 4 - 11 * wave, () => part(g, 2));
    joint(g, 324, 365, .07 * idle, dx * .48, 4 * idle, () => part(g, 3));
  }
  if (special > .015) {
    g.globalAlpha = special;
    if (girl) joint(g, nx, ny - 72, tilt * .54, dx + 9, -4 * idle - 8, () => part(g, 9));
    else joint(g, 141, 349, .17 + swing * .34, dx * .48 - 3, -6, () => part(g, 4));
  }
  g.restore();
}

function paintActors(g, scene, elapsed) {
  const left = scene.skin !== "sweet" && motion(scene, false, elapsed);
  const right = scene.skin !== "surf" && motion(scene, true, elapsed);
  const gap = left && right ? 205 + 20 * right.cheer * (left.cheer + left.sleep) : 0;
  if (left) paint(g, scene.actors, left, -gap);
  if (right) paint(g, scene.actors, right, gap);
}

module.exports = { createActors, paintActors };
