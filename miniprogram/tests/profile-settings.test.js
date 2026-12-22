require("./helpers/native-controller.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { API_BASE_URL, ACCESS_TOKEN_STORAGE_KEY } = require("../config/index");

const storage = {};
const requests = [];
const uploads = [];
const navigations = [];
const toasts = [];
let responseUser;
let requestError;
let uploadError;
let mediaResult;
let mediaError;
let confirmLogout;
let syncedAuth;

global.wx = {
  getStorageSync: (key) => storage[key],
  setStorageSync: (key, value) => { storage[key] = value; },
  removeStorageSync: (key) => { delete storage[key]; },
  request(options) {
    requests.push(options);
    options.success(requestError || { statusCode: 200, data: { user: responseUser } });
  },
  uploadFile(options) {
    uploads.push(options);
    if (uploadError && uploadError.errMsg) return options.fail(uploadError);
    options.success(uploadError || { statusCode: 200, data: JSON.stringify({ user: responseUser }) });
  },
  chooseMedia(options) {
    if (mediaError) options.fail(mediaError);
    else options.success(mediaResult);
  },
  showModal(options) {
    options.success({ confirm: confirmLogout });
    if (options.complete) options.complete();
  },
  showToast(options) { toasts.push(options); },
  redirectTo(options) { navigations.push(options); },
  switchTab(options) { navigations.push(options); },
};
global.getApp = () => ({ syncAuthState() { syncedAuth += 1; } });
const { clearSession, getCurrentUser, getStoredUser, saveSession, updateDisplayName } = require("../utils/auth");
let definition;
global.Page = (page) => { definition = page; };
require("../pages/profile-settings/index");
let profile;
global.Component = ({ data, methods }) => { profile = { data, ...methods }; };
require("../pages/profile/panel");

function createPage(controller = definition) {
  return {
    ...controller,
    data: { ...controller.data },
    setData(patch) { this.data = { ...this.data, ...patch }; },
  };
}

test.beforeEach(() => {
  responseUser = { id: "u1", username: "13800138000", displayName: "牌友", avatarUrl: "/avatars/old.png" };
  saveSession({ accessToken: "account-token", user: responseUser });
  requests.length = uploads.length = navigations.length = toasts.length = 0;
  requestError = uploadError = mediaError = null;
  mediaResult = { tempFiles: [{ tempFilePath: "wxfile://avatar.png", size: 1024 }] };
  confirmLogout = true;
  syncedAuth = 0;
});

test("settings loads the current account with an absolute avatar URL", async () => {
  const page = createPage();
  await page.loadProfile();
  assert.equal(page.data.displayName, "牌友");
  assert.equal(page.data.avatarUrl, API_BASE_URL.replace(/\/api\/v1\/?$/, "") + "/avatars/old.png");
  assert.equal(requests[0].header.Authorization, "Bearer account-token");
});

test("settings does not render the WeChat login or binding card", () => {
  const template = fs.readFileSync(path.resolve(__dirname, "../pages/profile-settings/index.wxml"), "utf8");

  assert.doesNotMatch(template, /微信登录|绑定微信|wechat-binding-card|wechat-bind-button/);
  assert.match(template, /bindtap="logout"/);
});

test("a WeChat account can copy its full FunBox ID from settings", async () => {
  responseUser = { ...responseUser, id: "db15896f-bb99-470c-baf2-1a1e615b8143", accountType: "wechat", username: "" };
  let clipboard;
  wx.setClipboardData = (options) => { clipboard = options.data; };
  try {
    const page = createPage();
    await page.loadProfile();
    assert.equal(page.data.funBoxId, responseUser.id);
    page.copyFunBoxId();
    assert.equal(clipboard, responseUser.id);
    wx.removeStorageSync(ACCESS_TOKEN_STORAGE_KEY);
    clipboard = "";
    page.copyFunBoxId();
    assert.equal(clipboard, "");
  } finally {
    delete wx.setClipboardData;
  }
});

test("saving a nickname trims it and updates persistent account state", async () => {
  const page = createPage();
  await page.loadProfile();
  page.handleNameInput({ detail: { value: "  新牌友  " } });
  responseUser = { ...responseUser, displayName: "新牌友" };
  await page.saveName();
  assert.equal(requests.at(-1).method, "PATCH");
  assert.equal(requests.at(-1).url, API_BASE_URL + "/users/me");
  assert.deepEqual(requests.at(-1).data, { displayName: "新牌友" });
  assert.equal(getStoredUser().displayName, "新牌友");
  assert.equal(page.data.displayName, "新牌友");
  assert.equal(page.data.saving, false);
  assert.ok(syncedAuth > 0);
});

test("invalid names do not reach the server and failed saves retain the draft", async () => {
  const page = createPage();
  for (const value of ["   ", "a".repeat(33)]) {
    page.handleNameInput({ detail: { value } });
    await page.saveName();
    assert.ok(page.data.errorMessage);
  }
  assert.equal(requests.length, 0);
  page.handleNameInput({ detail: { value: "待保存" } });
  requestError = { statusCode: 500, data: { error: "server_error" } };
  await page.saveName();
  assert.equal(page.data.displayName, "待保存");
  assert.equal(getStoredUser().displayName, "牌友");
  assert.equal(page.data.saving, false);
  assert.ok(page.data.errorMessage);
});

test("avatar uploads persist remotely while preserving an unsaved nickname", async () => {
  const page = createPage();
  await page.loadProfile();
  page.handleNameInput({ detail: { value: "未保存的昵称" } });
  responseUser = { ...responseUser, avatarUrl: "/avatars/new.png" };
  await page.chooseAvatar();
  assert.equal(uploads[0].url, API_BASE_URL + "/users/me/avatar");
  assert.equal(uploads[0].name, "avatar");
  assert.equal(uploads[0].filePath, "wxfile://avatar.png");
  assert.equal(uploads[0].header.Authorization, "Bearer account-token");
  assert.equal(getStoredUser().avatarUrl, "/avatars/new.png");
  assert.equal(page.data.displayName, "未保存的昵称");
  assert.equal(page.data.uploading, false);
});

test("album uploads display the saved photo immediately in settings and My Profile, even offline", async t => {
  const files = new Map();
  wx.env = { USER_DATA_PATH: "wxfile://usr" };
  wx.getFileSystemManager = () => ({
    copyFileSync(from, to) { files.set(to, from); },
    unlink({ filePath }) { files.delete(filePath); },
  });
  t.after(() => { delete wx.env; delete wx.getFileSystemManager; });
  const mine = createPage(profile);
  await mine.loadProfile();
  const page = createPage();
  await page.loadProfile();
  const old = page.data.avatarUrl;
  page.toggleAvatarPicker();
  page.selectAvatar({ currentTarget: { dataset: { id: "cat" } } });
  responseUser = { ...responseUser, avatarUrl: "/avatars/photo-1.png" };
  await page.chooseAvatar();
  assert.equal(toasts.at(-1).title, "头像已更新");
  assert.equal(page.data.selectedAvatar, "");
  const local = page.data.avatarUrl;
  assert.equal(files.get(local), mediaResult.tempFiles[0].tempFilePath);
  assert.equal(getStoredUser().avatarUrl, responseUser.avatarUrl);
  page.handleAvatarError({ currentTarget: { dataset: { src: old } } });
  assert.equal(page.data.avatarUrl, local);

  requestError = { statusCode: 503 };
  await mine.loadProfile();
  assert.equal(mine.data.avatarUrl, local);
  requestError = null;
  await mine.loadProfile();
  assert.equal(mine.data.avatarUrl, local);
  const reopened = createPage();
  await reopened.loadProfile();
  assert.equal(reopened.data.avatarUrl, local);
  reopened.handleAvatarError({ currentTarget: { dataset: { src: local } } });
  assert.equal(reopened.data.avatarUrl, "https://www.xwhub.cn/avatars/photo-1.png");

  responseUser = { ...responseUser, avatarUrl: "/avatars/photo-2.jpg" };
  mediaResult.tempFiles[0].tempFilePath = "wxfile://next.jpg";
  await reopened.chooseAvatar();
  assert.notEqual(reopened.data.avatarUrl, local);
  assert.deepEqual([...files], [[reopened.data.avatarUrl, "wxfile://next.jpg"]]);
  reopened.logout();
  assert.equal(files.size, 0);
});

test("a full file cache uses the selected photo until it expires, then loads the server avatar", async t => {
  wx.env = { USER_DATA_PATH: "wxfile://usr" };
  let expired = false;
  wx.getFileSystemManager = () => ({
    copyFileSync() { throw new Error("Storage full"); },
    accessSync() { if (expired) throw new Error("File not found"); },
  });
  t.after(() => { delete wx.env; delete wx.getFileSystemManager; });
  const page = createPage();
  await page.loadProfile();
  responseUser = { ...responseUser, avatarUrl: "/avatars/uploaded.png" };
  await page.chooseAvatar();
  assert.equal(page.data.errorMessage, "");
  assert.equal(page.data.avatarUrl, "wxfile://avatar.png");
  assert.equal(getStoredUser().avatarUrl, responseUser.avatarUrl);
  page.handleNameInput({ detail: { value: "新名字" } });
  responseUser = { ...responseUser, displayName: "新名字" };
  await page.saveName();
  assert.equal(page.data.displayName, "新名字");
  await page.loadProfile();
  assert.equal(page.data.avatarUrl, "wxfile://avatar.png");
  expired = true;
  await page.loadProfile();
  assert.equal(page.data.avatarUrl, "https://www.xwhub.cn/avatars/uploaded.png");
});

test("an album upload finishing after an account switch cannot cache or display the previous user's photo", async t => {
  const copy = t.mock.fn();
  wx.env = { USER_DATA_PATH: "wxfile://usr" };
  wx.getFileSystemManager = () => ({ copyFileSync: copy });
  t.after(() => { delete wx.env; delete wx.getFileSystemManager; });
  const nextUser = { id: "u2", displayName: "新账号", avatarUrl: "/avatars/u2.jpg" };
  t.mock.method(wx, "uploadFile", ({ success }) => {
    saveSession({ accessToken: "other-token", user: nextUser });
    success({ statusCode: 200, data: { user: { ...responseUser, avatarUrl: "/avatars/late.jpg" } } });
  });
  await createPage().chooseAvatar();
  assert.equal(copy.mock.callCount(), 0);
  assert.deepEqual(getStoredUser(), nextUser);
  assert.equal(toasts.length, 0);
});

test("a blocked preset upload posts the verified JPEG to the same authenticated endpoint", async t => {
  const digest = require("../config/asset-seed")["avatars/boy-shirt.jpg"];
  const jpeg = fs.readFileSync(path.join(__dirname, "../../frontend/assets/avatars/boy-shirt.jpg"));
  wx.env = { USER_DATA_PATH: "wxfile://usr" };
  wx.downloadFile = ({ success }) => success({ statusCode: 200, tempFilePath: "tmp/boy.jpg" });
  wx.getFileSystemManager = () => ({
    getFileInfo: ({ success }) => success({ digest }),
    copyFileSync() { throw new Error("Storage full"); },
    readFile: ({ filePath, success }) => {
      assert.equal(filePath, "tmp/boy.jpg");
      success({ data: Uint8Array.from(jpeg).buffer });
    },
  });
  t.after(() => { delete wx.env; delete wx.downloadFile; delete wx.getFileSystemManager; });
  uploadError = { errMsg: "uploadFile:fail url not in domain list" };
  responseUser = { ...responseUser, avatarUrl: "/avatars/boy.jpg" };
  const page = createPage();
  page.toggleAvatarPicker();
  page.selectAvatar({ currentTarget: { dataset: { id: "boy-shirt" } } });
  await page.confirmAvatar();
  assert.equal(page.data.errorMessage, "");
  assert.equal(requests.length, 1);
  const { url, method, header, data } = requests[0];
  assert.equal(url, API_BASE_URL + "/users/me/avatar");
  assert.equal(method, "POST");
  assert.equal(header.Authorization, "Bearer account-token");
  assert.ok(data instanceof ArrayBuffer);
  const form = await new Request(url, { method, headers: header, body: data }).formData();
  assert.deepEqual(Buffer.from(await form.get("avatar").arrayBuffer()), jpeg);
  assert.equal(page.data.pickerOpen, false);
  assert.equal(getStoredUser().avatarUrl, "/avatars/boy.jpg");
});

test("photo fallback stops on account change during the file read", async t => {
  uploadError = { errMsg: "uploadFile:fail URL not in domain list" };
  wx.getFileSystemManager = () => ({
    readFile({ success }) {
      saveSession({ accessToken: "new-token", user: { id: "u2" } });
      success({ data: new ArrayBuffer(4) });
    },
  });
  t.after(() => { delete wx.getFileSystemManager; });
  await createPage().chooseAvatar();
  assert.equal(getStoredUser().id, "u2");
  assert.equal(requests.length, 0);
});

test("a blocked photo fallback explains the domain issue and keeps the old avatar", async t => {
  uploadError = { errMsg: "uploadFile:fail url not in domain list" };
  wx.getFileSystemManager = () => ({
    readFile: ({ success }) => success({ data: new ArrayBuffer(4) }),
  });
  t.after(() => { delete wx.getFileSystemManager; });
  t.mock.method(wx, "request", ({ fail }) => fail({ errMsg: "request:fail url not in domain list" }));
  const page = createPage();
  await page.chooseAvatar();
  assert.match(page.data.errorMessage, /域名/);
  assert.equal(page.data.uploading, false);
  assert.equal(getStoredUser().avatarUrl, "/avatars/old.png");
});

test("upload timeouts do not submit a photo twice", async () => {
  uploadError = { errMsg: "uploadFile:fail timeout" };
  const page = createPage();
  await page.chooseAvatar();
  assert.equal(uploads.length, 1);
  assert.equal(requests.length, 0);
  assert.equal(getStoredUser().avatarUrl, "/avatars/old.png");
});

test("oversized and failed avatars keep the previous avatar", async () => {
  const page = createPage();
  await page.loadProfile();
  const previousAvatar = page.data.avatarUrl;
  mediaResult.tempFiles[0].size = 3 * 1024 * 1024 + 1;
  await page.chooseAvatar();
  assert.equal(uploads.length, 0);
  assert.ok(page.data.errorMessage);
  mediaResult.tempFiles[0].size = 1024;
  uploadError = { statusCode: 415, data: JSON.stringify({ error: "avatar_type_invalid" }) };
  await page.chooseAvatar();
  assert.equal(page.data.avatarUrl, previousAvatar);
  assert.match(page.data.errorMessage, /JPG|PNG/);
  assert.equal(page.data.uploading, false);
});

test("canceling avatar selection leaves the form unchanged", async () => {
  const page = createPage();
  mediaError = { errMsg: "chooseMedia:fail cancel" };
  await page.chooseAvatar();
  assert.equal(uploads.length, 0);
  assert.equal(page.data.errorMessage, "");
  assert.equal(page.data.uploading, false);
});

test("预设头像的预览、选择和回显复用在线资源，主包和个人资料分包不带头像", () => {
  assert.ok(require("../app.json").subPackages.some(pkg => pkg.root === "pages/profile-settings" && pkg.pages.includes("index")));
  const { packOptions } = require("../project.config.json");
  for (const dir of ["assets/avatars", "pages/profile-settings/avatars"]) {
    assert.ok(!packOptions.include.some(rule => rule.value === dir));
    assert.ok(!fs.existsSync(path.resolve(__dirname, "..", dir)));
  }
  for (const name of ["profile/panel", "profile-settings/index"]) {
    const template = fs.readFileSync(path.join(__dirname, "../pages", name + ".wxml"), "utf8");
    assert.match(template, /<fb-asset\b[^>]*src="{{avatarPresetKey}}"[^>]*fallback=""/);
    assert.doesNotMatch(template, /pages\/profile-settings\/avatars/);
  }
  const picker = fs.readFileSync(path.resolve(__dirname, "../pages/profile-settings/index.wxml"), "utf8");
  for (const id of ["item.id", "selectedAvatar"]) {
    assert.ok(picker.includes(`src="avatars/{{${id}}}.jpg"`));
  }
  const seed = require("../config/asset-seed");
  const page = createPage();
  page.toggleAvatarPicker();
  const groups = page.data.avatarGroups;
  assert.deepEqual(groups.map(group => group.label), ["女生", "男生", "动物", "植物", "风景"]);
  assert.equal(page.data.avatarGroupIndex, 0);
  const images = new Set();
  for (const [index, group] of groups.entries()) {
    page.switchAvatarGroup({ currentTarget: { dataset: { index } } });
    assert.equal(page.data.avatarGroupIndex, index);
    assert.equal(group.items.length, 9);
    for (const { id, name } of group.items) {
      assert.ok(name.trim());
      const file = path.resolve(__dirname, "../../frontend/assets/avatars", id + ".jpg");
      const image = fs.readFileSync(file);
      assert.equal(image.readUInt16BE(0), 0xffd8);
      assert.equal(image.readUInt16BE(image.length - 2), 0xffd9);
      const digest = createHash("sha1").update(image).digest("hex");
      assert.equal(seed[`avatars/${id}.jpg`], digest, id);
      images.add(digest);
      page.selectAvatar({ currentTarget: { dataset: { id } } });
      assert.equal(page.data.selectedAvatar, id);
    }
  }
  assert.equal(images.size, 45);
  page.switchAvatarGroup({ currentTarget: { dataset: { index: 0 } } });
  assert.equal(page.data.selectedAvatar, groups.at(-1).items.at(-1).id);
  page.toggleAvatarPicker();
  assert.equal(page.data.selectedAvatar, "");
  assert.equal(uploads.length, 0);
  assert.equal(getStoredUser().avatarUrl, "/avatars/old.png");
});

test("首次打开时只上传经过校验的 JPEG，所有预设头像保存后都能在重新登录时复用", async t => {
  const files = new Map();
  const seed = require("../config/asset-seed");
  wx.env = { USER_DATA_PATH: "wxfile://usr" };
  wx.downloadFile = ({ url, success }) => {
    const id = url.split("/").pop().split(".")[0];
    const bytes = fs.readFileSync(path.resolve(__dirname, "../../frontend/assets/avatars", id + ".jpg"));
    files.set(url, bytes);
    success({ statusCode: 200, tempFilePath: url });
  };
  wx.getFileSystemManager = () => ({
    getFileInfo({ filePath, success }) { success({ digest: createHash("sha1").update(files.get(filePath)).digest("hex") }); },
    copyFileSync(src, dest) { files.set(dest, files.get(src)); },
    accessSync(file) { assert.ok(files.has(file)); },
  });
  t.after(() => { delete wx.env; delete wx.downloadFile; delete wx.getFileSystemManager; });
  const page = createPage();
  for (const [index, group] of page.data.avatarGroups.entries()) {
    for (const { id } of group.items) {
      page.toggleAvatarPicker();
      page.switchAvatarGroup({ currentTarget: { dataset: { index } } });
      page.selectAvatar({ currentTarget: { dataset: { id } } });
      responseUser = { ...responseUser, avatarUrl: `/avatars/${id}.jpg`, avatarPreset: id };
      await page.confirmAvatar();
      const file = uploads.at(-1).filePath;
      const digest = seed[`avatars/${id}.jpg`];
      assert.deepEqual(files.get(file), files.get(`https://xwhub.cn/miniprogram/avatars/${id}.${digest}.jpg`));
      assert.ok(file.startsWith(wx.env.USER_DATA_PATH + "/"));
      assert.ok(files.get(file));
      assert.equal(page.data.avatarUrl, file);
      assert.equal(getStoredUser().avatarUrl, responseUser.avatarUrl);
      clearSession();
      saveSession({ accessToken: "returning", user: responseUser });
      const mine = createPage(profile);
      await mine.loadProfile();
      assert.equal(mine.data.avatarUrl, file);
    }
  }
  assert.equal(uploads.length, 45);
});

test("unavailable presets never upload a placeholder", async t => {
  wx.downloadFile = ({ fail }) => fail();
  t.after(() => { delete wx.downloadFile; });
  const page = createPage();
  page.toggleAvatarPicker();
  page.selectAvatar({ currentTarget: { dataset: { id: "panda" } } });
  await page.confirmAvatar();
  assert.equal(uploads.length, 0);
  assert.match(page.data.errorMessage, /默认头像下载失败/);
  assert.equal(page.data.selectedAvatar, "panda");
});

test("presets reuse the verified file on upload retry and preserve the nickname draft", async (t) => {
  const copies = [];
  const downloads = [];
  const digest = require("../config/asset-seed")["avatars/cat.jpg"];
  wx.env = { USER_DATA_PATH: "wxfile://usr" };
  wx.downloadFile = ({ url, success }) => {
    downloads.push(url);
    success({ statusCode: 200, tempFilePath: "tmp/cat.jpg" });
  };
  wx.getFileSystemManager = () => ({
    getFileInfo: ({ success }) => success({ digest }),
    copyFileSync: (source, dest) => copies.push({ source, dest }),
    accessSync: file => assert.equal(file, copies[0].dest),
  });
  t.after(() => { delete wx.env; delete wx.getFileSystemManager; delete wx.downloadFile; });
  t.mock.method(wx, "chooseMedia");
  const page = createPage();
  await page.loadProfile();
  page.handleNameInput({ detail: { value: "昵称草稿" } });
  page.toggleAvatarPicker();
  page.selectAvatar({ currentTarget: { dataset: { id: "../invalid" } } });
  await page.confirmAvatar();
  assert.equal(downloads.length, 0);
  page.selectAvatar({ currentTarget: { dataset: { id: "cat" } } });
  uploadError = { statusCode: 500, data: { error: "server_error" } };
  await page.confirmAvatar();
  assert.equal(page.data.pickerOpen, true);
  assert.equal(page.data.selectedAvatar, "cat");
  assert.ok(page.data.errorMessage);
  assert.equal(getStoredUser().avatarUrl, "/avatars/old.png");
  uploadError = null;
  responseUser = { ...responseUser, avatarUrl: "/avatars/new.jpg" };
  await Promise.all([page.confirmAvatar(), page.confirmAvatar()]);
  assert.equal(wx.chooseMedia.mock.callCount(), 0);
  assert.equal(uploads.length, 2);
  assert.deepEqual(downloads, [`https://xwhub.cn/miniprogram/avatars/cat.${digest}.jpg`]);
  assert.equal(copies.length, 1);
  assert.equal(copies[0].source, "tmp/cat.jpg");
  assert.deepEqual(uploads.map(upload => upload.filePath), [copies[0].dest, copies[0].dest]);
  assert.equal(page.data.pickerOpen, false);
  assert.equal(page.data.selectedAvatar, "");
  assert.equal(page.data.displayName, "昵称草稿");
  assert.equal(getStoredUser().avatarUrl, "/avatars/new.jpg");
  assert.equal(syncedAuth, 1);
});

test("a saved preset stays visible in settings and My Profile without downloading the uploaded image", async t => {
  const digest = require("../config/asset-seed")["avatars/bunny.jpg"];
  let local;
  wx.env = { USER_DATA_PATH: "wxfile://usr" };
  wx.downloadFile = ({ success }) => success({ statusCode: 200, tempFilePath: "tmp/bunny.jpg" });
  wx.getFileSystemManager = () => ({
    getFileInfo: ({ success }) => success({ digest }),
    copyFileSync: (_, path) => { local = path; },
    accessSync: path => assert.equal(path, local),
  });
  t.after(() => { delete wx.env; delete wx.downloadFile; delete wx.getFileSystemManager; });
  const mine = createPage(profile);
  await mine.loadProfile();
  const settings = createPage();
  await settings.loadProfile();
  const old = settings.data.avatarUrl;
  settings.toggleAvatarPicker();
  settings.selectAvatar({ currentTarget: { dataset: { id: "bunny" } } });
  responseUser = { ...responseUser, avatarUrl: "/avatars/bunny-upload.jpg" };
  await settings.confirmAvatar();
  assert.ok(local);
  assert.equal(getStoredUser().avatarUrl, responseUser.avatarUrl);
  assert.equal(settings.data.selectedAvatar, "");
  assert.equal(settings.data.avatarUrl, local);
  settings.handleAvatarError({ currentTarget: { dataset: { src: old } } });
  assert.equal(settings.data.avatarUrl, local);
  await mine.loadProfile();
  assert.equal(mine.data.avatarUrl, local);
  const reopened = createPage();
  await reopened.loadProfile();
  assert.equal(reopened.data.avatarUrl, local);

  mine.handleAvatarError({ currentTarget: { dataset: { src: local } } });
  assert.equal(mine.data.avatarUrl, "https://www.xwhub.cn/avatars/bunny-upload.jpg");
  mine.handleAvatarError({ currentTarget: { dataset: { src: mine.data.avatarUrl } } });
  assert.equal(mine.data.avatarUrl, "");
  responseUser = { ...responseUser, avatarUrl: "/avatars/changed-elsewhere.jpg" };
  await mine.loadProfile();
  assert.equal(mine.data.avatarUrl, "https://www.xwhub.cn/avatars/changed-elsewhere.jpg");
});

test("a profile read started before an avatar change cannot restore the previous avatar", async t => {
  let finish;
  const previous = responseUser;
  t.mock.method(wx, "request", ({ success }) => { finish = success; });
  const pending = getCurrentUser();
  responseUser = { ...responseUser, avatarUrl: "/avatars/after-upload.jpg" };
  await createPage().chooseAvatar();
  finish({ statusCode: 200, data: { user: previous } });
  assert.equal((await pending).avatarUrl, responseUser.avatarUrl);
  assert.equal(getStoredUser().avatarUrl, responseUser.avatarUrl);
});

test("an upload response without a new avatar URL cannot replace the saved avatar or report success", async () => {
  const page = createPage();
  await page.loadProfile();
  const old = page.data.avatarUrl;
  page.toggleAvatarPicker();
  for (const avatarUrl of ["/avatars/old.png", ""]) {
    responseUser = { ...responseUser, avatarUrl };
    await page.chooseAvatar();
    assert.ok(page.data.errorMessage);
    assert.equal(page.data.pickerOpen, true);
    assert.equal(page.data.avatarUrl, old);
    assert.equal(getStoredUser().avatarUrl, "/avatars/old.png");
    assert.equal(toasts.length, 0);
  }
});

test("expired sessions clear credentials and route back through login", async () => {
  const page = createPage();
  requestError = { statusCode: 401, data: { error: "unauthorized" } };
  await page.loadProfile();
  assert.equal(storage.accessToken, undefined);
  assert.equal(storage.funboxUser, undefined);
  assert.equal(navigations[0].url, "/pages/auth/index?mode=login&returnTo=%2Fpages%2Fprofile-settings%2Findex");
});

test("logout cancellation preserves the account; confirmation clears and returns to mine", () => {
  const page = createPage();
  confirmLogout = false;
  page.logout();
  assert.equal(storage.accessToken, "account-token");
  assert.equal(navigations.length, 0);
  confirmLogout = true;
  page.logout();
  assert.equal(storage.accessToken, undefined);
  assert.equal(storage.funboxUser, undefined);
  assert.equal(navigations[0].url, "/pages/profile/index");
  assert.ok(syncedAuth > 0);
});

test("late profile writes cannot restore a logged-out account", async () => {
  let finish;
  const originalRequest = wx.request;
  wx.request = (options) => { finish = options.success; };
  try {
    const pending = updateDisplayName("晚到的昵称");
    createPage().logout();
    finish({ statusCode: 200, data: { user: { ...responseUser, displayName: "晚到的昵称" } } });
    await pending;
    assert.equal(storage.funboxUser, undefined);
    assert.equal(storage.accessToken, undefined);
  } finally {
    wx.request = originalRequest;
  }
});

test("an expired response from an old session cannot log out a newer account", async () => {
  const originalRequest = wx.request;
  let finish;
  wx.request = (options) => { finish = options.success; };
  try {
    const page = createPage();
    const loading = page.loadProfile();
    saveSession({ accessToken: "new-account-token", user: { id: "u2", displayName: "新账号" } });
    finish({ statusCode: 401, data: { error: "unauthorized" } });
    await loading;
    assert.equal(storage.accessToken, "new-account-token");
    assert.equal(getStoredUser().id, "u2");
    assert.equal(navigations.length, 0);
  } finally {
    wx.request = originalRequest;
  }
});

test("leaving settings ignores late authentication errors and navigation", async () => {
  const originalRequest = wx.request;
  let finish;
  wx.request = (options) => { finish = options.success; };
  try {
    const page = createPage();
    const loading = page.loadProfile();
    page.onUnload();
    finish({ statusCode: 401, data: { error: "unauthorized" } });
    await loading;
    assert.equal(navigations.length, 0);
    assert.equal(storage.accessToken, "account-token");
  } finally {
    wx.request = originalRequest;
  }
});

test("settings binds WeChat only after an explicit tap and retains the legacy account", async () => {
  let loginCalls = 0;
  global.wx.login = options => { loginCalls += 1; options.success({ code: "bind-code" }); };
  const page = createPage();
  await page.loadProfile();
  assert.equal(loginCalls, 0);
  responseUser = { ...responseUser, wechatBound: true };
  await page.bindWeChatAccount();
  assert.equal(loginCalls, 1);
  assert.equal(page.data.wechatBound, true);
  assert.equal(getStoredUser().id, "u1");
  assert.equal(requests.at(-1).url, API_BASE_URL + "/users/me/wechat");
  assert.equal(requests.at(-1).header.Authorization, "Bearer account-token");
  await page.bindWeChatAccount();
  assert.equal(loginCalls, 1);
});

test("an invalid WeChat binding code keeps the authenticated legacy session for retry", async () => {
  global.wx.login = options => options.success({ code: "expired-code" });
  const page = createPage();
  await page.loadProfile();
  requestError = { statusCode: 401, data: { error: "wechat_code_invalid" } };
  await page.bindWeChatAccount();
  assert.equal(storage.accessToken, "account-token");
  assert.equal(getStoredUser().id, "u1");
  assert.equal(navigations.length, 0);
  assert.match(page.data.errorMessage, /重试/);
  assert.equal(page.data.bindingWeChat, false);
  requestError = null;
  responseUser = { ...responseUser, wechatBound: true };
  await page.bindWeChatAccount();
  assert.equal(page.data.wechatBound, true);
});

test("老用户的 HTTP 头像和相对路径都走 HTTPS，地址升级不丢本地副本", async t => {
  const { resolveAvatarUrl } = require("../utils/profile-avatar");
  const old = "http://39.107.136.182/avatars/u1-original.jpg";
  const canonical = "https://www.xwhub.cn/avatars/u1-original.jpg";
  for (const input of [old, "/avatars/u1-original.jpg", "avatars/u1-original.jpg", canonical]) {
    assert.equal(resolveAvatarUrl(input), canonical);
  }
  assert.equal(resolveAvatarUrl(old + "?v=2"), canonical + "?v=2");
  assert.equal(resolveAvatarUrl("http://unrelated.invalid/image.jpg"), "");
  assert.equal(resolveAvatarUrl("http://39.107.136.182/avatars/../bad"), "");
  const local = "wxfile://usr/fb-preset-bunny.jpg";
  storage.funboxUser = { ...responseUser, avatarUrl: old, localAvatarPath: local };
  responseUser = { ...responseUser, avatarUrl: canonical };
  const mine = createPage(profile);
  await mine.loadProfile();
  assert.equal(mine.data.avatarUrl, local);
  assert.equal(mine.data.avatarFallbackUrl, canonical);
  assert.equal(getStoredUser().avatarPreset, "bunny");
  wx.getFileSystemManager = () => ({ accessSync() { throw new Error("cache missing"); } });
  t.after(() => { delete wx.getFileSystemManager; });
  await mine.loadProfile();
  assert.equal(mine.data.avatarUrl, canonical);
  assert.equal(mine.data.avatarPresetKey, "avatars/bunny.jpg");
  assert.equal(uploads.length, 0);
});

test("同一账号重新登录时，已上传的预设头像可回退到对应的在线资源，不再上传", async () => {
  clearSession();
  responseUser = { ...responseUser, avatarUrl: "http://39.107.136.182/avatars/old-id.jpg", avatarPreset: "girl-beret" };
  saveSession({ accessToken: "returning", user: responseUser });
  for (const page of [createPage(profile), createPage()]) {
    await page.loadProfile();
    assert.equal(page.data.avatarUrl, "https://www.xwhub.cn/avatars/old-id.jpg");
    page.handleAvatarError({ currentTarget: { dataset: { src: page.data.avatarUrl } } });
    assert.equal(page.data.avatarUrl, "");
    assert.equal(page.data.avatarPresetKey, "avatars/girl-beret.jpg");
    assert.equal(getStoredUser().avatarPreset, "girl-beret");
  }
  assert.equal(uploads.length, 0);
  responseUser = { ...responseUser, avatarUrl: "/avatars/new-photo.png", avatarPreset: "" };
  const page = createPage(profile);
  await page.loadProfile();
  assert.equal(page.data.avatarPresetKey, "");
  assert.equal(page.data.avatarUrl, "https://www.xwhub.cn/avatars/new-photo.png");
  page.applyUser({ ...responseUser, avatarPreset: "../cat" });
  assert.equal(page.data.avatarPresetKey, "");
});

test("旧接口没有预设 ID 时保留本机已选头像，切换账号和更换照片时清除关联", async () => {
  const { uploadAvatar } = require("../pages/profile-settings/upload");
  responseUser = { ...responseUser, avatarUrl: "/avatars/preset.jpg" };
  await uploadAvatar("wxfile://tmp/bunny.jpg", { presetId: "bunny" });
  assert.equal((await getCurrentUser()).avatarPreset, "bunny");
  responseUser = { ...responseUser, id: "u2" };
  saveSession({ accessToken: "other", user: responseUser });
  assert.ok(!getStoredUser().avatarPreset);
  assert.ok(!getStoredUser().localAvatarPath);
});

test("历史 HTTP 地址改成相对路径不能冒充新的上传结果", async () => {
  storage.funboxUser = { ...responseUser, avatarUrl: "http://39.107.136.182/avatars/old.png" };
  const page = createPage();
  await page.chooseAvatar();
  assert.match(page.data.errorMessage, /未获取到新头像/);
  assert.equal(toasts.length, 0);
});
