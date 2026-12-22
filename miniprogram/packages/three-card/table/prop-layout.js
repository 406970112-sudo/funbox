// The native navigation bar, safe area and action dock vary by device.
// Use the visible gaps between the actual table elements, in viewport pixels.
const clamp = (n, low, high) => Math.max(low, Math.min(high, n));

function cardLayout({ a, points, w, h, dock, bar, pot, hand, turn }, n) {
  const { count, holdem, mode } = this.data;
  const edge = dock?.top || h;
  const floor = (bar?.bottom || 0) + 5;
  const rows = n > 3 ? 2 : 1;
  const height = 40 + 46 * rows;
  const size = 142;
  const limit = Math.min(1, w / 390);
  const lobby = mode === "lobby";
  if (lobby || !hand || !pot || hand.top - pot.bottom < 44) {
    const left = clamp(a.x - size / 2, 7, w - size - 7);
    const below = a.y + a.h / 2 + 10;
    const up = below + height > edge - 5;
    const top = clamp(up ? a.y - a.h / 2 - 10 - height : below, 5, edge - height - 5);
    return { kind:"bubble", width:size, height, left, top, scale:1,
      arrowX:clamp(a.x - left, 14, size - 14), arrowY:up ? height : 0, profile:false };
  }

  if (holdem) {
    // Keep the live hand hint above the strip or in its first row on a full table.
    const gap = hand.top - pot.bottom;
    const crowded = count > 4 || gap < 70;
    const width = crowded ? 210 : 120 + n * 42;
    const height = crowded ? Math.min(72, Math.max(62, gap - 6)) : 50;
    const start = pot.bottom + (crowded ? 3 : 22);
    const side = Object.values(points).find(p => p.y > pot.bottom && p.y < hand.top && p.x < w/2);
    const space = crowded && side ? w - 2 * (side.x + side.w/2 + 4) : w - 12;
    const scale = Math.min(1, space / width, (hand.top - 3 - start) / height);
    return { kind:crowded ? "crowded" : "strip", width, height, scale, profile:true,
      left:(w - width * scale) / 2, top:start };
  }

  if (count === 4) {
    const center = Math.abs(a.x - w/2) < w * .15;
    const sideTop = Math.min(...Object.values(points).filter(p=>Math.abs(p.x-w/2)>w*.15).map(p=>p.y-p.h/2));
    const bottom = (center ? sideTop : a.y - a.h/2) - 10;
    // The active player's countdown extends past the edges of the avatar.
    const timer = turn && turn.left < w/2 && turn.right > w/2;
    const start = Math.max(w/2+a.w/2+10, timer ? turn.right+2 : 0);
    const scale = Math.min(limit, (bottom-floor)/height, (w-start-7)/size);
    if (scale >= .74) {
      const left = center ? start : a.x < w/2 ? 7 : w-size*scale-7;
      const top = center ? clamp(a.y-height*scale/2, floor, bottom-height*scale) : bottom-height*scale;
      return { kind:"bubble", width:size, height, left, top, scale,
        arrowX:center ? 0 : clamp((a.x-left)/scale,14,size-14), arrowY:center ? clamp((a.y-top)/scale,15,height-15) : height };
    }
  }

  const width = 190, gap = hand.top - pot.bottom;
  const scale = Math.min(limit, (gap-6)/90);
  return { kind:"packed", width, height:90, scale, left:(w-width*scale)/2,
    top:pot.bottom + Math.min(7, (gap - 90*scale)/2) };
}
module.exports = cardLayout;
