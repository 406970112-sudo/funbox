const test = require("node:test");
const assert = require("node:assert/strict");
const { defaults, validate } = require("../utils/template-contract");
const M = require("../packages/days-left/model");
const D = require("../packages/days-left/dates");

const lunarYears = [
  "1970-02-06|0|100101101101", "2024-02-10|0|010010110110",
  "2025-01-29|6|1010010101110", "2026-02-17|0|101001001110",
  "2027-02-06|0|110100100110", "2028-01-26|5|1110100100110",
  "2029-02-13|0|110101010011", "2030-02-03|0|010110101010",
  "2031-01-23|3|0110101101010", "2032-02-11|0|100101101101",
];
const tap = (dataset = {}) => ({ currentTarget: { dataset } });
const change = value => ({ detail: { value } });
const type = (field, value) => ({ ...tap({ field }), ...change(value) });
const flush = () => new Promise(resolve => setImmediate(resolve));

async function setup(t, name, options = {}, config = {}) {
  t.mock.method(Date, "now", () => Date.parse("2026-12-27T08:00:00+08:00"));
  const key = "days." + name;
  const calls = [], navigation = [], toasts = [];
  const server = { revision: 1, records: [], notices: [], lunarYears, subscription: {}, ...config };
  let page;
  global.Page = spec => {
    page = { ...spec, data: structuredClone(spec.data), setData(patch) {
      for (const [path,value] of Object.entries(patch)) {
        const keys = path.split("."), last = keys.pop();
        const target = keys.reduce((node,k) => node[k], this.data);
        target[last] = structuredClone(value);
      }
    } };
  };
  global.getCurrentPages = () => [page];
  global.wx = {
    getStorageSync: key => key === "accessToken" ? "member" : null,
    setStorageSync() {}, setNavigationBarTitle() {}, stopPullDownRefresh() {},
    redirectTo: ({ url }) => navigation.push(url), navigateBack: () => navigation.push("back"),
    showToast: ({ title }) => toasts.push(title), showModal: ({ success }) => success({confirm:true}),
    requestSubscribeMessage: ({ tmplIds, success }) => success({ [tmplIds[0]]: "accept" }),
    request({ url, data, method, success, header }) {
      assert.equal(header.Authorization,"Bearer member");
      let result;
      if (url.includes("/page-entry/")) {
        result = { pageKey: key, access:"visible", viewerRole:"normal", revision: 1, ...validate(key, defaults[key]),
          features:[{ id:"days-left", enabled:true, audience:"all", maintenance:false, visiblePlacements:["discover","recent"] }] };
      } else {
        assert.ok(url.endsWith("?placement=" + (options.from || "discover")),url);
        calls.push({ url, method, data:structuredClone(data) });
        result = server;
        if (method === "PUT") {
          assert.equal(data.revision,server.revision);
          server.revision++;
          const id = data.deleteId || data.record.id;
          server.records = server.records.filter(r => r.id !== id);
          if (data.record) server.records.push(data.record);
        } else if (url.includes("/subscription?")) {
          server.subscription.remaining = data.accepted ? 1 : 0;
          result = server.subscription;
        } else if (url.includes("/read?")) result = { ok:true };
      }
      queueMicrotask(() => success({ statusCode:200, data:structuredClone(result) }));
      return { abort() {} };
    },
  };
  t.after(() => {
    page.onUnload();
    delete global.Page;
    delete global.getCurrentPages;
    delete global.wx;
  });
  const file = require.resolve("../packages/days-left/" + name);
  delete require.cache[file];
  require(file);
  page.onLoad(options);
  await page.onShow();
  await flush();
  assert.equal(page.data.ready,true,page.data.error);
  return { page, server, calls, navigation, toasts };
}

test("从最近使用添加生日，公农历分别填写、多次提醒和三年预览与提交一致", async t => {
  const { page:p, server, calls, navigation } = await setup(t,"editor",{from:"recent"});
  assert.equal(p.data.f.lunar,true);
  p.input(type("title","妈妈"));
  p.dateSheet(tap());
  p.scrollDate(change([2,5]));
  p.applyDate();
  assert.equal(p.data.baseText,"三月初六");
  assert.equal(p.data.f.known,false);
  p.basis(tap({ lunar:false }));
  p.dateSheet(tap());
  p.scrollDate(change([1,28]));
  p.applyDate();
  assert.equal(p.data.baseText,"2月29日");
  assert.equal(p.data.f.date,"2027-02-28");
  p.basis(tap({ lunar:true }));
  assert.equal(p.data.baseText,"三月初六");
  p.dateSheet(tap({year:true}));
  p.scrollDate(change([1970-1901,2,5]));
  p.applyDate();
  p.dates();
  assert.deepEqual(p.data.yearsPreview.map(r=>r.date.split(" ")[0]),["2027年4月12日","2028年3月31日","2029年4月19日"]);
  assert.equal(p.data.yearsPreview[0].age,"满 57 岁");
  p.openReminder(tap());
  p.selectOffset(tap({ value:1 }));
  p.selectOffset(tap({ value:7 }));
  p.chooseTime(change("08:15"));
  assert.deepEqual(p.data.plans[0].times,["2027-04-05","2027-04-11","2027-04-12"]);
  p.applyReminder();
  p.pin(change(true));
  await p.save();
  assert.equal(calls.length,2);
  const record = server.records[0];
  assert.deepEqual(Object.keys(record).sort(),Object.keys(M.create()).sort());
  assert.equal(record.title,"妈妈生日");
  assert.equal(record.base,"1970-04-11");
  assert.equal(record.lunarBase,record.base);
  assert.equal(record.solarBase,"2024-02-29");
  assert.equal(record.lunarKnown,true);
  assert.equal(record.solarKnown,false);
  assert.equal(record.time,"08:15");
  assert.equal(record.repeat,"year");
  assert.deepEqual(record.offsets,[7,1,0]);
  assert.equal(record.date,"2027-04-12");
  assert.equal(record.pinned,true);
  assert.deepEqual(navigation,["/packages/days-left/detail?id=" + record.id + "&from=recent"]);
});

function birthday() {
  return { ...M.create("birthday","1970-04-11"), id:"birthday", date:"2027-04-12", title:"妈妈生日", known:true };
}

test("未来年份的日历提醒修改不改变最早一次待过生日",async t => {
  const { page:p, server } = await setup(t,"calendar",{}, { records:[birthday()] });
  p.month(change("2028-03"));
  assert.ok(p.data.grid.find(d=>d.date==="2028-03-31").marked);
  p.pick(tap({date:"2028-03-31"}));
  assert.equal(p.data.rows.length,1);
  p.showRecord(tap(p.data.rows[0]));
  assert.equal(p.data.plans[0].date,"2028-03-31");
  p.selectOffset(tap({value:1}));
  p.applyReminder();
  await flush();
  assert.deepEqual(server.records[0].offsets,[1,0]);
  assert.equal(server.records[0].date,"2027-04-12");
  assert.equal(server.records[0].base,"1970-04-11");
});

test("详情自动更新年度、撤销、微信订阅与删除",async t => {
  const { page:p, server, calls, navigation } = await setup(t,"detail",{id:"birthday"}, {
    records:[birthday()], subscription:{available:true, mode:"longterm", remaining:0, templateId:"test-only"},
  });
  assert.equal(p.data.card.number,106);
  p.action(tap());
  assert.equal(p.data.sheet,"wish");
  assert.equal(p.data.showAge,false);
  p.closeSheet();
  p.subscribe(tap());
  await flush();
  assert.equal(p.data.channel.enabled,true);
  assert.ok(calls.at(-1).url.includes("/subscription?"));
  assert.equal(calls.at(-1).data.accepted,true);
  await p.subscribe(tap({cancel:true}));
  assert.equal(p.data.channel.enabled,false);
  await p.finish();
  assert.equal(server.records[0].date,"2028-03-31");
  assert.equal(p.data.canUndo,true);
  await p.undo();
  assert.equal(p.data.e.date,"2027-04-12");
  await p.remove();
  assert.equal(server.records.length,0);
  assert.deepEqual(navigation,["back"]);
});

test("站内提醒未读状态、筛选和权限收回",async t => {
  const notices = [{ id:"notice",recordId:"birthday",title:"妈妈生日",read:false,at:"2026-12-27 08:00",date:"2027-04-12" }];
  const { page:p, calls } = await setup(t,"index",{}, { records:[birthday()], notices });
  assert.equal(p.data.unread,1);
  assert.equal(p.data.channel.available,false);
  await p.inbox();
  assert.equal(p.data.unread,0);
  assert.deepEqual(calls.at(-1).data,{ids:["notice"]});
  p.filter();
  p.search(change("妈妈"));
  p.apply();
  assert.equal(p.data.groups[0].rows[0].id,"birthday");
  p.onAccessRevoked("hidden");
  assert.equal(p.days.state,null);
  assert.equal(p.data.ready,false);
  assert.equal(p.data.cards,null);
  assert.equal(p.data.groups,null);
  assert.equal(p.data.notices,null);
  assert.equal(D.today(),"2026-12-27");
});

// The DevTools dependency analyzer classifies require() inside object
// spreads as unused. A release that skips unused files would lose both sheets.
test("微信开发者工具可从顶层静态依赖追踪日期与提醒面板", () => {
  const fs = require("node:fs");
  for (const page of ["index", "editor", "calendar", "detail"]) {
    const source = fs.readFileSync(require.resolve("../packages/days-left/" + page), "utf8");
    assert.match(source, /^const \w+ = require\("\.\/reminders"\);/m);
    if (page === "editor") assert.match(source, /^const \w+ = require\("\.\/date-picker"\);/m);
  }
});
