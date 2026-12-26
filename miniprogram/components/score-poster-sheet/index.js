const { buildPosterModel, drawPosterOnCanvas } = require("../../utils/score-poster");
const { loadAsset } = require("../../utils/online-assets");
const haptics = require("../../utils/haptics");
const { motionClass } = require("../../utils/ui-motion");

const THEME_KEYS = ["blue", "gold", "dark"];

Component({
  properties: {
    visible: { type: Boolean, value: false },
    room: { type: Object, value: null },
    settlementRows: { type: Array, value: [] },
    settlementTransfers: { type: Array, value: [] },
    settlementRateText: { type: String, value: "" },
  },

  data: {
    themeIndex: 0,
    themeKey: "blue",
    showTransfers: true,
    showMoney: true,
    model: null,
    previewFile: "",
    previewFailed: false,
    exporting: false,
    closing: false,
    canvasWidth: 750,
    canvasHeight: 920,
    toastText: "",
    toastTone: "success",
    toastNonce: 0,
  },

  observers: {
    visible() {
      clearTimeout(this._closeTimer);
      if (this.data.closing) this.setData({ closing: false });
    },
    "visible, room, settlementRows, settlementTransfers, settlementRateText": function (visible) {
      if (visible) this.rebuildModel();
    },
  },

  lifetimes: {
    detached() {
      clearTimeout(this._closeTimer);
      this._previewRevision = null;
    },
  },

  methods: {
    showNotice(text, tone = "success") {
      this.setData({
        toastText: text,
        toastTone: tone,
        toastNonce: (this.data.toastNonce || 0) + 1,
      });
    },

    rebuildModel({ showTransfers = this.data.showTransfers, showMoney = this.data.showMoney } = {}) {
      const model = buildPosterModel({
        room: this.properties.room,
        settlementRows: this.properties.settlementRows,
        settlementTransfers: this.properties.settlementTransfers,
        settlementRateText: this.properties.settlementRateText,
        options: { showTransfers, showMoney },
      });
      this.updatePoster({
        model,
        showTransfers,
        showMoney,
        motionClass: motionClass(),
        canvasWidth: model.width,
        canvasHeight: model.height,
      });
    },

    // 带称号的战报用同一张高清 PNG 预览、转发和保存。切换主题或隐藏金额时，
    // 先撤下旧图，再串行使用同一个 canvas，只发布最后一次请求的结果。
    updatePoster(patch) {
      const model = patch.model || this.data.model;
      if (!model?.championTitle) return this.setData(patch);
      const revision = {};
      this._previewRevision = revision;
      const current = () => this._previewRevision === revision && this.properties.visible;
      this.setData({ ...patch, previewFile: "", previewFailed: false }, () => {
        this._drawing = (this._drawing || Promise.resolve()).then(async () => {
          if (!current()) return;
          try {
            const previewFile = await this.renderToTempFile();
            if (current()) this.setData({ previewFile });
          } catch {
            if (current()) this.setData({ previewFailed: true });
          }
        });
      });
    },

    selectTheme(event) {
      const idx = Number(event.currentTarget.dataset.index);
      const key = THEME_KEYS[idx] || "blue";
      if (key === this.data.themeKey) return;
      if (haptics && haptics.tapLight) haptics.tapLight();
      this.updatePoster({ themeIndex: idx, themeKey: key });
    },

    toggleTransfers() {
      if (haptics && haptics.tapLight) haptics.tapLight();
      this.rebuildModel({ showTransfers: !this.data.showTransfers });
    },

    toggleMoney() {
      if (haptics && haptics.tapLight) haptics.tapLight();
      this.rebuildModel({ showMoney: !this.data.showMoney });
    },

    toggleAnonymous() {
      if (this.data.exporting || !this.properties.room?.pointsMatch) return;
      // 新匿名数据由页面生成，等待它到达时不能继续转发旧图。
      this._previewRevision = null;
      this.setData({ previewFile: "", previewFailed: false });
      this.triggerEvent("anonymous", { value: !this.properties.room.anonymous });
    },

    close() {
      if (this.data.exporting || this.data.closing) return;
      haptics.tapLight();
      if (this.data.motionClass) return this.triggerEvent("close");
      this.setData({ closing: true });
      this._closeTimer = setTimeout(() => this.triggerEvent("close"), 250);
    },

    noop() {},

    previewImageError(event) {
      if (event.currentTarget.dataset.src === this.data.previewFile) {
        this.setData({ previewFile: "", previewFailed: true });
      }
    },

    posterFile() {
      if (!this.data.model?.championTitle) return this.renderToTempFile();
      if (!this.data.previewFile) throw new Error("poster_not_ready");
      return this.data.previewFile;
    },

    async loadPosterAssets(canvas, model) {
      const logo = this.loadCanvasImage(canvas, loadAsset("brand/funbox-logo.png"));
      if (!model.battle || !model.mvp) return { logoImage: await logo };
      const { avatar, fallback, frame } = model.battle;
      const [logoImage, frameImage, avatarImage] = await Promise.all([
        logo,
        this.loadCanvasImage(canvas, frame),
        this.loadCanvasImage(canvas, avatar),
      ]);
      const portrait = avatarImage || await this.loadCanvasImage(canvas, fallback);
      return { logoImage, frameImage, avatarImage: portrait };
    },

    renderToTempFile() {
      return new Promise((resolve, reject) => {
        const { model, themeKey } = this.data;
        if (!model) {
          reject(new Error("poster_empty"));
          return;
        }
        const query = this.createSelectorQuery();
        query
          .select("#scorePosterCanvas")
          .fields({ node: true, size: true })
          .exec((res) => {
            const target = res && res[0];
            if (!target || !target.node) {
              reject(new Error("canvas_unavailable"));
              return;
            }
            const renderCanvas = async () => {
              const canvas = target.node;
              const dpr = 2;
              canvas.width = model.width * dpr;
              canvas.height = model.height * dpr;
              const ctx = canvas.getContext("2d");
              ctx.scale(dpr, dpr);
              const assets = await this.loadPosterAssets(canvas, model);
              drawPosterOnCanvas(ctx, model, themeKey, assets);
              wx.canvasToTempFilePath({
                canvas,
                x: 0,
                y: 0,
                // 2D 画布按实际像素导出完整图，避免裁掉高清画布的右下区域。
                ...(model.championTitle ? {} : { width: model.width, height: model.height }),
                destWidth: model.width * dpr,
                destHeight: model.height * dpr,
                fileType: "png",
                success: (fileRes) => resolve(fileRes.tempFilePath),
                fail: reject,
              });
            };
            renderCanvas().catch(reject);
          });
      });
    },

    loadCanvasImage(canvas, src) {
      return new Promise((resolve) => {
        if (!src || !canvas || typeof canvas.createImage !== "function") {
          resolve(null);
          return;
        }
        let settled = false;
        const finish = (value) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          resolve(value);
        };
        // 下载和解码共用时限。网络慢时先用画布绘制“盒”字，后台下载仍可写入缓存。
        const timer = setTimeout(() => finish(null), 1500);
        Promise.resolve(src).then(path => {
          if (settled || !path) return finish(null);
          const img = canvas.createImage();
          img.onload = () => finish(img);
          img.onerror = () => finish(null);
          img.src = path;
        }).catch(() => finish(null));
      });
    },

    async sharePoster() {
      if (this.data.exporting) return;
      if (haptics && haptics.tapMedium) haptics.tapMedium();
      this.setData({ exporting: true });
      try {
        const filePath = await this.posterFile();
        if (typeof wx.showShareImageMenu === "function") {
          wx.showShareImageMenu({
            path: filePath,
            success: () => {
              if (haptics && haptics.notifySuccess) haptics.notifySuccess();
              this.showNotice("已打开微信转发菜单", "success");
            },
            fail: (err) => {
              if (err && /cancel/i.test(err.errMsg || "")) return;
              this.saveTempFileToAlbum(filePath);
            },
          });
        } else {
          await this.saveTempFileToAlbum(filePath);
        }
      } catch (error) {
        if (haptics && haptics.notifyWarn) haptics.notifyWarn();
        this.showNotice("战报生成失败，请重试", "error");
      } finally {
        this.setData({ exporting: false });
      }
    },

    async savePoster() {
      if (this.data.exporting) return;
      if (haptics && haptics.tapMedium) haptics.tapMedium();
      this.setData({ exporting: true });
      try {
        const filePath = await this.posterFile();
        await this.saveTempFileToAlbum(filePath);
      } catch (error) {
        if (haptics && haptics.notifyWarn) haptics.notifyWarn();
        this.showNotice("保存失败，请重试", "error");
      } finally {
        this.setData({ exporting: false });
      }
    },

    saveTempFileToAlbum(filePath) {
      return new Promise((resolve) => {
        wx.saveImageToPhotosAlbum({
          filePath,
          success: () => {
            if (haptics && haptics.notifySuccess) haptics.notifySuccess();
            this.showNotice("高清战报已保存到相册", "success");
            resolve(true);
          },
          fail: (err) => {
            const msg = String((err && err.errMsg) || "");
            if (/cancel/i.test(msg)) {
              resolve(false);
              return;
            }
            if (/auth|deny|authorize/i.test(msg)) {
              wx.showModal({
                title: "需要相册权限",
                content: "请在设置中允许「你的功能盒」保存图片到相册，以便保存高清战报。",
                confirmText: "去设置",
                success: (modalRes) => {
                  if (modalRes.confirm && typeof wx.openSetting === "function") {
                    wx.openSetting({});
                  }
                },
              });
            } else {
              if (haptics && haptics.notifyWarn) haptics.notifyWarn();
              this.showNotice("保存相册失败，请稍后重试", "error");
            }
            resolve(false);
          },
        });
      });
    },
  },
});
