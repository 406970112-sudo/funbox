const {loadAsset} = require('../../utils/online-assets');
// Use this project's existing table library. Never queue delayed cues after leaving the page.
class Audio {
  constructor() { this.channels = {}; }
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
    if (!wx.createInnerAudioContext || (loop && this.channels.music)) return;
    this.stop(channel);
    const ref = { at:Date.now() };
    this.channels[channel] = ref;
    const done = () => { if (this.channels[channel] === ref) this.stop(channel); };
    loadAsset('three-card/' + name + '.mp3').then(path => {
      if (this.channels[channel] !== ref) return;
      if (!path || (!loop && Date.now() - ref.at > 350)) return done();
      const sound = ref.ctx = wx.createInnerAudioContext();
      sound.loop = loop;
      sound.volume = loop ? 0.19 : 0.36;
      sound.onError(done);
      sound.onEnded(done);
      sound.src = path;
      sound.play();
    }).catch(done);
  }
}
module.exports = Audio;
