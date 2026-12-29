// 样稿只保存偏好，不持久化聊天内容、录音或账户信息。
const PREFS = "junqi.sample.social";
let saved = {};
try { saved = wx.getStorageSync(PREFS) || {}; } catch (_) {}
const initial = {
  propPrefs: { receive: saved.receive !== false, fast: !!saved.fast },
  propMuted: false, propTarget: null, propHits: {}, propHistory: [], propTray: false,
  talkSpeaking: {},
};
const panel = page => page.selectComponent?.("#socialPanel");
const methods = {
  openBoardProps(e) {
    if (this.data.phase !== "playing" || !this.data.online || this.data.liveReview) return;
    const stage = panel(this);
    if (!stage) return;
    if (this.data.propTarget != null) return stage.close();
    const edit = Number(e.currentTarget.dataset.propSeat) === 0;
    // 在棋桌页面测量，保留实际头像中心点和宽度，避免按屏幕比例猜测落点。
    const query = this.createSelectorQuery();
    for (const seat of [0, 1]) query.select("#player" + seat).boundingClientRect();
    query.exec(rects => {
      if (!panel(this) || this.data.sheet || this.data.offer) return;
      const points = rects.map(rect => rect && ({
        x: rect.left + rect.width / 2, y: rect.top + rect.height / 2, w: rect.width, h: rect.height,
      }));
      stage.open(points, edit);
    });
  },
  closeSocial() {
    panel(this)?.close(true);
    if (this.data.propTray || this.data.propTarget != null) this.setData({ propTray: false, propTarget: null });
  },
  onSocial({detail}) {
    if (detail.history) {
      this.setData({ propHistory: [detail.history, ...this.data.propHistory].slice(0, 12) });
    } else if (detail.fast != null) {
      this.propSetting({ currentTarget: { dataset: { prop: "fast" } }, detail: { value: detail.fast } });
    } else {
      this.setData(detail);
    }
  },
  editProps() {
    this.setData({sheet: ""}, () => wx.nextTick(() =>
      this.openBoardProps({currentTarget: {dataset: {propSeat: 0}}})));
  },
  propSetting({currentTarget, detail}) {
    const key = currentTarget.dataset.prop;
    if (key === "muted") return this.setData({propMuted: !!detail.value});
    const propPrefs = {...this.data.propPrefs, [key]: !!detail.value};
    this.setData({propPrefs});
    try { wx.setStorageSync(PREFS, propPrefs); } catch (_) { this.toast("偏好仅在本次生效"); }
  },
};
module.exports = { initial, methods };
