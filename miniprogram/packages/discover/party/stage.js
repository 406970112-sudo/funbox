const { paintDice, paintCup, paintFelt } = require("./dice-canvas");
const { paintWheel } = require("./wheel-canvas");

// Keep all frame state on the logic side. Only a result, never a frame's
// pixels or per-frame angles, crosses the setData bridge.
function cancelFrame(page) {
  const frame = page._frame;
  page._frame = null;
  if (!frame) return;
  if (frame.canvas) frame.canvas.cancelAnimationFrame(frame.id);
  else clearTimeout(frame.id);
}

function releaseStage(page) {
  cancelFrame(page);
  page._canvas = null;
  page._queryToken = (page._queryToken || 0) + 1;
  clearTimeout(page._drawTimer);
  page._drawTimer = null;
}

function nextFrame(page, canvas, draw) {
  const frame = {};
  const tick = () => {
    if (page._frame !== frame) return;
    page._frame = null;
    draw();
  };
  page._frame = frame;
  if (canvas.requestAnimationFrame && canvas.cancelAnimationFrame) {
    frame.canvas = canvas;
    frame.id = canvas.requestAnimationFrame(tick);
  } else {
    frame.id = setTimeout(tick, 32);
  }
}

// Raster time varies substantially between JS engines. Start at screen
// resolution and use measured pixel throughput for motion and the final face.
function drawDice(page, canvas, progress, refine) {
  if (page.data.cupClosed) return paintCup(canvas);
  const rolling = progress < 1;
  const budget = rolling ? 20 : 80;
  const limit = rolling ? 396 : 1024;
  const floor = rolling ? 156 : 348;
  // Reuse the same offscreen pixels through small fluctuations in frame time.
  const resolution = () => Math.min(canvas.width, limit,
    Math.max(floor, Math.round(Math.sqrt((page._pixelsPerMs || 0) * budget) / 48) * 48));
  const width = resolution();
  const start = Date.now();
  const ok = paintDice(canvas, page.data.diceList.map(die => die.value), progress, width);
  const rate = width * width / Math.max(1, Date.now() - start);
  page._pixelsPerMs = page._pixelsPerMs ? page._pixelsPerMs * .7 + rate * .3 : rate;
  if (ok && !rolling && !refine && resolution() > width * 1.2) {
    nextFrame(page, canvas, () => paintStage(page, true));
  }
  return ok;
}

function paintStage(page, refine = false) {
  cancelFrame(page);
  const canvas = page._canvas;
  if (!canvas || page._hidden) return;
  const data = page.data;
  const motion = page._motion;
  const p = motion ? Math.max(0, Math.min(1, (Date.now() - motion.start) / motion.duration)) : 1;
  // The completion timer owns the final frame and the matching result text.
  if (motion && p >= 1) return;
  try {
    let drawn = false;
    if (data.activeTab === 0) {
      drawn = drawDice(page, canvas, p, refine);
    } else if (data.activeTab === 1) {
      const angle = motion
        ? motion.from + (data.wheelAngle - motion.from) * (1 - Math.pow(1 - p, 3.25))
        : data.wheelAngle;
      drawn = paintWheel(canvas, data.wheelItems, angle, data.wheelSpinning ? -1 : data.lastHitIndex);
    }
    if (!drawn) throw new Error("Canvas is unavailable");
    if (!data.stageReady) page.setData({ stageReady: true });
  } catch (error) {
    // Old base libraries and a lost canvas context can still use the controls.
    releaseStage(page);
    page.setData({ stageReady: false });
    return;
  }
  if (!motion || (data.cupClosed && data.activeTab === 0)) return;
  nextFrame(page, canvas, () => paintStage(page));
}

function mountStage(page) {
  releaseStage(page);
  const tab = page.data.activeTab;
  if (tab === 2 || page._hidden || !wx.createSelectorQuery) return;
  const token = page._queryToken;
  const current = () => !page._hidden && tab === page.data.activeTab && page._queryToken === token;
  const selector = tab === 0 ? "#partyDiceCanvas" : "#partyWheelCanvas";
  const measure = attempt => {
    if (!current()) return;
    const query = wx.createSelectorQuery();
    query.select(selector).fields({ node: true, size: true });
    if (tab === 0) query.select("#partyFeltCanvas").fields({ node: true });
    query.exec(res => {
      if (!current()) return;
      const target = res && res[0];
      if (!target || !target.node || !target.width) {
        if (attempt < 3) page._drawTimer = setTimeout(() => measure(attempt + 1), 60);
        return;
      }
      const canvas = target.node;
      const dpr = wx.getWindowInfo?.().pixelRatio || 2;
      const width = Math.min(tab === 0 ? 1044 : 930, Math.round(target.width * Math.min(3, dpr)));
      canvas.width = width;
      canvas.height = tab === 0 ? Math.round(width * 909 / 1044) : width;
      page._canvas = canvas;
      paintStage(page);
      if (tab === 0) paintFelt(res[1]?.node);
    });
  };
  measure(0);
}

module.exports = { mountStage, paintStage, releaseStage, cancelFrame };
