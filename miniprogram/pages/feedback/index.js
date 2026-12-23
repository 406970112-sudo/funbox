const { navigateTo } = require("../../utils/page-entry");
const { withTemplate } = require("../../utils/template-host");
const { returnToTab } = require("../../utils/tab-navigation");
const { clearSession, getAccessToken, getStoredUser } = require("../../utils/auth");
const { getFeedbackErrorMessage, submitFeedback } = require("../../utils/feedback-api");
const haptics = require("../../utils/haptics");
const { motionClass } = require("../../utils/ui-motion");

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

function draftKey() {
  // The old device-wide draft has no owner and must not be shown to a different account.
  const user = getAccessToken() && getStoredUser();
  return user && user.id ? `funboxFeedbackDraftV2:${user.id}` : "";
}

function runeLength(value) {
  return Array.from(String(value || "")).length;
}

Page(withTemplate("feedback.create", {
  data: {
    motionClass: "",
    draftNotice: "",
    checkingImage: false,
    description: "",
    descriptionCount: 0,
    image: null,
    errorMessage: "",
    submitting: false,
    submitted: false,
    confettiTrigger: 0,
  },

  onShow() {
    this.setData({ motionClass: motionClass() });
    const key = draftKey();
    if (key !== this._draftKey || (this.data.submitting && this._submitToken !== getAccessToken())) this.restoreDraft(key);
    if (!getAccessToken()) this.redirectToAuth();
  },

  onUnload() {
    this._unloaded = true;
    clearTimeout(this._authTimer);
  },

  restoreDraft(key) {
    this._submitToken = null;
    this._draftKey = key;
    const check = this._imageCheck = {};
    let draft;
    try { draft = key && wx.getStorageSync(key); } catch (error) { /* Keep the form usable. */ }
    const description = typeof draft?.description === "string" ? draft.description : "";
    const image = draft?.image;
    this.setData({
      description, descriptionCount: runeLength(description), image: null,
      submitting: false, submitted: false, errorMessage: "", checkingImage: !!image,
      draftNotice: description || image ? "已恢复草稿" : "",
    });
    if (!image) return;
    const finish = valid => {
      if (this._unloaded || this._imageCheck !== check || key !== draftKey()) return;
      this.setData({
        image: valid ? image : null, checkingImage: false,
        draftNotice: valid ? "已恢复草稿" : (description ? "已恢复文字，截图已失效，请重新选择" : "截图已失效，请重新选择"),
      });
      this.saveDraft();
    };
    try {
      if (typeof image.tempFilePath !== "string" || !image.tempFilePath || image.size > MAX_IMAGE_BYTES) return finish(false);
      wx.getFileSystemManager().access({ path: image.tempFilePath, success: () => finish(true), fail: () => finish(false) });
    } catch (error) { finish(false); }
  },

  clearDraft() {
    if (this.data.submitting) return;
    this._imageCheck = null;
    this.setData({ draftNotice: "", checkingImage: false, description: "", descriptionCount: 0, image: null, errorMessage: "" });
    this.saveDraft();
  },

  redirectToAuth() {
    if (this.redirecting) return;
    this.redirecting = true;
    wx.redirectTo({
      url: `/pages/auth/index?mode=login&returnTo=${encodeURIComponent("/pages/feedback/index")}`,
    });
  },

  saveDraft() {
    if (!this._draftKey || this._draftKey !== draftKey() || this.data.checkingImage) return;
    try {
      const { description, image } = this.data;
      if (!description && !image) wx.removeStorageSync(this._draftKey);
      else wx.setStorageSync(this._draftKey, { description, image });
    } catch (error) {
      this.setData({ draftNotice: "本机存储不可用，草稿未更新" });
    }
  },

  handleDescription(event) {
    if (this.data.submitting || this.data.checkingImage) return;
    const description = event.detail.value;
    this.setData({
      description,
      descriptionCount: runeLength(description),
      errorMessage: "",
    });
    this.saveDraft();
  },

  chooseImage() {
    if (this.data.submitting || this.data.checkingImage) return;
    const token = getAccessToken();
    wx.chooseMedia({
      count: 1,
      mediaType: ["image"],
      sourceType: ["album", "camera"],
      sizeType: ["compressed"],
      success: (result) => {
        if (this._unloaded || token !== getAccessToken() || this.data.submitting) return;
        const file = result.tempFiles && result.tempFiles[0];
        if (!file || !file.tempFilePath) return;
        if (Number(file.size) > MAX_IMAGE_BYTES) {
          this.setData({ errorMessage: "截图不能超过 5 MB，请压缩后重试。" });
          return;
        }
        this.setData({
          image: {
            tempFilePath: file.tempFilePath,
            size: Number(file.size) || 0,
          },
          errorMessage: "",
          draftNotice: "",
        });
        this.saveDraft();
      },
      fail: (error) => {
        if (this._unloaded || token !== getAccessToken()) return;
        const message = String((error && error.errMsg) || "");
        if (!message.includes("cancel")) {
          this.setData({ errorMessage: "无法选择截图，请检查相册或相机权限。" });
        }
      },
    });
  },

  previewImage() {
    if (!this.data.image || !this.data.image.tempFilePath) return;
    wx.previewImage({
      current: this.data.image.tempFilePath,
      urls: [this.data.image.tempFilePath],
    });
  },

  removeImage() {
    if (this.data.submitting) return;
    this.setData({ image: null, errorMessage: "" });
    this.saveDraft();
  },

  openHistory() {
    navigateTo(wx, { url: "/pages/feedback/history/index" });
  },

  async handleSubmit() {
    if (this.data.submitting || this.data.checkingImage) return;
    const description = this.data.description.trim();
    const length = runeLength(description);
    if (length < 10 || length > 1000) {
      this.setData({ errorMessage: "请填写 10～1000 个字符的问题描述。" });
      return;
    }
    const token = getAccessToken();
    if (!token) {
      this.redirectToAuth();
      return;
    }
    const key = draftKey();
    if (this._draftKey !== undefined && this._draftKey !== key) return this.restoreDraft(key);

    const draft = { description: this.data.description, image: this.data.image };
    this._submitToken = token;
    this.setData({ submitting: true, errorMessage: "" });
    try {
      await submitFeedback({ description, image: draft.image });
      if (token !== getAccessToken() || this._submitToken !== token) return;
      if (key) {
        // A newer form may have saved a different draft while this request was pending.
        try {
          const stored = wx.getStorageSync(key);
          if (stored && stored.description === draft.description && stored.image?.tempFilePath === draft.image?.tempFilePath) {
            wx.removeStorageSync(key);
          }
        } catch (error) { /* Submission has already succeeded. */ }
      }
      if (this._unloaded) return;
      if (haptics && haptics.notifySuccess) haptics.notifySuccess();
      this.setData({ submitting: false, submitted: true, confettiTrigger: Date.now() });
    } catch (error) {
      if (this._unloaded || token !== getAccessToken() || this._submitToken !== token) return;
      if (error && error.statusCode === 401) {
        this.saveDraft();
        clearSession();
        this.setData({ submitting: false, errorMessage: "登录状态已失效，请重新登录。" });
        this._authTimer = setTimeout(() => { if (!getAccessToken()) this.redirectToAuth(); }, 500);
        return;
      }
      this.setData({
        submitting: false,
        errorMessage: getFeedbackErrorMessage(error),
      });
    }
  },

  goBack() {
    if (getCurrentPages().length > 1) {
      wx.navigateBack();
      return;
    }
    returnToTab("/pages/profile/index");
  },
}));
