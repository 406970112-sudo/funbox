const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const seed = require("../config/asset-seed");
const source = require("../../frontend/scripts/mini-asset-source.cjs");
const { PNG } = require("pngjs");
const { defaults, validate } = require("../utils/template-contract");

test("the payment icon remains visible on a white workbench card", () => {
  const base = path.join(__dirname, "../packages/admin/workbench/index");
  const markup = fs.readFileSync(base + ".wxml", "utf8");
  const styles = fs.readFileSync(base + ".wxss", "utf8");
  const image = markup.match(/<fb-asset\b[^>]*item\.id === 'xpay'[^>]*>/)?.[0];
  assert.ok(image, "missing payment icon");
  const src = image.match(/src="([^"]+)"/)[1];

  // Without a solid icon background the transparent PNG sits on the white card.
  const classes = image.match(/class="([^"]+)"/)[1].split(/\s+/);
  let background = "ffffff";
  for (const [, name, rules] of styles.matchAll(/\.([\w-]+)\s*\{([^}]*)\}/g)) {
    if (classes.includes(name)) background = rules.match(/background(?:-color)?:\s*#([\da-f]{6})\b/i)?.[1] ?? background;
  }
  assertVisible(src, background);
});

function assertVisible(src, background) {
  assert.ok(seed[src], src);
  const { data, width, height } = PNG.sync.read(fs.readFileSync(source(src)));
  const rgb = Buffer.from(background, "hex");
  let visible = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] >= 128 && rgb.some((channel, j) => Math.abs(channel - data[i + j]) > 64)) visible++;
  }
  assert.ok(visible > width * height * 0.1, `${src} blends into #${background} (${visible} visible pixels)`);
  return data;
}

test("workbench modules use distinct seeded artwork on white cards", () => {
  const markup = page => fs.readFileSync(path.join(__dirname, "../packages/admin", page, "index.wxml"), "utf8");
  assert.ok(markup("workbench").includes('src="workbench/{{item.id}}.png"'));
  assert.ok(markup("users").includes('src="workbench/grants.png"'));
  assert.ok(markup("templates").includes('src="workbench/templates.png"'));
  const ids = ["theme", "templates", "grants", "features", "feedback", "users"];
  const pixels = ids.map(id => assertVisible("workbench/" + id + ".png", "ffffff"));
  assert.equal(new Set(pixels.map(data => data.toString("base64"))).size, ids.length);
});

test("real workbench template routes to payment settings, checks current permission and clears drafts", async t => {
  let token = "admin-a", owner = true, permissions = [], route = "";
  let paymentRequests = 0;
  const pages = [];
  global.getCurrentPages = () => pages;
  global.wx = {
    getStorageSync: key => key === "accessToken" ? token : null,
    navigateTo: ({url}) => { route = url; },
    request(o) {
      const url = new URL(o.url);
      const path = url.pathname.split("/api/v1")[1];
      let data;
      if (path.endsWith("/session")) data = { permissions, owner, userId: token };
      else if (path.endsWith("/summary")) data = { summary: {paymentState:"verify",activeProducts:0} };
      else if (path.startsWith("/miniprogram/page-entry/")) {
        const key = path.split("/").pop();
        if (!owner && key === "admin.xpay" && !permissions.includes("payments.manage")) {
          return o.success({statusCode:403,data:{error:"mini_admin_forbidden"}});
        }
        data = {access:"visible",session:{permissions,owner,userId:token},pageKey:key,revision:1,...validate(key,defaults[key])};
      } else if (path === "/mini-admin/xpay") {
        paymentRequests++;
        data = { configured:true,offerId:"1450774799",verifiedAt:0,products:[],revision:1 };
      } else throw Error(path);
      o.success({statusCode:200,data});
    },
  };
  const mount = async name => {
    let definition;
    global.Page = instance => { definition = instance; };
    require("../packages/admin/"+name+"/index");
    const page = {...definition, data: {...definition.data}, setData(d){Object.assign(this.data,d)}};
    pages.push(page);
    page.onLoad({});
    await page.onShow();
    await new Promise(resolve=>setImmediate(resolve));
    return page;
  };
  t.after(()=>{
    for(const p of pages) p.onUnload();
    delete global.Page; delete global.wx; delete global.getCurrentPages;
  });
  const work = await mount("workbench");
  const module = work.data.modules.find(m=>m.id==="xpay");
  assert.equal(module.badge,"待验证");
  work.handleTemplateTap({currentTarget:{dataset:{ftType:"modules",ftAction:"openModule",id:"xpay"}}});
  assert.equal(route,"/packages/admin/xpay/index");
  work.onHide();
  const pay = await mount("xpay");
  assert.equal(pay.data.ready,true);
  assert.equal(paymentRequests,1);
  pay.applyStatus({ configured:true, products:[
    { theme:"qixi", active:true, listed:true, price:22 },
    { theme:"new-year", active:true, listed:true, price:0 },
    { theme:"valentine", active:true, listed:false, price:10 },
    { theme:"lantern", active:false, listed:true, price:10 },
  ] });
  assert.equal(pay.data.activeCount,1);
  assert.equal(pay.data.count,3);
  assert.deepEqual(pay.data.items.filter(row=>row.selected).map(row=>row.theme),["qixi","new-year","valentine"]);
  assert.equal(pay.data.dirty,false);
  pay.edit();
  pay.input({currentTarget:{dataset:{field:"appKey"}},detail:{value:"test-private-value"}});
  assert.equal(pay.draft.appKey,"test-private-value");
  assert.ok(!JSON.stringify(pay.data).includes("test-private-value"));
  token = "user-b";
  owner = false;
  permissions = ["features.manage"];
  await pay._tplRuntime.refresh();
  assert.deepEqual(pay.draft,{});
  assert.equal(pay.data.ready,false);
  await pay.onShow();
  assert.equal(pay.data.tplReady,false);
  assert.equal(paymentRequests,1);
  permissions = ["payments.manage"];
  await pay.retryTemplate();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(pay.data.ready,true);
  assert.equal(paymentRequests,2);
  permissions = [];
  await pay._tplRuntime.refresh();
  assert.equal(pay.data.tplReady,false);
  assert.equal(pay.data.ready,false);
});

test("主题管理入口在所有主题下固定使用白卡、居中的在线购物袋和首次加载占位", () => {
  const base = path.join(__dirname, "../packages/admin/workbench/index");
  const markup = fs.readFileSync(base + ".wxml", "utf8");
  const styles = fs.readFileSync(base + ".wxss", "utf8");
  const tag = markup.match(/<fb-asset\b[^>]*item\.id === 'themes'[^>]*>主<\/fb-asset>/)?.[0];
  assert.match(tag, /class="workbench-icon workbench-bags" src="points\/bags.png" mode="aspectFit"/);
  assert.match(styles, /\.workbench-rows\s*\{[^}]*background:\s*white;/);
  assert.match(styles, /\.workbench-icon\s*\{[^}]*height: 64rpx;[^}]*width: 64rpx;/);
  assert.match(styles, /\.workbench-bags\s*\{\s*transform: none;/);
  assert.doesNotMatch(markup, /themeClass|effectiveTheme|roleStyle/);
  assertVisible("points/bags.png", "ffffff");
});

const wcc = path.join(process.env.WCC_DIR ||
  "/Applications/wechatwebdevtools.app/Contents/Resources/app.asar.unpacked/node_modules/wcc-exec",
  process.platform === "win32" ? "wcc.exe" : "wcc");

test("切换全部主题和跟随系统后，工作台仍挂载同一个可点击的主题管理入口", {
  skip: !fs.existsSync(wcc) && "需要微信开发者工具的 wcc",
}, t => {
  const { execFileSync } = require("node:child_process");
  const vm = require("node:vm");
  const { getThemePreview, FREE_PERSONAL_CHOICES, USER_CHOICES } = require("../utils/theme");
  const { THEME_STORE_IDS } = require("../utils/theme-catalog");
  const files = ["./packages/admin/workbench/index.wxml", "./packages/admin/state.wxml", "./templates/template-state.wxml"];
  const runtime = { window: {}, console };
  vm.runInNewContext(execFileSync(wcc, files, { cwd:path.join(__dirname, ".."), encoding:"utf8" }), runtime);
  const render = runtime.$gwx(files[0]);
  const clone = vm.runInContext("JSON.parse", runtime);
  const layout = defaults["admin.workbench"].blocks;
  const tpl = { layout, sections: Object.fromEntries(layout.map(region => [region.type, region])) };
  const group = "日常运营";
  const modules = [{ id:"themes", title:"主题管理", group, badge:"35/35 已上架" }];
  const ids = [...USER_CHOICES, ...THEME_STORE_IDS, ...FREE_PERSONAL_CHOICES];
  function collect(node) {
    return node?.tag ? [node, ...(node.children || []).flatMap(collect)] : [];
  }
  for (const id of [...ids, "auto"]) {
    const data = { ...getThemePreview(id), ready:true, tplReady:true, tpl, groups:[group], modules };
    const nodes = collect(render(clone(JSON.stringify(data)), {}, {}));
    const row = nodes.find(n => n.attr?.["data-id"] === "themes");
    assert.equal(row?.attr["data-ft-action"], "openModule", id);
    const icon = collect(row).find(n => n.tag === "wx-fb-asset");
    assert.equal(icon.attr.src, "points/bags.png", id);
    assert.equal(icon.attr.mode, "aspectFit", id);
    assert.equal(icon.children.join("").trim(), "主", id);
  }
  t.diagnostic("已覆盖 " + ids.length + " 个主题选项及重新切回跟随系统");
});
