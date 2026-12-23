const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { PNG } = require("pngjs");
const { defaults, validate } = require("../utils/template-contract");

test("the payment icon remains visible on a white workbench card", () => {
  const base = path.join(__dirname, "../packages/admin/workbench/index");
  const markup = fs.readFileSync(base + ".wxml", "utf8");
  const styles = fs.readFileSync(base + ".wxss", "utf8");
  const image = markup.match(/<image\b[^>]*item\.id === 'xpay'[^>]*>/)?.[0];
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
  const { data, width, height } = PNG.sync.read(fs.readFileSync(path.join(__dirname, "..", src)));
  const rgb = Buffer.from(background, "hex");
  let visible = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] >= 128 && rgb.some((channel, j) => Math.abs(channel - data[i + j]) > 64)) visible++;
  }
  assert.ok(visible > width * height * 0.1, `${src} blends into #${background} (${visible} visible pixels)`);
  return data;
}

test("theme, templates and grants use distinct local icons available with the admin package", () => {
  const folder = "packages/admin/workbench/icons";
  const { include, ignore } = require("../project.config.json").packOptions;
  assert.ok(include.some(entry => entry.type === "folder" && entry.value === folder));
  const markup = page => fs.readFileSync(path.join(__dirname, "../packages/admin", page, "index.wxml"), "utf8");
  assert.ok(markup("workbench").includes('src="./icons/{{item.id}}.png"'));
  assert.ok(markup("users").includes('src="../workbench/icons/grants.png"'));
  assert.ok(markup("templates").includes('src="../workbench/icons/templates.png"'));
  const pixels = ["theme", "templates", "grants"].map(id => {
    const src = folder + "/" + id + ".png";
    assert.ok(!ignore.some(entry => src === entry.value || src.startsWith(entry.value + "/")));
    return assertVisible(src, "ffffff");
  });
  assert.equal(new Set(pixels.map(data => data.toString("base64"))).size, 3);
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
