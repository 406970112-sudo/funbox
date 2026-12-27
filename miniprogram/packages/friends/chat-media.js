const { downloadMedia, uploadMedia } = require("../../utils/friends");
const { toast, reason } = require("./chat-common");
const { getAccessToken } = require("../../utils/auth");

// RecorderManager is shared with the game rooms. Register a single dispatcher.
let recorder, capture;
function finish(error, file) {
  const session = capture;
  if (!session) return;
  capture = null;
  getApp().friendVoiceRecording = false;
  clearTimeout(session.timer);
  const { page, stamp } = session;
  if (!page.live(stamp)) return;
  page.setData({ recording: false, cancelling: false });
  if (session.cancelled) return;
  if (error) return toast("无法录音，请检查麦克风权限");
  if (!file?.tempFilePath || file.duration < 700) return toast("说话时间太短");
  if (file.fileSize > 1048576) return toast("语音不能超过 1 MB");
  page.enqueue({ kind: "voice", duration: Math.max(1, Math.round(file.duration / 1000)) }, file.tempFilePath);
}
function stop(cancel) {
  if (!capture) return;
  capture.cancelled ||= cancel;
  if (capture.stopping) return;
  capture.stopping = true;
  capture.timer = setTimeout(() => finish(true), 3000);
  try { recorder.stop(); } catch { finish(true); }
}
function setup() {
  recorder = wx.getRecorderManager();
  recorder.onStart(() => { if (capture?.stopping) recorder.stop(); });
  recorder.onStop(result => finish(false, result));
  recorder.onError(() => finish(true));
  recorder.onInterruptionBegin?.(() => stop(true));
}
function mediaError(error) {
  if (!/cancel/i.test(error?.errMsg)) toast("获取媒体失败，请检查授权后重试");
}
// Returning from a native picker can dispatch success before Page.onShow.
// Only restore the preview. Sending still requires an active page and a tap.
function acceptsPick(page, stamp) {
  return stamp && stamp === page.session && page.owner === getAccessToken() && !page.data.archive;
}
module.exports = {
  async upload(item) {
    const result = await uploadMedia(item.path, item.kind === "image" ? "photo" : item.kind, this.to);
    if (!result?.mediaId) throw Error("上传未完成，请重试");
    return result.mediaId;
  },
  async file(mediaId) {
    const stamp = this.session;
    if (this.files[mediaId]) return this.files[mediaId];
    const task = this.downloads[mediaId] ||= downloadMedia(mediaId);
    try {
      const path = await task;
      if (!path || stamp !== this.session || this.owner !== getAccessToken()) throw Error("文件不可用");
      return this.files[mediaId] = path;
    } finally { if (this.downloads[mediaId] === task) delete this.downloads[mediaId]; }
  },
  loadImages(rows) {
    // Work in small batches. Failed downloads keep a tappable retry placeholder.
    const images = rows.filter(m => !m.revoked && m.kind === "image" && m.mediaId && !this.requested.has(m.mediaId));
    if (!images.length) return;
    for (const m of images) { this.requested.add(m.mediaId); this.imageQueue.push(m.mediaId); }
    this.drainImages();
  },
  drainImages() {
    const s = this.session;
    while (this.live(s) && this.workers < 3 && this.imageQueue.length) {
      const key = this.imageQueue.pop();
      this.workers++;
      this.file(key).then(path => {
        if (!this.live(s)) return;
        const patch = {};
        for (const field of ["rows","results"]) (this.data[field] || []).forEach((m, i) => {
          if (!m.revoked && m.mediaId === key) patch[field + "[" + i + "].media"] = path;
        });
        if (Object.keys(patch).length) this.setData(patch);
      }).catch(() => {}).finally(() => {
        if (this.session === s) { this.workers--; this.drainImages(); }
      });
    }
  },
  async openMedia(m) {
    const s = this.session;
    if (m.kind === "voice" && this.data.playing === m.id) return this.stopAudio();
    try {
      const path = m.path || await this.file(m.mediaId);
      if (!this.live(s)) return;
      if (m.kind === "image") {
        const urls = this.data.rows.filter(r => r.media && r.kind === "image").map(r => r.media);
        if (!urls.includes(path)) urls.push(path);
        this.renderRows();
        return wx.previewImage({ current: path, urls, fail: mediaError });
      }
      if (m.kind === "file") {
        const ext = String(m.filename).split(".").pop().toLowerCase();
        return wx.openDocument({ filePath: path, fileType: ext, showMenu: true, fail: () => toast("无法打开此文档") });
      }
      this.stopAudio();
      const audio = this.audio = wx.createInnerAudioContext();
      this.setData({ playing: m.id });
      audio.onEnded(() => { if (this.audio === audio) this.stopAudio(); });
      audio.onError(() => {
        if (this.audio !== audio) return;
        this.stopAudio();
        delete this.files[m.mediaId];
        toast("播放失败，请重试");
      });
      audio.src = path;
      audio.play();
    } catch (err) { if (this.live(s)) toast(reason(err)); }
  },
  stopAudio() {
    if (!this.audio) return;
    const audio = this.audio;
    this.audio = null;
    audio.destroy();
    this.setData({ playing: 0 });
  },
  beginVoice(e) {
    if (capture || !this.live() || this.data.recording) return;
    if (!wx.getRecorderManager) return toast("当前设备不支持录音");
    this.stopAudio();
    try {
      if (!recorder) setup();
      capture = { page: this, stamp: this.session, y: e.touches[0].clientY };
      getApp().friendVoiceRecording = true;
      this.setData({ recording: true, cancelling: false });
      recorder.start({ format: "mp3", sampleRate: 16000, numberOfChannels: 1, encodeBitRate: 48000, duration: 60000 });
    } catch { finish(true); }
  },
  moveVoice(e) {
    if (capture?.page !== this || !e.touches[0]) return;
    const cancelling = capture.y - e.touches[0].clientY > 50;
    if (cancelling !== this.data.cancelling) this.setData({ cancelling });
  },
  endVoice() { if (capture?.page === this) stop(this.data.cancelling); },
  cancelVoice() { if (capture?.page === this) stop(true); },
  choosePhotos() {
    const s = this.session;
    wx.chooseMedia({ count: 9, mediaType: ["image"], sizeType: ["compressed"], sourceType: ["album", "camera"],
      success: result => {
        if (!acceptsPick(this, s)) return;
        const photos = result.tempFiles.map(i => ({ path: i.tempFilePath, tooBig: i.size > 5242880, checked: i.size <= 5242880 }));
        this.setData({ photos, photoCount: photos.filter(p => p.checked).length, panel: "photos" });
      }, fail: mediaError });
  },
  previewPhoto(e) {
    wx.previewImage({ current: e.currentTarget.dataset.path, urls: this.data.photos.map(i => i.path) });
  },
  pickPhoto(e) {
    const photos = this.data.photos.slice(), i = e.currentTarget.dataset.index;
    if (photos[i].tooBig) return toast("图片不能超过 5 MB");
    photos[i] = { ...photos[i], checked: !photos[i].checked };
    this.setData({ photos, photoCount: photos.filter(p => p.checked).length });
  },
  sendPhotos() {
    const photos = this.data.photos.filter(i => i.checked && !i.tooBig);
    this.setData({ photos: [], panel: "", drawer: "" });
    photos.forEach(p => this.enqueue({ kind: "image" }, p.path));
  },
  chooseFile() {
    const s = this.session;
    wx.chooseMessageFile({ count: 1, type: "file", extension: ["pdf","doc","docx","xls","xlsx","ppt","pptx"],
      success: res => {
        if (!acceptsPick(this, s)) return;
        const file = res.tempFiles[0];
        if (file.size > 5242880) return toast("文档不能超过 5 MB");
        this.setData({ panel: "file", document: { name: file.name, path: file.path, size: file.size } });
      }, fail: mediaError });
  },
  sendFile() {
    const { name, path, size } = this.data.document;
    this.setData({ document: null, panel: "", drawer: "" });
    this.enqueue({ kind: "file", filename: name, size }, path);
  },
};
