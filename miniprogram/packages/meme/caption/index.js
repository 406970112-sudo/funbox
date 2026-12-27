const { withTemplate } = require("../../../utils/template-host");
const { mediaUrl } = require("../utils/meme");
const { reduceMotionEnabled, motionClass } = require("../../../utils/ui-motion");
const haptics = require("../../../utils/haptics");
const {
  CAPTION_STYLES,
  CAPTION_POSITIONS,
  CAPTION_PHRASES,
  computeCaptionLayout,
  drawCaptionedMeme,
} = require("../utils/caption");

function safeDecode(value) {
  if (!value) return "";
  try {
    return decodeURIComponent(value);
  } catch (error) {
    return String(value);
  }
}

Page(withTemplate("meme.caption", {
  data: {
    styles: CAPTION_STYLES,
    positions: CAPTION_POSITIONS,
    phrases: CAPTION_PHRASES,
    title: "",
    animated: false,
    loading: true,
    loadError: "",
    style: "banner",
    position: "bottom",
    positionIndex: 0,
    topText: "",
    bottomText: "",
    fontSize: 38,
    previewWidthRpx: 520,
    previewHeightRpx: 520,
    exporting: false,
    actionError: "",
    permissionDenied: false,
    motionClass: "",
    toastText: "",
    toastTone: "success",
    toastNonce: 0,
  },

  onLoad(options = {}) {
    this._active = true;
    this._generation = 0;
    const rawUrl = safeDecode(options.url);
    this._sourceUrl = mediaUrl(rawUrl);
    this._imageSize = { width: 640, height: 640 };
    const title = safeDecode(options.title) || "表情包配字";
    const [topText, bottomText] = safeDecode(options.caption).split("\n").map(t => Array.from(t).slice(0, 24).join(""));
    const fontSize = Number(options.size);
    const position = topText ? bottomText ? "both" : "top" : "bottom";
    this.setData({
      topText: topText || "", bottomText: bottomText || "", position,
      positionIndex: CAPTION_POSITIONS.findIndex(item => item.id === position),
      style: CAPTION_STYLES.some(item => item.id === options.style) ? options.style : "banner",
      fontSize: Number.isInteger(fontSize) && fontSize >= 26 && fontSize <= 54 ? fontSize : 38,
      title,
      animated: options.animated === "1",
      motionClass: motionClass?.() || "",
    });
    this.loadSourceImage();
  },

  onShow() {
    this._active = true;
    this.setData({ motionClass: motionClass?.() || "" });
    if (this._resumeCanvas) {
      this._resumeCanvas = false;
      if (!this._localPath) return this.loadSourceImage();
      const generation = this._generation;
      this.setData({ loading: false }, () => {
        if (this._active && generation === this._generation) this.initCanvasAndRender(generation);
      });
    }
  },

  onAccessRevoked(status) {
    // A rejected template unmounts the native node. A short recheck keeps it.
    if (status === "rechecking" && this._canvas) return;
    this._generation++;
    this._resumeCanvas = true;
    this._canvas = this._ctx = this._img = null;
    this.setData({ exporting: false });
  },

  onHide() {
    this._active = false;
    if (!this._canvas && !this.data.loadError) {
      this._generation++;
      this._resumeCanvas = true;
    }
  },

  onUnload() {
    this._active = false;
    this._generation = (this._generation || 0) + 1;
    this._canvas = null;
    this._ctx = null;
    this._img = null;
  },

  showToastPill(text, tone = "success") {
    this.setData({
      toastText: text,
      toastTone: tone,
      toastNonce: (this.data.toastNonce || 0) + 1,
    });
  },

  async loadSourceImage() {
    const gen = (this._generation || 0) + 1;
    this._generation = gen;
    if (!this._sourceUrl) {
      this.setData({ loading: false, loadError: "缺少有效的图片地址，请返回重选表情包" });
      return;
    }
    this.setData({ loading: true, loadError: "", actionError: "", permissionDenied: false });
    try {
      const localPath = await new Promise((resolve, reject) => {
        wx.downloadFile({
          url: this._sourceUrl,
          success: res => {
            if (res.statusCode === 200 && res.tempFilePath) resolve(res.tempFilePath);
            else reject(new Error("图片下载失败"));
          },
          fail: () => reject(new Error("图片下载失败，请检查网络后重试")),
        });
      });
      if (!this._active || gen !== this._generation) return;

      const info = await new Promise(resolve => {
        wx.getImageInfo({
          src: localPath,
          success: res => resolve({ width: res.width || 640, height: res.height || 640 }),
          fail: () => resolve({ width: 640, height: 640 }),
        });
      });
      if (!this._active || gen !== this._generation) return;

      this._localPath = localPath;
      this._imageSize = info;
      this.setData({ loading: false }, () => {
        if (this._active && gen === this._generation) this.initCanvasAndRender(gen);
      });
    } catch (error) {
      if (this._active && gen === this._generation) {
        this.setData({ loading: false, loadError: error.message || "图片加载失败，请重试" });
      }
    }
  },

  initCanvasAndRender(gen) {
    const query = wx.createSelectorQuery();
    query
      .select("#memeCaptionCanvas")
      .fields({ node: true, size: true })
      .exec(res => {
        const target = res && res[0];
        if (!this._active || gen !== this._generation || !target || !target.node) return;
        const canvas = target.node;
        const ctx = canvas.getContext("2d");
        const img = canvas.createImage();
        img.onload = () => {
          if (!this._active || gen !== this._generation) return;
          this._canvas = canvas;
          this._ctx = ctx;
          this._img = img;
          this.renderCanvas();
        };
        img.onerror = () => {
          if (this._active && gen === this._generation) {
            this.setData({ loadError: "图片解码失败，请重试或更换一张表情包" });
          }
        };
        img.src = this._localPath;
      });
  },

  currentLayout() {
    const ctx = this._ctx;
    const measureWidth = ctx ? text => ctx.measureText(text).width : null;
    if (ctx) {
      const prelim = computeCaptionLayout({
        imageWidth: this._imageSize.width,
        imageHeight: this._imageSize.height,
        style: this.data.style,
        position: this.data.position,
        topText: this.data.topText,
        bottomText: this.data.bottomText,
        fontSize: this.data.fontSize,
      });
      ctx.font = `900 ${prelim.scalePx}px "PingFang SC", "Microsoft YaHei", sans-serif`;
    }
    return computeCaptionLayout({
      imageWidth: this._imageSize.width,
      imageHeight: this._imageSize.height,
      style: this.data.style,
      position: this.data.position,
      topText: this.data.topText,
      bottomText: this.data.bottomText,
      fontSize: this.data.fontSize,
      measureWidth,
    });
  },

  renderCanvas() {
    const layout = this.currentLayout();
    if (
      this.data.previewWidthRpx !== layout.previewWidthRpx ||
      this.data.previewHeightRpx !== layout.previewHeightRpx
    ) {
      this.setData({
        previewWidthRpx: layout.previewWidthRpx,
        previewHeightRpx: layout.previewHeightRpx,
      });
    }
    if (!this._canvas || !this._ctx || !this._img) return;
    if (this._canvas.width !== layout.canvasWidth) this._canvas.width = layout.canvasWidth;
    if (this._canvas.height !== layout.canvasHeight) this._canvas.height = layout.canvasHeight;
    drawCaptionedMeme(this._ctx, this._img, layout);
  },

  selectPosition(e) {
    const position = e.currentTarget.dataset.position || "bottom";
    const positionIndex = Math.max(0, CAPTION_POSITIONS.findIndex(item => item.id === position));
    if (position === this.data.position) return;
    if (haptics && haptics.tapLight) haptics.tapLight();
    this.setData({ position, positionIndex, actionError: "" }, () => this.renderCanvas());
  },

  selectStyle(e) {
    const style = e.currentTarget.dataset.style || "banner";
    if (style === this.data.style) return;
    if (haptics && haptics.tapLight) haptics.tapLight();
    this.setData({ style, actionError: "" }, () => this.renderCanvas());
  },

  onTopInput(e) {
    this.setData({ topText: e.detail.value, actionError: "" }, () => this.renderCanvas());
  },

  onBottomInput(e) {
    this.setData({ bottomText: e.detail.value, actionError: "" }, () => this.renderCanvas());
  },

  clearField(e) {
    const field = e.currentTarget.dataset.field;
    if (field !== "topText" && field !== "bottomText") return;
    this.setData({ [field]: "" }, () => this.renderCanvas());
  },

  applyPhrase(e) {
    const phrase = e.currentTarget.dataset.phrase || "";
    if (!phrase) return;
    if (haptics && haptics.tapLight) haptics.tapLight();
    const field = this.data.position === "top" ? "topText" : "bottomText";
    this.setData({ [field]: phrase, actionError: "" }, () => this.renderCanvas());
  },

  onFontSizeChange(e) {
    const fontSize = Number(e.detail.value) || 38;
    this.setData({ fontSize }, () => this.renderCanvas());
  },

  resetText() {
    if (haptics && haptics.tapLight) haptics.tapLight();
    this.setData({ topText: "", bottomText: "", actionError: "" }, () => this.renderCanvas());
  },

  exportCanvasFile() {
    if (!this._canvas || !this._img) return Promise.reject(new Error("画布尚未就绪，请稍候"));
    this.renderCanvas();
    return new Promise((resolve, reject) => {
      wx.canvasToTempFilePath({
        canvas: this._canvas,
        fileType: "png",
        quality: 1,
        success: res => resolve(res.tempFilePath),
        fail: () => reject(new Error("导出图片失败，请重试")),
      });
    });
  },

  async shareEdited() {
    if (this.data.exporting || this.data.loading) return;
    const generation = this._generation;
    this.setData({ exporting: true, actionError: "", permissionDenied: false });
    try {
      const filePath = await this.exportCanvasFile();
      if (!this._active || generation !== this._generation) return;
      if (typeof wx.showShareImageMenu === "function") {
        await new Promise((resolve, reject) => {
          wx.showShareImageMenu({
            path: filePath,
            success: resolve,
            fail: err => reject(err || new Error("分享失败")),
          });
        });
      } else {
        await new Promise((resolve, reject) => {
          wx.previewImage({
            urls: [filePath],
            current: filePath,
            success: resolve,
            fail: err => reject(err || new Error("预览失败")),
          });
        });
      }
    } catch (error) {
      if (this._active && !/cancel/i.test((error && (error.errMsg || error.message)) || "")) {
        this.setData({ actionError: "调起分享失败，可先保存到相册再发送" });
      }
    } finally {
      if (this._active) this.setData({ exporting: false });
    }
  },

  async saveEdited() {
    if (this.data.exporting || this.data.loading) return;
    const generation = this._generation;
    this.setData({ exporting: true, actionError: "", permissionDenied: false });
    try {
      const filePath = await this.exportCanvasFile();
      if (!this._active || generation !== this._generation) return;
      await new Promise((resolve, reject) => {
        wx.saveImageToPhotosAlbum({
          filePath,
          success: resolve,
          fail: err => reject(err || new Error("保存失败")),
        });
      });
      if (this._active) {
        if (haptics && haptics.tapLight) haptics.tapLight();
        this.showToastPill("已保存到手机相册", "success");
      }
    } catch (error) {
      const msg = (error && (error.errMsg || error.message)) || "";
      if (this._active && !/cancel/i.test(msg)) {
        const denied = /auth|deny|permission/i.test(msg);
        this.setData({
          actionError: denied ? "未开启相册保存权限，请授权后重试" : "保存失败，请稍后重试",
          permissionDenied: denied,
        });
      }
    } finally {
      if (this._active) this.setData({ exporting: false });
    }
  },

  openSettings() {
    wx.openSetting({
      fail: () => this.setData({ actionError: "无法打开设置，请在微信中检查相册权限" }),
    });
  },
}));
