// No autoplay. A short noise transient and three decaying resonances model
// the wood strike. Capture, check and result cues use different rhythms.
let audioCtx, noiseBuffer;
let soundOn = true;
function wakeAudio() {
  const Context = window.AudioContext || window.webkitAudioContext;
  if (!Context) return;
  if (!audioCtx) {
    audioCtx = new Context();
    noiseBuffer = audioCtx.createBuffer(1, Math.floor(audioCtx.sampleRate * .025), audioCtx.sampleRate);
    const channel = noiseBuffer.getChannelData(0);
    for (let i = 0; i < channel.length; i++) channel[i] = Math.random() * 2 - 1;
  }
  if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
}
function cue(kind) {
  if (!soundOn || !audioCtx) return;
  const ctx = audioCtx;
  function voice(hz, strength, duration, delay, bend = 1) {
    const node = hz ? ctx.createOscillator() : ctx.createBufferSource();
    const gain = ctx.createGain();
    const t = ctx.currentTime + delay;
    if (hz) {
      node.frequency.setValueAtTime(hz, t);
      node.frequency.exponentialRampToValueAtTime(hz * bend, t + duration);
    } else node.buffer = noiseBuffer;
    gain.gain.setValueAtTime(.0001, t);
    gain.gain.exponentialRampToValueAtTime(strength, t + .002);
    gain.gain.exponentialRampToValueAtTime(.0001, t + duration);
    node.connect(gain).connect(ctx.destination);
    node.start(t);
    node.stop(t + duration + .01);
  }
  function knock(base, strength, delay = 0) {
    voice(0, strength * .45, .024, delay);
    voice(base, strength, .135, delay, .65);
    voice(base * 2.16, strength * .5, .08, delay, .89);
    voice(base * 3.43, strength * .2, .042, delay);
  }
  if (kind === 'move') return knock(465, .23);
  if (kind === 'pick') return knock(820, .072);
  if (kind === 'capture') { knock(720, .19); knock(292, .33, .055); return; }
  const notes = {
    hint:[660,880], undo:[740,494], check:[294,440,587], tick:[950],
    win:[523,659,784,1046,1318], loss:[440,392,294], draw:[523,587,784],
    start:[392,523,784], on:[659,880],
  };
  notes[kind].forEach((hz, i) => {
    voice(hz, .095, .42, i * .098);
    voice(hz * 2.01, .026, .17, i * .098);
  });
}
