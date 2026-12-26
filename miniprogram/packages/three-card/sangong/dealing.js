const { nextSeat } = require("../table/view");

// 前两圈连发，最后一圈放慢。六人桌三圈分别在 170、940、1840 毫秒起手。
const step = [111, 119, 180];
const pause = [104, 186];
const dealFlight = (slot) => (slot === 2 ? 440 : 360);

function dealDelay(count, j) {
  const slot = Math.floor(j / count);
  let start = 170;
  for (let i = 0; i < slot; i++) start += count * step[i] + pause[i];
  return start + (j % count) * step[slot];
}

// 末张落桌后留 120 毫秒，合计 840 + 410 * count，与服务端 sangongDealDuration 一致。
function dealDuration(count) {
  return dealDelay(count, 3 * count - 1) + dealFlight(2) + 120;
}

// 第 1 张发给庄家。座位是服务端编号，不随自己的屏幕位置改变。
function dealOrder(count, dealer) {
  const order = [];
  let seat = dealer;
  for (let j = 0; j < count * 3; j++) {
    order.push({ j, seat, slot: Math.floor(j / count) });
    seat = nextSeat(seat, count);
  }
  return order;
}

module.exports = { dealDelay, dealDuration, dealFlight, dealOrder };
