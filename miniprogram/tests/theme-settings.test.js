const test = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { defaults, validate } = require("../utils/template-contract");
const theme = require("../utils/theme");
const { NARUTO_THEMES, SEA_THEMES, ROLE_THEMES, getRoleTheme } = require("../utils/role-themes");
const { themeCard } = require("../utils/theme-card");

const seaIds = ["role-sponge", "role-star", "role-squid", "role-gary", "role-sandy", "role-krabs"];
const narutoIds = ["naruto", "sasuke", "sakura", "kakashi", "itachi", "gaara", "minato", "jiraiya", "madara", "obito", "pain", "hinata"].map(key => "role-" + key);
const jujutsuIds = ["gojo", "yuji", "megumi", "nobara", "yuta", "sukuna"].map(key => "role-" + key);
const luluIds = ["lulu-citrus", "lulu-sakura", "lulu-dream", "lulu-surf", "lulu-sweet"];

let definition;
global.Page = config => { definition = config; };
require("../pages/theme-settings/index");
delete global.Page;

const tap = (id, action) => ({ currentTarget: { dataset: {
  id, action, ftType: "preview", ftAction: "applyTheme",
} } });
const settle = () => new Promise(resolve => setImmediate(resolve));

function setup(t, token = "") {
  const storage = { accessToken: token };
  const urls = [], titles = [], requests = [];
  const payload = { theme: { defaultTheme: "default", revision: 1 } };
  let offline = false;
  global.wx = {
    getStorageSync: key => storage[key],
    setStorageSync: (key, value) => { storage[key] = value; },
    setNavigationBarTitle({ title }) { titles.push(title); },
    navigateTo({ url }) { urls.push(url); },
    switchTab({ url }) { urls.push(url); },
    request(req) {
      requests.push(req.url);
      const key = "account.theme";
      if (req.url.endsWith("/features") && offline) return req.fail({ errMsg: "offline" });
      const data = req.url.includes("/templates/") ? {
        pageKey: key, revision: 1, ...validate(key, defaults[key]),
      } : req.url.endsWith("/features") ? {
        viewerRole: token ? "normal" : "",
        features: [{ id: "mahjong", enabled: true, maintenance: false, audience: "all", visiblePlacements: ["home"] }],
      } : payload;
      req.success({ data, statusCode: 200 });
    },
  };
  const pages = [];
  theme.resetThemeMemoryForTest();
  require("../utils/feature-entries").invalidateFeatureEntries(undefined, false);
  t.after(() => {
    for (const page of pages) page.onUnload();
    theme.resetThemeMemoryForTest();
    delete global.wx;
  });
  async function mount(options = {}) {
    const page = { ...definition, data: structuredClone(definition.data),
      setData(patch) { Object.assign(this.data, patch); } };
    pages.push(page);
    page.onLoad(options);
    await page.onShow();
    await settle();
    assert.equal(page.data.tplReady, true);
    return page;
  }
  return { mount, storage, urls, titles, requests, payload, disconnect(value) { offline = value; } };
}

test("预览与蓄力保留特效避让和各自的触控事件，浅色预览键在深浅主题中都不透底", () => {
  const read = ext => readFileSync(require.resolve("../pages/theme-settings/index." + ext), "utf8");
  const controls = read("wxml");
  assert.match(controls, /class="look"[^>]*data-action="preview"[^>]*bindtap="handleTemplateTap"/);
  assert.match(controls, /class="preview-play" aria-hidden="true"/);
  assert.match(controls, /class="look spell-key [^>]*bindtouchstart="chargeSpell"[^>]*bindtouchend="releaseSpell"[^>]*bindtouchcancel="releaseSpell"/);
  const style = read("wxss");
  const look = style.match(/\.look \{([^}]+)\}/)[1];
  assert.match(look, /white-space: nowrap/);
  assert.match(look, /background: linear-gradient\(#[\da-f]+, #[\da-f]+\)/i);
  assert.doesNotMatch(style, /\.bright \.look|\.eye\b/);
});

test("预览效果沿用主题页入口，切换三个标签和返回均不改变当前主题", async t => {
  const { mount, storage, urls, titles, requests } = setup(t);
  const page = await mount();
  page.selectSeries(tap("traditional"));
  page.previewTheme(tap("mid-autumn"));
  page.handleTemplateTap(tap("mid-autumn", "preview"));
  assert.deepEqual(urls, ["/pages/theme-settings/index?preview=mid-autumn"]);
  page.onHide();
  const before = requests.length;
  const preview = await mount({ preview: "mid-autumn" });
  assert.equal(preview.data.festivalId, "mid-autumn");
  assert.equal(preview.data.summaryLabel, "桂香月满（预览）");
  assert.equal(titles.at(-1), "预览 · 桂香月满");
  assert.equal(requests.length - before, 1);
  for (const index of [1, 2, 0]) {
    preview.switchTab({ currentTarget: { dataset: { index } } });
    assert.equal(preview.data.selected, index);
  }
  assert.equal(urls.length, 1);
  assert.equal(theme.getThemeState().trialId, "");
  assert.equal(storage[theme.USER_THEME_KEY], undefined);
  preview.onHide();
  await page.onShow();
  assert.equal(page.data.preview.id, "mid-autumn");
  page.locateCurrent();
  assert.equal(page.data.activeSeries, "classic");
  assert.equal(page.data.preview.id, "auto");
  page.handleTemplateTap(tap("auto", "home"));
  assert.equal(urls.at(-1), "/pages/index/index");
});

test("已拥有只列出本人已解锁与免费主题，管理员试用权限不冒充购买", async t => {
  const { mount, payload } = setup(t, "A");
  Object.assign(payload, { themeUserId: "member", festivalAdminId: "admin", ownedThemeIds: ["qixi", "role-tanjiro", "qixi", "winter", "role-star", "role-naruto"] });
  const page = await mount();
  page.selectSeries(tap("owned"));
  const ids = page.data.cards.map(c => c.id);
  assert.deepEqual(theme.getOwnedThemeIds(), ["qixi", "role-tanjiro"]);
  assert.deepEqual(ids, ["qixi", "role-tanjiro", ...narutoIds, ...seaIds, ...luluIds, ...jujutsuIds, ...theme.USER_CHOICES]);
  assert.ok(page.data.cards.every(c => !c.heading && !c.locked));
  page.selectSeries(tap("traditional"));
  assert.equal(page.data.cards.find(c => c.id === "qixi").tag, "已拥有");
  assert.equal(page.data.cards.find(c => c.id === "mid-autumn").tag, "");
  page.previewTheme(tap("qixi"));
  page.handleTemplateTap(tap("qixi", "apply"));
  assert.equal(page.data.applied, "qixi");
  page.selectSeries(tap("owned"));
  assert.equal(page.data.preview.id, "qixi");
  payload.ownedThemeIds = [];
  await theme.refreshServerTheme();
  assert.equal(page.data.activeSeries, "traditional");
  assert.equal(page.data.preview.id, "qixi");
  page.selectSeries(tap("owned"));
  assert.deepEqual(page.data.cards.map(c => c.id), [...narutoIds, ...seaIds, ...luluIds, ...jujutsuIds, ...theme.USER_CHOICES]);
});

test("火影忍者为免费个人主题，游客可用，服务端默认主题和权益商城保持独立", t => {
  setup(t);
  assert.deepEqual(theme.NARUTO_CHOICES, narutoIds);
  assert.deepEqual(NARUTO_THEMES.map(item => item.id), narutoIds);
  let nav;
  wx.setNavigationBarColor = data => { nav = data; };
  for (const id of narutoIds) {
    const role = getRoleTheme(id);
    const card = themeCard(id);
    assert.ok(role.naruto && card.naruto && card.isRole);
    assert.equal(card.category, "naruto");
    assert.equal(card.price, 0);
    assert.equal(card.src, "naruto/" + role.key + ".jpg");
    assert.equal(card.icon, "naruto/" + role.key + "-icon.png");
    assert.equal(role.profile, "naruto/" + role.key + "-profile.jpg");
    assert.ok(!ROLE_THEMES.some(item => item.id === id));
    assert.equal(theme.normalizeTheme(id), "default");
    assert.equal(theme.startThemeTrial(id), false);
    assert.equal(theme.setUserThemeChoice(id), id);
    assert.equal(theme.getThemeState().roleTheme, role);
    assert.equal(theme.getThemeState().summaryLabel, card.title + " · " + card.caption);
    theme.applyNavigationBarTheme(id);
    assert.equal(nav.backgroundColor, role.base);
    assert.equal(nav.frontColor, role.light ? "#000000" : "#ffffff");
  }
});

test("管理员将火影忍者设为个人主题时不发布系统默认主题", async t => {
  const { mount, payload, storage } = setup(t, "A");
  Object.assign(payload, { festivalAdminId: "admin", themeUserId: "member" });
  const page = await mount();
  page.selectSeries(tap("naruto"));
  page.previewTheme(tap("role-minato"));
  assert.equal(page.data.preview.caption, "飞雷神");
  page.handleTemplateTap(tap("role-minato", "apply"));
  assert.equal(storage[theme.USER_THEME_KEY + ":admin"], "role-minato");
  assert.equal(theme.getServerTheme().defaultTheme, "default");
  assert.deepEqual(theme.getOwnedThemeIds(), []);
});

test("普通账号可预览、应用和恢复火影忍者主题，试用其他主题不覆盖选择", async t => {
  const { mount, storage, payload, urls } = setup(t, "A");
  payload.themeUserId = "member";
  const page = await mount();
  page.selectSeries(tap("naruto"));
  assert.deepEqual(page.data.cards.map(c => c.id), narutoIds);
  assert.ok(page.data.cards.every(c => !c.locked && !c.heading && c.tag === "已拥有"));
  page.previewTheme(tap("role-hinata"));
  assert.deepEqual(page.data.actions, [{ action: "apply", label: "使用主题" }]);
  page.handleTemplateTap(tap("role-hinata", "preview"));
  assert.equal(urls.at(-1), "/pages/theme-settings/index?preview=role-hinata");
  page.onHide();
  const preview = await mount({ preview: "role-hinata" });
  assert.equal(preview.data.summaryLabel, "日向雏田（预览）");
  assert.equal(preview.data.roleStyle, getRoleTheme("role-hinata").style);
  assert.equal(theme.getThemeState().userChoice, "auto");
  preview.onHide();
  assert.equal(preview.data.motion, "off");
  await page.onShow();
  page.handleTemplateTap(tap("role-hinata", "apply"));
  assert.equal(storage[theme.USER_THEME_KEY + ":member"], "role-hinata");
  assert.equal(storage[theme.USER_THEME_KEY], undefined);
  assert.deepEqual(page.data.actions, [{ action: "home", label: "查看首页" }]);
  page.onHide();
  theme.resetThemeMemoryForTest();
  const restored = await mount();
  assert.equal(restored.data.activeSeries, "naruto");
  assert.equal(restored.data.preview.tag, "使用中");
  assert.equal(theme.startThemeTrial("role-giyu"), true);
  theme.endThemeTrial();
  assert.equal(theme.getThemeState().effectiveTheme, "role-hinata");
  restored.selectSeries(tap("owned"));
  assert.equal(restored.data.preview.id, "role-hinata");
  restored.selectSeries(tap("classic"));
  restored.handleTemplateTap(tap("auto", "apply"));
  assert.equal(theme.getThemeState().roleTheme, null);
});

test("噜噜和噜妹五款仅作个人主题，导航栏、动效与图片按场景切换", t => {
  setup(t);
  let bar;
  wx.setNavigationBarColor = data => { bar = data; };
  const panel = { data: {}, setData(patch) { Object.assign(this.data, patch); } };
  const stop = theme.bindPageTheme(panel, { refresh: false });
  t.after(stop);
  assert.equal(panel.data.luluTheme, null);
  assert.deepEqual(theme.LULU_CHOICES, luluIds);
  const names = ["橘子温泉", "樱花野餐", "星夜好梦", "噜噜冲浪", "噜妹甜铺"];
  for (const [index, id] of luluIds.entries()) {
    const card = themeCard(id);
    const scene = id.slice(5);
    assert.equal(card.price, 0);
    assert.equal(card.title, names[index]);
    assert.equal(card.src, "lulu/cover-" + scene + ".png");
    assert.equal(card.icon, "lulu/icon-" + scene + ".png");
    assert.equal(card.luluTheme.backdrop, "lulu/bg-" + scene + ".jpg");
    assert.equal(card.luluTheme.solo, index >= 3);
    assert.equal(theme.startThemeTrial(id), false);
    assert.equal(theme.normalizeTheme(id), "default");
    assert.equal(theme.setUserThemeChoice(id), id);
    assert.equal(panel.data.luluTheme, card.luluTheme);
    assert.equal(panel.data.roleTheme, null);
    assert.equal(panel.data.festivalId, "");
    assert.equal(panel.data.themeClass, "theme-" + id);
    assert.equal(panel.data.themeLabel, names[index]);
    assert.equal(panel.data.accentColor, card.luluTheme.accent);
    assert.equal(bar.backgroundColor, card.luluTheme.base);
    assert.equal(bar.frontColor, scene === "dream" ? "#ffffff" : "#000000");
    assert.equal(theme.getInitialPageThemeData().luluTheme, card.luluTheme);
  }
  theme.setUserThemeChoice("winter");
  assert.equal(panel.data.luluTheme, null);
});

test("噜噜和噜妹分双人和单人，预览三页不落盘，应用后重启或试用结束均能恢复", async t => {
  const { mount, storage, urls } = setup(t);
  const page = await mount();
  page.selectSeries(tap("lulu"));
  assert.deepEqual(page.data.cards.map(c => c.id), luluIds);
  assert.deepEqual(page.data.cards.map(c => c.heading), ["双人", "", "", "单人", ""]);
  assert.ok(page.data.cards.every(c => !c.locked));
  assert.equal(page.data.sample.luluTheme.scene, "citrus");
  page.previewTheme(tap("lulu-sweet"));
  assert.equal(page.data.sample.luluTheme.scene, "sweet");
  assert.deepEqual(page.data.actions, [{ action: "apply", label: "使用主题" }]);
  page.handleTemplateTap(tap("lulu-sweet", "preview"));
  assert.deepEqual(urls, ["/pages/theme-settings/index?preview=lulu-sweet"]);
  page.onHide();
  assert.equal(page.data.motion, "off");
  const preview = await mount({ preview: "lulu-sweet" });
  assert.equal(preview.data.isLulu, true);
  assert.equal(preview.data.summaryLabel, "噜妹甜铺（预览）");
  for (const index of [1, 2, 0]) {
    preview.switchTab({ currentTarget: { dataset: { index } } });
    assert.equal(preview.data.selected, index);
    assert.equal(preview.data.luluTheme.scene, "sweet");
  }
  preview.onHide();
  await page.onShow();
  assert.equal(page.data.preview.id, "lulu-sweet");
  assert.equal(storage[theme.USER_THEME_KEY], undefined);
  page.handleTemplateTap(tap("lulu-sweet", "apply"));
  assert.equal(storage[theme.USER_THEME_KEY], "lulu-sweet");
  assert.deepEqual(page.data.actions, [{ action: "home", label: "查看首页" }]);
  page.onHide();
  theme.resetThemeMemoryForTest();
  const { createTabPage } = require("../utils/tab-page");
  for (const index of [0, 1, 2]) {
    const initial = createTabPage(index).data;
    assert.equal(initial.luluTheme.scene, "sweet");
    assert.equal(initial.themeClass, "theme-lulu-sweet");
  }
  const restored = await mount();
  assert.equal(restored.data.activeSeries, "lulu");
  assert.equal(restored.data.preview.tag, "使用中");
  assert.equal(theme.startThemeTrial("role-giyu"), true);
  assert.equal(theme.getThemeState().luluTheme, null);
  theme.endThemeTrial();
  assert.equal(theme.getThemeState().luluTheme.scene, "sweet");
  restored.selectSeries(tap("owned"));
  assert.equal(restored.data.preview.id, "lulu-sweet");
});

test("账号确认后恢复个人装扮，退出或换账号不带走该装扮及积分权限", async t => {
  const { payload, storage } = setup(t, "A");
  Object.assign(payload, { themeUserId: "member", ownedThemeIds: ["qixi", "lulu-citrus"] });
  await theme.refreshServerTheme();
  assert.deepEqual(theme.getOwnedThemeIds(), ["qixi"]);
  assert.equal(theme.setUserThemeChoice("lulu-dream"), "lulu-dream");
  assert.equal(storage[theme.USER_THEME_KEY + ":member"], "lulu-dream");
  assert.equal(storage[theme.USER_THEME_KEY], undefined);
  theme.resetThemeMemoryForTest();
  assert.equal(theme.getThemeState().userChoice, "auto");
  await theme.refreshServerTheme();
  assert.equal(theme.getThemeState().luluTheme.scene, "dream");
  storage.accessToken = "B";
  theme.resetThemeAccess();
  assert.equal(theme.getThemeState().luluTheme, null);
  assert.deepEqual(theme.getOwnedThemeIds(), []);
  Object.assign(payload, { themeUserId: "second", ownedThemeIds: ["mid-autumn"] });
  await theme.refreshServerTheme();
  assert.deepEqual(theme.getOwnedThemeIds(), ["mid-autumn"]);
  assert.equal(theme.getThemeState().userChoice, "auto");
});

test("海绵宝宝六款按原稿上色，和积分角色、后台默认及限时试用分开", t => {
  setup(t);
  assert.deepEqual(SEA_THEMES.map(item => item.id), seaIds);
  const bases = ["#E1F7FF", "#FFEDF3", "#0C2938", "#F1ECFF", "#FFF4DF", "#391624"];
  const accents = ["#006CA5", "#AC3D65", "#91EBDF", "#6745A9", "#94530B", "#FFCE77"];
  const names = ["海绵宝宝", "派大星", "章鱼哥", "小蜗", "珊迪", "蟹老板"];
  const subs = ["菠萝屋晴日", "水母花田", "深海夜曲", "贝壳梦境", "树屋探险", "蟹堡秘方"];
  let bar;
  wx.setNavigationBarColor = data => { bar = data; };
  for (const [index, id] of seaIds.entries()) {
    assert.ok(!theme.THEMES.includes(id));
    assert.equal(theme.normalizeTheme(id), "default");
    assert.equal(ROLE_THEMES.some(item => item.id === id), false);
    assert.equal(theme.startThemeTrial(id), false);
    const role = getRoleTheme(id);
    const card = themeCard(id);
    assert.equal(role.sea, true);
    assert.equal(card.sea, true);
    assert.equal(card.price, 0);
    assert.equal(card.title, names[index]);
    assert.equal(card.caption, subs[index]);
    assert.equal(card.src, "sea/" + role.key + "-thumb.jpg");
    assert.equal(card.icon, "sea/" + role.key + "-icon.png");
    assert.equal(role.base, bases[index]);
    assert.equal(role.accent, accents[index]);
    assert.ok(role.style.includes("--role-filter:brightness(0)"));
    theme.applyNavigationBarTheme(id);
    assert.equal(bar.backgroundColor, role.base);
    assert.equal(bar.frontColor, [2, 5].includes(index) ? "#ffffff" : "#000000");
    assert.equal(theme.setUserThemeChoice(id), id);
    const state = theme.getThemeState();
    assert.equal(state.themeClass, "theme-" + id);
    assert.equal(state.roleTheme, role);
    assert.equal(state.summaryLabel, card.title + " · " + card.caption);
    assert.equal(state.trialId, "");
  }
  assert.match(SEA_THEMES[0].style, /--role-top:rgb\(184,234,254\)/);
  assert.match(SEA_THEMES[0].style, /--role-edge:rgb\(200,238,250\)/);
  assert.match(SEA_THEMES[3].style, /--role-muted:rgb\(102,89,133\)/);
});

test("海绵宝宝系列游客可预览、返回、直接应用，重启和试用结束后恢复原选择", async t => {
  const { mount, storage, urls } = setup(t);
  const page = await mount();
  assert.deepEqual(page.data.tabs.map(group => group.name), ["经典", "火影忍者", "噜噜和噜妹", "海绵宝宝", "咒术回战", "鬼灭之刃", "传统节日", "缤纷节日", "已拥有"]);
  page.selectSeries(tap("sea"));
  assert.deepEqual(page.data.cards.map(c => c.id), seaIds);
  assert.ok(page.data.cards.every(c => !c.locked && !c.heading && c.tag === "已拥有"));
  page.previewTheme(tap("role-gary"));
  assert.deepEqual(page.data.actions, [{ action: "apply", label: "使用主题" }]);
  page.handleTemplateTap(tap("role-gary", "preview"));
  assert.deepEqual(urls, ["/pages/theme-settings/index?preview=role-gary"]);
  page.onHide();
  const preview = await mount({ preview: "role-gary" });
  assert.equal(preview.data.summaryLabel, "小蜗（预览）");
  assert.equal(preview.data.roleStyle, getRoleTheme("role-gary").style);
  for (const index of [1, 2, 0]) {
    preview.switchTab({ currentTarget: { dataset: { index } } });
    assert.equal(preview.data.selected, index);
  }
  preview.onHide();
  await page.onShow();
  assert.equal(page.data.preview.id, "role-gary");
  assert.equal(storage[theme.USER_THEME_KEY], undefined);
  page.handleTemplateTap(tap("role-gary", "apply"));
  assert.equal(storage[theme.USER_THEME_KEY], "role-gary");
  assert.deepEqual(page.data.actions, [{ action: "home", label: "查看首页" }]);
  page.onHide();
  theme.resetThemeMemoryForTest();
  const restored = await mount();
  assert.equal(restored.data.activeSeries, "sea");
  assert.equal(restored.data.preview.tag, "使用中");
  restored.selectSeries(tap("owned"));
  assert.equal(restored.data.preview.id, "role-gary");
  assert.equal(theme.startThemeTrial("role-giyu"), true);
  theme.endThemeTrial();
  assert.equal(theme.getThemeState().effectiveTheme, "role-gary");
  restored.selectSeries(tap("classic"));
  restored.handleTemplateTap(tap("auto", "apply"));
  assert.equal(theme.getThemeState().roleTheme, null);
});

test("海绵宝宝署名展开后可分别复制角色来源和许可，切换系列自动收起", async t => {
  const { mount, urls } = setup(t);
  const copied = [];
  wx.setClipboardData = ({ data }) => copied.push(data);
  const page = await mount();
  page.selectSeries(tap("sea"));
  assert.equal(page.data.creditsOpen, false);
  page.toggleSeaCredits();
  assert.equal(page.data.scrollTarget, "sea-credits");
  assert.deepEqual(copied, []);
  for (const index of [0, 1]) page.copySeaLink({ currentTarget: { dataset: { index } } });
  assert.deepEqual(copied, [
    "https://commons.wikimedia.org/wiki/File:SpongeBob_SquarePants_character_montage.png",
    "https://creativecommons.org/licenses/by/3.0/",
  ]);
  page.selectSeries(tap("classic"));
  assert.equal(page.data.creditsOpen, false);
  assert.equal(theme.getThemeState().userChoice, "auto");
  assert.deepEqual(urls, []);
});

test("游客解锁保留主题详情，试用到期不打断浏览其他系列", async t => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 1000 });
  const { mount, urls } = setup(t);
  theme.startThemeTrial("lantern");
  const page = await mount();
  assert.equal(page.data.preview.id, "lantern");
  assert.equal(page.data.trialSeconds, 60);
  page.handleTemplateTap(tap("lantern", "unlock"));
  assert.equal(decodeURIComponent(urls.at(-1)), "/pages/auth/index?returnTo=/packages/points/index?view=detail&id=lantern");
  page.selectSeries(tap("classic"));
  assert.equal(page.data.cards[0].tag, "原主题");
  page.selectSeries(tap("roles"));
  page.previewTheme(tap("role-giyu"));
  t.mock.timers.tick(60000);
  assert.equal(page.data.applied, "auto");
  assert.equal(page.data.preview.id, "role-giyu");
  assert.equal(page.data.scrollTarget, "");
  assert.equal(page.data.trialSeconds, 0);
  page.handleTemplateTap(tap("role-giyu", "apply"));
  assert.equal(theme.getUserThemeChoice(), "auto");
});

test("冷启动预览仅在缺少已确认入口时拉取权限，失败后可重试", async t => {
  const env = setup(t);
  env.disconnect(true);
  const page = await env.mount({ preview: "winter" });
  assert.equal(page.data.previewFailed, true);
  env.disconnect(false);
  page.watchPreviewEntries();
  await settle();
  assert.equal(page.data.previewFailed, false);
  assert.equal(page.data.isWinter, true);
  assert.equal(env.requests.filter(url => url.endsWith("/features")).length, 2);
});

test("咒术回战六款免费个人主题可看三页和蓄力，预览不落盘，应用后能恢复", async t => {
  const { mount, storage, urls } = setup(t);
  const page = await mount();
  page.selectSeries(tap("jujutsu"));
  assert.deepEqual(theme.JUJUTSU_CHOICES, jujutsuIds);
  assert.deepEqual(page.data.cards.map(c => c.id), jujutsuIds);
  assert.ok(page.data.cards.every(c => c.isRole && c.jujutsu && !c.locked && c.price === 0 && c.tag === "已拥有"));
  for (const id of jujutsuIds) {
    assert.equal(theme.startThemeTrial(id), false);
    assert.equal(theme.normalizeTheme(id), "default");
    assert.equal(ROLE_THEMES.some(r => r.id === id), false);
    page.previewTheme(tap(id));
    assert.equal(page.data.charging, false);
    assert.equal(page.data.preview.title, getRoleTheme(id).name);
    assert.deepEqual(page.data.actions, [{ action: "apply", label: "使用主题" }]);
    page.chargeSpell();
    assert.equal(page.data.charging, true);
    page.releaseSpell();
    assert.equal(page.data.charging, false);
    page.handleTemplateTap(tap(id, "preview"));
    assert.equal(urls.at(-1), "/pages/theme-settings/index?preview=" + id);
    page.onHide();
    const preview = await mount({ preview: id });
    for (const index of [0, 1, 2]) {
      preview.switchTab({ currentTarget: { dataset: { index } } });
      assert.equal(preview.data.selected, index);
      assert.equal(preview.data.roleTheme, getRoleTheme(id));
    }
    preview.onHide();
    assert.equal(preview.data.motion, "off");
    assert.equal(storage[theme.USER_THEME_KEY], undefined);
    await page.onShow();
  }
  page.chargeSpell();
  page.previewTheme(tap("role-nobara"));
  assert.equal(page.data.charging, false);
  page.handleTemplateTap(tap("role-nobara", "apply"));
  assert.equal(storage[theme.USER_THEME_KEY], "role-nobara");
  page.onHide();
  theme.resetThemeMemoryForTest();
  const restored = await mount();
  assert.equal(restored.data.activeSeries, "jujutsu");
  assert.equal(restored.data.preview.tag, "使用中");
  assert.equal(theme.getInitialPageThemeData().roleTheme.key, "nobara");
  restored.selectSeries(tap("owned"));
  assert.equal(restored.data.preview.id, "role-nobara");
  assert.equal(theme.startThemeTrial("role-giyu"), true);
  theme.endThemeTrial();
  assert.equal(theme.getThemeState().roleTheme.key, "nobara");
  theme.setUserThemeChoice("auto");
  assert.equal(theme.getThemeState().roleTheme, null);
});

test("外观主题跟随商城价格和下架状态，保留已拥有的主题，目录更新无需切换默认主题", async t => {
  const { mount, payload } = setup(t, "user");
  payload.themeUserId = "member";
  payload.ownedThemeIds = ["qixi"];
  payload.themeCatalog = { revision: 2, items: [
    { id: "qixi", price: 28, enabled: false },
    { id: "new-year", price: 17, enabled: true },
    { id: "role-giyu", price: 0, enabled: true },
  ] };
  const page = await mount();
  assert.equal(page.data.tabs.some(g => g.id === "festive"), false);
  page.selectSeries(tap("traditional"));
  assert.deepEqual(page.data.cards.map(c => c.id), ["qixi", "new-year"]);
  assert.equal(page.data.cards[0].locked, false);
  page.previewTheme(tap("new-year"));
  assert.equal(page.data.actions[0].label, "17 积分解锁");
  page.selectSeries(tap("roles"));
  assert.equal(page.data.actions[0].label, "免费领取");
  assert.equal(theme.startThemeTrial("role-giyu"), true);
  payload.themeCatalog = { revision: 3, items: [] };
  await theme.refreshServerTheme();
  assert.equal(theme.startThemeTrial("role-giyu"), false);
  assert.equal(theme.getThemeState().trialId, "");
  assert.equal(page.data.tabs.some(g => g.id === "roles"), false);
  assert.ok(page.data.preview);
  page.selectSeries(tap("owned"));
  assert.ok(page.data.cards.some(item => item.id === "qixi" && !item.locked));
  payload.themeCatalog = { revision: 2, items: [{ id: "role-giyu", price: 25, enabled: true }] };
  await theme.refreshServerTheme();
  assert.equal(theme.startThemeTrial("role-giyu"), false);
});
