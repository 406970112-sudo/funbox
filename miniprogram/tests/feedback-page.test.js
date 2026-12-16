require("./helpers/native-controller.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");

let accessToken = "account-token";
let accountId = "alice";
let submitCalls = [];
let submitError = null;
const storage = {};
const redirects = [];

const authPath = require.resolve("../utils/auth");
require.cache[authPath] = {
  id: authPath,
  filename: authPath,
  loaded: true,
  exports: {
    clearSession() {
      accessToken = "";
    },
    getAccessToken: () => accessToken,
    getStoredUser: () => ({ id: accountId }),
  },
};

const feedbackAPIPath = require.resolve("../utils/feedback-api");
require.cache[feedbackAPIPath] = {
  id: feedbackAPIPath,
  filename: feedbackAPIPath,
  loaded: true,
  exports: {
    getFeedbackErrorMessage: (error) => error.message,
    submitFeedback: async (input) => {
      submitCalls.push(input);
      if (submitError) throw submitError;
      return { id: "feedback-1" };
    },
  },
};

global.wx = {
  chooseMedia(options) {
    options.success({ tempFiles: [{ tempFilePath: "wxfile://screenshot.png", size: 2048 }] });
  },
  getStorageSync(key) {
    return storage[key] || "";
  },
  previewImage() {},
  redirectTo(options) {
    redirects.push(options);
  },
  removeStorageSync(key) {
    delete storage[key];
  },
  setStorageSync(key, value) {
    storage[key] = value;
  },
  showToast() {},
};
global.getCurrentPages = () => [{}, {}];

let pageDefinition;
global.Page = (definition) => {
  pageDefinition = definition;
};
require("../pages/feedback/index");

function createPage(data) {
  return {
    ...pageDefinition,
    data: { ...pageDefinition.data, ...data },
    setData(patch, callback) {
      this.data = { ...this.data, ...patch };
      if (callback) callback();
    },
  };
}

test("feedback page chooses one screenshot and blocks files over five megabytes", () => {
  accessToken = "account-token";
  const page = createPage();
  page.chooseImage();
  assert.equal(page.data.image.tempFilePath, "wxfile://screenshot.png");

  global.wx.chooseMedia = (options) => {
    options.success({ tempFiles: [{ tempFilePath: "wxfile://large.png", size: 6 * 1024 * 1024 }] });
  };
  page.chooseImage();
  assert.equal(page.data.image.tempFilePath, "wxfile://screenshot.png");
  assert.match(page.data.errorMessage, /5 MB/);
});

test("feedback page validates description and submits screenshot and text", async () => {
  accessToken = "account-token";
  submitCalls = [];
  submitError = null;
  const page = createPage({
    description: "结算之后页面一直显示加载中，请帮忙检查",
    descriptionCount: 20,
    image: { tempFilePath: "wxfile://screenshot.png", size: 2048 },
  });
  await page.handleSubmit();
  assert.equal(submitCalls.length, 1);
  assert.equal(submitCalls[0].description, "结算之后页面一直显示加载中，请帮忙检查");
  assert.equal(submitCalls[0].image.tempFilePath, "wxfile://screenshot.png");
  assert.equal(page.data.submitted, true);

  const invalidPage = createPage({ description: "太短", descriptionCount: 2 });
  await invalidPage.handleSubmit();
  assert.equal(submitCalls.length, 1);
  assert.match(invalidPage.data.errorMessage, /10～1000/);
});

test("feedback page redirects unauthenticated users to login", () => {
  accessToken = "";
  redirects.length = 0;
  const page = createPage();
  page.onShow();
  assert.equal(redirects.length, 1);
  assert.match(redirects[0].url, /mode=login/);
  assert.match(redirects[0].url, /returnTo=/);
});

test("feedback drafts are private to the active account and expired screenshots leave text intact", async () => {
  accessToken = "alice-token";
  accountId = "alice";
  const aliceKey = "funboxFeedbackDraftV2:alice";
  const bobKey = "funboxFeedbackDraftV2:bob";
  const image = { tempFilePath: "wxfile://expired.png", size: 2048 };
  const description = "结算之后页面一直显示加载中，请帮忙检查";
  storage.funboxFeedbackDraftV1 = { description: "设备上其他人的内容" };
  storage[aliceKey] = { description, image };
  let pending;
  wx.getFileSystemManager = () => ({ access(options) { pending = options; } });
  const page = createPage();
  page.onShow();
  assert.equal(pending.path, image.tempFilePath);
  assert.equal(page.data.description, description);
  assert.equal(page.data.checkingImage, true);
  assert.equal(page.data.image, null);
  submitCalls = [];
  await page.handleSubmit();
  assert.equal(submitCalls.length, 0);
  pending.fail();
  assert.equal(page.data.checkingImage, false);
  assert.match(page.data.draftNotice, /截图已失效/);
  assert.deepEqual(storage[aliceKey], { description, image: null });

  accessToken = "bob-token";
  accountId = "bob";
  page.onShow();
  assert.equal(page.data.description, "");
  assert.equal(page.data.draftNotice, "");
  page.handleDescription({ detail: { value: "新用户的反馈" } });
  assert.equal(storage[bobKey].description, "新用户的反馈");
  assert.equal(storage[aliceKey].description, description);
  page.clearDraft();
  assert.equal(storage[bobKey], undefined);

  accessToken = "alice-token";
  accountId = "alice";
  page.onShow();
  assert.match(page.data.draftNotice, /已恢复/);
  assert.equal(page.data.description, description);
  await page.handleSubmit();
  assert.equal(submitCalls.length, 1);
  assert.equal(storage[aliceKey], undefined);
});

test("feedback restores readable screenshots and ignores late results after clearing or changing accounts", () => {
  const key = "funboxFeedbackDraftV2:alice";
  const image = { tempFilePath: "wxfile://valid.png", size: 2048 };
  const draft = { description: "我的反馈", image };
  accessToken = "alice-token";
  accountId = "alice";
  storage[key] = draft;
  let pending;
  wx.getFileSystemManager = () => ({ access(options) { pending = options; } });
  const page = createPage();
  page.onShow();
  pending.success();
  assert.deepEqual(page.data.image, image);
  const reopened = createPage();
  reopened.onShow();
  reopened.clearDraft();
  pending.success();
  assert.equal(reopened.data.image, null);
  assert.equal(storage[key], undefined);
  storage[key] = draft;
  const switched = createPage();
  switched.onShow();
  accessToken = "bob-token";
  accountId = "bob";
  switched.onShow();
  pending.success();
  assert.equal(switched.data.description, "");
  assert.equal(switched.data.image, null);
  assert.deepEqual(storage[key], draft);
});

test("an old feedback request cannot erase a newer draft saved by a reopened form", async () => {
  accessToken = "alice-token";
  accountId = "alice";
  const key = "funboxFeedbackDraftV2:alice";
  storage[key] = { description: "第一份草稿已经提交，正在等待响应", image: null };
  const page = createPage();
  page.onShow();
  const pending = page.handleSubmit();
  page.onUnload();
  const reopened = createPage();
  reopened.onShow();
  reopened.handleDescription({ detail: { value: "第二份草稿" } });
  await pending;
  assert.equal(storage[key].description, "第二份草稿");
});
