const {loadAsset} = require('../../../utils/online-assets');
// Use this project's existing table library. Never queue delayed cues after leaving the page.
class Audio {
  constructor(resumeMusic) {
    this.channels = {};
    this.resumeMusic = resumeMusic;
    this.gain = 1;
  }
  setMicActive(active, resume = true) {
    if (this.micActive === active) return;
    this.micActive = active;
    if (active) this.stopAll();
    else if (resume) this.resumeMusic();
  }
  volume(channel) {
    return (channel === 'music' ? 0.19 : 0.36) * this.gain;
  }
  duck(joined, speaking) {
    this.gain = !joined ? 1 : speaking ? 0.1 : 0.35;
    for (const channel of Object.keys(this.channels)) {
      const ctx = this.channels[channel].ctx;
      if (ctx) ctx.volume = this.volume(channel);
    }
  }
  chatMessage(phraseId, incoming) {
    if (!incoming || !this.settings?.effects || this.micActive || Date.now() - this.lastPop < 1500) return;
    this.lastPop = Date.now();
    this.play('chat-pop', 'chat');
  }
  stop(channel) {
    const ref = this.channels[channel];
    if (!ref) return;
    delete this.channels[channel];
    if (ref.ctx) {
      try { ref.ctx.destroy(); } catch (_) {}
    }
  }
  stopAll() { Object.keys(this.channels).forEach(k => this.stop(k)); }
  play(name, channel = 'fx') {
    const loop = channel === 'music';
    if (this.micActive || !wx.createInnerAudioContext || (loop && this.channels.music)) return;
    this.stop(channel);
    const ref = { at:Date.now() };
    this.channels[channel] = ref;
    const done = () => { if (this.channels[channel] === ref) this.stop(channel); };
    loadAsset('three-card/' + name + '.mp3').then(path => {
      if (this.channels[channel] !== ref) return;
      if (!path || (!loop && Date.now() - ref.at > 350)) return done();
      const sound = ref.ctx = wx.createInnerAudioContext();
      sound.loop = loop;
      sound.volume = this.volume(channel);
      sound.onError(done);
      sound.onEnded(done);
      sound.src = path;
      sound.play();
    }).catch(done);
  }
}
module.exports = Audio;
