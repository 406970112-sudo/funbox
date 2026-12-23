const { navigateTo } = require("../../../utils/page-entry");
const { withPlacement } = require("../../../utils/template-share");
const { withTemplate } = require("../../../utils/template-host");
const { shareCover } = require("../../../utils/online-assets");
const {
  getAccessToken
} = require('../../../utils/auth');
const {
  getMemeClient,
  runImageMedia,
  normalizeImage
} = require('../utils/meme');
const { reduceMotionEnabled, motionClass, shouldCelebrate } = require('../../../utils/ui-motion');
const haptics = require('../../../utils/haptics');
const DOUBLE_TAP_MS = 300;
Page(withTemplate("meme.detail", {
  data: {
    image: null,
    related: [],
    loading: true,
    error: '',
    favorite: false,
    favoriteBusy: false,
    favoritePending: false,
    favoriteEffect: false,
    reduceMotion: false,
    motionClass: '',
    stageBg: 'check',
    stageBgIndex: 0,
    heartBurst: null,
    toastText: '',
    toastTone: 'success',
    toastNonce: 0,
    busy: false,
    progress: 0,
    actionError: '',
    permissionDenied: false,
    imageFailed: false,
    sizeLabel: '',
    broken: {}
  },
  async onLoad(options = {}) {
    this.client = getMemeClient();
    this.id = options.id || '';
    this._active = true;
    this._lastToken = getAccessToken();
    wx.showShareMenu({
      menus: ['shareAppMessage']
    });
    return this.load();
  },
  onShow() {
    this._active = true;
    this.setData({reduceMotion: reduceMotionEnabled(), motionClass: motionClass?.() || ''});
    const token = getAccessToken();
    if (token !== this._lastToken) {
      this._lastToken = token;
      this._wasHidden = false;
      this._favoriteOperation = null;
      this.setData({
        favorite: false,
        favoriteBusy: false,
        favoritePending: false,
        favoriteEffect: false,
        actionError: ''
      });
      this.load();
      return;
    }
    if (this._wasHidden && !this.data.image && this.data.loading) {
      this._wasHidden = false;
      this.load();
    } else if (this._wasHidden && this.data.image && !this.data.favoriteBusy) {
      this._wasHidden = false;
      const id = this.data.image.id;
      this.setData({
        favorite: this.client.favoriteState?.(id, this.data.favorite) ?? this.data.favorite,
        favoritePending: Boolean(token && this.client.pendingFavorite(id))
      });
    }
  },
  onHide() {
    this._active = false;
    this._wasHidden = true;
    this.clearHeroTap();
    this.setData({busy: false, favoriteEffect: false});
    this._operationGeneration = (this._operationGeneration || 0) + 1;
    this._generation = (this._generation || 0) + 1;
  },
  onUnload() {
    this._active = false;
    this.clearHeroTap();
    this._favoriteOperation = null;
    this._operationGeneration = (this._operationGeneration || 0) + 1;
    this._generation = (this._generation || 0) + 1;
  },
  async load() {
    const generation = this._generation = (this._generation || 0) + 1;
    this.setData({
      loading: true,
      error: '',
      favoriteEffect: false
    });
    try {
      if (!this.id) throw new Error('缺少图片编号');
      const r = await this.client.detail(this.id);
      if (!this._active || generation !== this._generation) return;
      const image = normalizeImage(r.image);
      const pending = this.client.pendingFavorite(image.id);
      this.setData({
        image,
        related: (r.related || []).slice(0, 12).map(normalizeImage),
        favorite: pending ? pending.desired : !!image.favorite,
        favoritePending: Boolean(pending && getAccessToken()),
        loading: false,
        imageFailed: false,
        sizeLabel: image.bytes > 1024 * 1024 ? (image.bytes / 1024 / 1024).toFixed(1) + ' MB' : Math.ceil(image.bytes / 1024) + ' KB'
      });
      this.client.remember(image);
      if (!this._viewRecorded) {
        this._viewRecorded = true;
        this.client.event(image.id, 'view').catch(() => {});
      }
    } catch (e) {
      if (this._active && generation === this._generation) this.setData({
        loading: false,
        error: e.message
      });
    }
  },
  async favorite({heroTap} = {}) {
    if (this.data.favoriteBusy || !this.data.image) return;
    const {favorite: previous, image} = this.data;
    const token = getAccessToken();
    const desired = !previous;
    const operation = this._favoriteOperation = {};
    const visibilityGeneration = this._operationGeneration;
    const isCurrent = () => this._favoriteOperation === operation && token === getAccessToken();
    let favoriteEffect = false;
    if (!heroTap) this.clearHeroTap();
    this.setData({
      favorite: desired,
      favoriteBusy: true,
      favoriteEffect: false,
      actionError: ''
    });
    try {
      const confirmed = await this.client.favorite(image, desired);
      const celebrate = desired && confirmed === true && isCurrent() && this._active
        && visibilityGeneration === this._operationGeneration && !this.data.reduceMotion
        && (!shouldCelebrate || shouldCelebrate())
        && (!token || !this.client.pendingFavorite(image.id));
      if (celebrate && heroTap) this.showHeart(heroTap);
      favoriteEffect = celebrate && !heroTap;
    } catch (e) {
      if (isCurrent()) {
        const pending = this.client.pendingFavorite(image.id);
        this.setData({favorite: pending ? pending.desired : previous, actionError: pending && token ? '' : e.message});
      }
    } finally {
      if (isCurrent()) {
        this._favoriteOperation = null;
        this.setData({favoriteBusy: false, favoriteEffect, favoritePending: !!token && !!this.client.pendingFavorite(image.id)});
      }
    }
  },
  async retryFavoriteSync() {
    const token = getAccessToken();
    if (!token || this.data.favoriteBusy || !this.data.favoritePending || !this.data.image) return;
    const id = this.data.image.id;
    const operation = this._favoriteOperation = {};
    this.setData({favoriteBusy:true});
    try {
      await this.client.mergeFavorites();
    } catch (_) {
      // The account-scoped queue retains the intent for another manual retry.
    } finally {
      if (this._favoriteOperation === operation && token === getAccessToken()) {
        this._favoriteOperation = null;
        const pending = Boolean(this.client.pendingFavorite(id));
        this.setData({favoritePending:pending, favoriteBusy:false});
        if (this._active) this.showToastPill(pending ? '同步失败，请稍后重试' : '收藏已同步',pending ? 'warn' : 'success');
      }
    }
  },
  preview() {
    if (!this.data.image) return;
    const {url, thumbnailUrl} = this.data.image;
    const source = this.data.imageFailed && thumbnailUrl ? thumbnailUrl : url;
    wx.previewImage({
      urls: [source],
      current: source,
      fail: () => {
        if (this._active) this.setData({
          actionError: '预览失败，请重试或分享页面'
        });
      }
    });
  },
  imageError() {
    this.setData({
      imageFailed: true
    });
  },
  retryImage() {
    this.clearHeroTap();
    this.setData({
      imageFailed: false
    });
  },
  relatedError(e) {
    this.setData({
      ['broken.' + e.currentTarget.dataset.id]: true
    });
  },
  async save() {
    return this.runMedia('save');
  },
  async shareImage() {
    return this.runMedia('share');
  },
  openCaption() {
    const image = this.data.image;
    if (!image || this.data.busy) return;
    const source = this.data.imageFailed && image.thumbnailUrl ? image.thumbnailUrl : image.url;
    if (!source) return;
    if (haptics && haptics.tapLight) haptics.tapLight();
    navigateTo(wx, {
      url: '/packages/meme/caption/index?url=' + encodeURIComponent(source)
        + '&title=' + encodeURIComponent(image.title || '表情包配字')
        + '&animated=' + (image.animated ? '1' : '0')
        + '&id=' + encodeURIComponent(image.id || ''),
    });
  },
  async runMedia(action) {
    return runImageMedia(this, this.data.image, action, wx);
  },
  openSettings() {
    wx.openSetting({
      fail: () => this.setData({
        actionError: '无法打开设置，请在微信中检查相册权限'
      })
    });
  },
  openRelated(e) {
    wx.redirectTo({
      url: withPlacement('/packages/meme/detail/index?id=' + encodeURIComponent(e.currentTarget.dataset.id), this._tplPlacement)
    });
  },
  openCategory(e) {
    navigateTo(wx, {
      url: '/packages/meme/library/index?category=' + encodeURIComponent(e.currentTarget.dataset.id) + '&title=' + encodeURIComponent(e.currentTarget.dataset.title)
    });
  },
  copySource() {
    const image = this.data.image;
    const online = image && (image.sourceId || image.sourceName);
    const url = online ? image.sourcePageUrl : 'https://zhaoolee.com/ChineseBQB/';
    if (url && /^https:\/\//i.test(url)) {
      wx.setClipboardData({
        data: url,
        success: () => {
          if (haptics && haptics.tapLight) haptics.tapLight();
          this.showToastPill('已复制来源网址', 'success');
        },
      });
    }
  },
  showToastPill(text, tone = 'success') {
    this.setData({ toastText: text, toastTone: tone, toastNonce: (this.data.toastNonce || 0) + 1 });
  },
  selectStageBg(e) {
    const bg = e.currentTarget.dataset.bg || 'check';
    const order = ['check', 'light', 'dark'];
    const idx = Math.max(0, order.indexOf(bg));
    if (haptics && haptics.tapLight) haptics.tapLight();
    this.setData({ stageBg: bg, stageBgIndex: idx });
  },
  clearHeroTap() {
    if (this._singleTapTimer != null) clearTimeout(this._singleTapTimer);
    if (this._heartTimer != null) clearTimeout(this._heartTimer);
    this._singleTapTimer = this._heartTimer = null;
    if (this.data.heartBurst) this.setData({heartBurst:null});
  },
  showHeart(spot) {
    this.setData({heartBurst: spot});
    this._heartTimer = setTimeout(() => {
      this._heartTimer = null;
      if (this._active) this.setData({heartBurst:null});
    }, 500);
  },
  onHeroTap(e) {
    if (this._singleTapTimer != null) {
      this.clearHeroTap();
      if (this.data.favoriteBusy) return;
      if (this.data.favorite) {
        this.showToastPill(this.data.favoritePending ? '已保留在本机，待同步' : '已在我的藏图中', 'info');
        return;
      }
      const touch = e.changedTouches?.[0];
      const heroTap = {x: touch?.clientX ?? e.detail?.x ?? 180, y: touch?.clientY ?? e.detail?.y ?? 180};
      if (haptics && haptics.tapLight) haptics.tapLight();
      return this.favorite({heroTap});
    }
    this._singleTapTimer = setTimeout(() => {
      this._singleTapTimer = null;
      if (this._active) this.preview();
    }, DOUBLE_TAP_MS);
  },
  report() {
    navigateTo(wx, {
      url: '/pages/feedback/index'
    });
  },
  onShareAppMessage() {
    const image = this.data.image;
    return {
      title: image ? image.title : '你的功能盒 · 表情包',
      path: withPlacement('/packages/meme/detail/index?id=' + encodeURIComponent(this.id), this._tplPlacement),
      imageUrl: image ? image.thumbnailUrl : shareCover("tools")
    };
  },
}));
