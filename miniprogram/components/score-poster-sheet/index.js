const { buildPosterModel, drawPosterOnCanvas } = require("../../utils/score-poster");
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

    rebuildModel() {
      const model = buildPosterModel({
        room: this.properties.room,
        settlementRows: this.properties.settlementRows,
        settlementTransfers: this.properties.settlementTransfers,
        settlementRateText: this.properties.settlementRateText,
        options: {
          showTransfers: this.data.showTransfers,
          showMoney: this.data.showMoney,
        },
      });
      this.setData({
        model,
        motionClass: motionClass(),
        canvasWidth: model.width,
        canvasHeight: model.height,
      });
    },

    selectTheme(event) {
      const idx = Number(event.currentTarget.dataset.index);
      const key = THEME_KEYS[idx] || "blue";
      if (key === this.data.themeKey) return;
      if (haptics && haptics.tapLight) haptics.tapLight();
      this.setData({ themeIndex: idx, themeKey: key });
    },

    toggleTransfers() {
      if (haptics && haptics.tapLight) haptics.tapLight();
      this.setData({ showTransfers: !this.data.showTransfers }, () => this.rebuildModel());
    },

    toggleMoney() {
      if (haptics && haptics.tapLight) haptics.tapLight();
      this.setData({ showMoney: !this.data.showMoney }, () => this.rebuildModel());
    },

    close() {
      if (this.data.exporting || this.data.closing) return;
      haptics.tapLight();
      if (this.data.motionClass) return this.triggerEvent("close");
      this.setData({ closing: true });
      this._closeTimer = setTimeout(() => this.triggerEvent("close"), 250);
    },

    noop() {},

    renderToTempFile() {
      return new Promise((resolve, reject) => {
        const model = this.data.model;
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
              const logoImage = await this.loadCanvasImage(canvas, "/assets/icons/funbox-logo.png");
              drawPosterOnCanvas(ctx, model, this.data.themeKey, { logoImage });
              wx.canvasToTempFilePath({
                canvas,
                x: 0,
                y: 0,
                width: model.width,
                height: model.height,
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
        if (!canvas || typeof canvas.createImage !== "function") {
          resolve(null);
          return;
        }
        let settled = false;
        const finish = (value) => {
          if (settled) return;
          settled = true;
          resolve(value);
        };
        const timer = setTimeout(() => finish(null), 1500);
        try {
          const img = canvas.createImage();
          img.onload = () => { clearTimeout(timer); finish(img); };
          img.onerror = () => { clearTimeout(timer); finish(null); };
          img.src = src;
        } catch (error) {
          clearTimeout(timer);
          finish(null);
        }
      });
    },

    async sharePoster() {
      if (this.data.exporting) return;
      if (haptics && haptics.tapMedium) haptics.tapMedium();
      this.setData({ exporting: true });
      try {
        const filePath = await this.renderToTempFile();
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
        const filePath = await this.renderToTempFile();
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
