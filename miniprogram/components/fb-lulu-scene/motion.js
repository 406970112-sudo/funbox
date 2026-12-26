// The two rows of the atlas have four expressions each. Both actors keep
// their own reaction cursor and clock, even when tapped simultaneously.
const { PI, sin, min, max, floor } = Math;
const AUTO = [[0, 1, 2, 3], [0, 2, 1, 3]];
const TAP = { lulu: [1, 0, 2, 3], lumei: [0, 2, 1, 3] };

function newActor() {
  return { at: -Infinity, next: 0 };
}

function perform(actor, name, time) {
  actor.pose = TAP[name][actor.next];
  actor.next = (actor.next + 1) % 4;
  actor.at = time;
}

function ease(t) {
  const x = max(0, min(1, t));
  return x * x * (3 - 2 * x);
}

function pulse(t, a, b, rise, fall) {
  return ease((t - a) / rise) * ease((b - t) / fall);
}

function bump(t, a, d) {
  return t <= a || t >= a + d ? 0 : sin(PI * (t - a) / d) ** 1.4;
}

function motion(scene, girl, elapsed) {
  const { solo, panel, light } = scene;
  const actor = girl ? scene.lumei : scene.lulu;
  const t = elapsed / (light ? 1450 : 1000) + panel * .66;
  const phase = t + (girl ? .67 : 0);
  const blinkTime = (t + (girl ? 5.61 : 6.34)) % 6.6;
  const blink = max(bump(blinkTime, .12, .24), bump(blinkTime, 3, .25), .86 * bump(blinkTime, 3.39, .18));
  const beat = solo ? 4.45 : 3.55;
  const stage = t + panel * .35;
  const cycle = floor(stage / beat);
  const active = !light && (solo || cycle % 2 === Number(girl));
  const turn = solo ? cycle : floor(cycle / 2);
  let pose = active ? AUTO[Number(girl)][(turn + panel) % 4] : -1;
  let p = (stage % beat - 1.03) / 1.72;
  const manual = elapsed - actor.at;
  if (manual < 1600) {
    pose = actor.pose;
    p = manual / 1600;
  } else if (manual < 2100) {
    pose = -1;
  }
  if (p <= 0 || p >= 1) pose = -1;

  const reacting = pose >= 0;
  const strength = reacting ? pulse(p, 0, 1, .16, .25) : 0;
  const neutral = girl ? 1 : 0;
  const changesFace = reacting && pose !== neutral;
  const alt = changesFace && p > .08 && p < .89;
  const key = (girl ? 4 : 0) + (alt ? pose : neutral);
  const transition = changesFace ? bump(p, .002, .16) + bump(p, .81, .17) : 0;
  const pace = light ? .56 : 1;
  const turnIn = (girl ? -1 : 1) * (pulse(t % 8.4, .27, 2.43, .66, .56) - pulse(t % 8.4, 5.2, 7.4, .7, .66) * .62);
  const look = (.4 * sin(phase * 2.57) + .63 * turnIn) * (1 - strength);
  const wave = pose === 0 ? strength : 0;
  const shy = pose === 1 ? strength : 0;
  const cheer = pose === 2 ? strength : 0;
  const sleep = pose === 3 ? strength : 0;
  const swing = reacting ? sin(p * PI * 5) : 0;
  const tilt = pace * (.105 * sin(2.15 * phase) + .053 * sin(phase * 3.66) + .155 * look) * (1 - .73 * strength)
    + strength * (girl ? -.145 : .128) + swing * (cheer * .13 + shy * .094 + wave * .04) + sleep * .086;
  const lift = 7 * sin(phase * 3.05) * pace + 5 * look + transition * 19 + sleep * 9
    - (cheer * (12 + 13 * swing) + wave * 8 + shy * 5);
  return {
    key, girl, phase, tilt, lift, look, wave, shy, cheer, sleep, swing,
    idle: sin(2.57 * phase), blink: max(blink, transition * .9),
    special: pose === neutral ? strength : 0,
  };
}

module.exports = { ease, motion, newActor, perform };
