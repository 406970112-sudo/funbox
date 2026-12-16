// Trace the vector artwork with native 2D commands. Mini-program canvases
// do not always provide the browser's Path2D(string) constructor.
function trace(ctx, data) {
  const parts = data.match(/[a-z]|-?(?:\d*\.)?\d+(?:e[+-]?\d+)?/gi);
  let i = 0,
    x = 0,
    y = 0,
    startX = 0,
    startY = 0,
    ctrlX = 0,
    ctrlY = 0;
  let cmd, previous;
  ctx.beginPath();
  while (i < parts.length) {
    if (/[a-z]/i.test(parts[i][0])) cmd = parts[i++];
    const op = cmd.toUpperCase();
    const dx = cmd === op ? 0 : x;
    const dy = cmd === op ? 0 : y;
    const X = () => Number(parts[i++]) + dx;
    const Y = () => Number(parts[i++]) + dy;
    switch (op) {
      case "M":
        startX = x = X();
        startY = y = Y();
        ctx.moveTo(x, y);
        cmd = cmd === "m" ? "l" : "L";
        break;
      case "H":
        ctx.lineTo((x = X()), y);
        break;
      case "V":
        ctx.lineTo(x, (y = Y()));
        break;
      case "L":
        ctx.lineTo((x = X()), (y = Y()));
        break;
      case "Q":
      case "T":
        ctrlX = op === "Q" ? X() : previous === "Q" || previous === "T" ? 2 * x - ctrlX : x;
        ctrlY = op === "Q" ? Y() : previous === "Q" || previous === "T" ? 2 * y - ctrlY : y;
        ctx.quadraticCurveTo(ctrlX, ctrlY, (x = X()), (y = Y()));
        break;
      case "S":
      case "C": {
        const a = op === "C" ? X() : previous === "C" || previous === "S" ? 2 * x - ctrlX : x;
        const b = op === "C" ? Y() : previous === "C" || previous === "S" ? 2 * y - ctrlY : y;
        ctrlX = X();
        ctrlY = Y();
        ctx.bezierCurveTo(a, b, ctrlX, ctrlY, (x = X()), (y = Y()));
        break;
      }
      case "Z":
        ctx.closePath();
        x = startX;
        y = startY;
        cmd = "";
        break;
      default:
        throw new Error("Unknown artwork command " + cmd);
    }
    previous = op;
  }
}
module.exports = { trace };
