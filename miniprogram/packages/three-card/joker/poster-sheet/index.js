const { buildPosterModel, drawPosterOnCanvas } = require('./canvas')
const { loadAsset } = require('../../../../utils/online-assets')
const haptics = require('../../../../utils/haptics')
const { motionClass } = require('../../../../utils/ui-motion')

Component({
  properties: {
    visible: { type: Boolean, value: false },
    feedback: { type: Boolean, value: true },
    animate: { type: Boolean, value: true },
    room: { type: Object, value: null },
    settlementRows: { type: Array, value: [] }
  },
  data: {
    themeIndex: 0, themeKey: 'blue', themes: ['经典爽蓝', '巡演流金', '极夜霓虹'],
    anonymous: false, model: null, previewFile: '', previewFailed: false,
    exporting: false, closing: false, toastText: '', toastTone: 'success', toastNonce: 0
  },
  observers: {
    'visible, room, settlementRows': function (visible, room, rows) {
      clearTimeout(this._closeTimer)
      this._previewRevision = null
      if (visible && room && rows.length) this.rebuildModel()
      else this.setData({ previewFile: '', model: null })
    }
  },
  lifetimes: {
    detached() {
      clearTimeout(this._closeTimer)
      this._previewRevision = null
    }
  },
  methods: {
    showNotice(text, tone = 'success') {
      this.setData({ toastText: text, toastTone: tone, toastNonce: this.data.toastNonce + 1 })
    },
    noop() {},
    close() {
      if (this.data.exporting || this.data.closing) return
      this._previewRevision = null
      if (this.data.feedback) haptics.tapLight()
      if (this.data.motionClass) return this.triggerEvent('close')
      this.setData({ closing: true })
      this._closeTimer = setTimeout(() => this.triggerEvent('close'), 250)
    },
    selectTheme(event) {
      const themeIndex = Number(event.currentTarget.dataset.index)
      const themeKey = ['blue', 'gold', 'dark'][themeIndex]
      if (!themeKey || themeKey === this.data.themeKey || this.data.exporting) return
      if (this.data.feedback) haptics.tapLight()
      this.setData({ themeIndex, themeKey })
      this.rebuildModel()
    },
    toggleAnonymous() {
      if (this.data.exporting) return
      this.setData({ anonymous: !this.data.anonymous })
      this.rebuildModel()
    },
    // Serialize use of the 2D canvas. A stale render may never be shared,
    // especially after the player hides the names on the poster.
    rebuildModel() {
      const model = buildPosterModel(this.data)
      const revision = {}
      this._previewRevision = revision
      const current = () => this._previewRevision === revision && this.data.visible
      this.setData({ model, previewFile: '', previewFailed: false, closing: false, motionClass: this.data.animate === false ? 'motion-reduced' : motionClass() }, () => {
        this._drawing = (this._drawing || Promise.resolve()).then(async () => {
          if (!current()) return
          try {
            const previewFile = await this.renderToTempFile()
            if (current()) this.setData({ previewFile })
          } catch {
            if (current()) this.setData({ previewFailed: true })
          }
        })
      })
    },
    previewImageError(event) {
      if (event.currentTarget.dataset.src === this.data.previewFile) {
        this.setData({ previewFile: '', previewFailed: true })
      }
    },
    async renderToTempFile() {
      const { model, themeKey } = this.data
      const canvas = await new Promise(resolve => {
        this.createSelectorQuery().select('#scorePosterCanvas').fields({ node: true })
          .exec(result => resolve(result && result[0] && result[0].node))
      })
      if (!canvas) throw new Error('canvas_unavailable')
      canvas.width = model.width * 2
      canvas.height = model.height * 2
      const ctx = canvas.getContext('2d')
      ctx.scale(2, 2)
      const logo = await this.loadCanvasImage(canvas, loadAsset('brand/funbox-logo.png'))
      drawPosterOnCanvas(ctx, model, themeKey, logo)
      return new Promise((resolve, reject) => wx.canvasToTempFilePath({
        canvas, x: 0, y: 0, destWidth: canvas.width, destHeight: canvas.height, fileType: 'png',
        success: result => resolve(result.tempFilePath), fail: reject
      }))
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
    preview() {
      const { previewFile } = this.data
      if (!previewFile || this.data.exporting) return
      wx.previewImage({ current: previewFile, urls: [previewFile],
        fail: () => this.showNotice('预览失败，请重试', 'error') })
    },
    sharePoster() {
      const path = this.data.previewFile
      if (!path || this.data.exporting) return
      if (!wx.showShareImageMenu) return this.preview()
      haptics.tapMedium()
      wx.showShareImageMenu({
        path,
        fail: err => {
          if (!/cancel/i.test(err.errMsg || '')) this.preview()
        }
      })
    },
    async savePoster() {
      const filePath = this.data.previewFile
      if (!filePath || this.data.exporting) return
      this.setData({ exporting: true })
      try {
        await this.saveTempFileToAlbum(filePath)
      } catch {
        this.showNotice('保存失败，请重试', 'error')
      } finally {
        this.setData({ exporting: false })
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
