const test = require("node:test");
const assert = require("node:assert/strict");

function mountWallet(t) {
  const wallet = {
    balance:3, signed:true, reward:20,
    rewardedAd:{adUnitId:"configured", revision:12, reward:7, watched:0, dailyLimit:2, waitSeconds:0},
    tasks:{day:"2026-01-06", pending:20, dailyLimit:40, weekLimit:360, dailyClaimed:0, weekClaimed:0,
      items:[{id:"first",title:"首局热身",claimable:true,current:1,target:1,reward:20}]},
  };
  let component, close;
  const file = require.resolve("../packages/points/match-wallet/index");
  const events = [], calls = [];
  global.Component = definition => { component = definition; };
  global.wx = {
    getStorageSync:key => key === "accessToken" ? "player" : "",
    showToast() {},
    createRewardedVideoAd({adUnitId}) {
      assert.equal(adUnitId,"configured");
      return {onError(){}, onClose(fn){close=fn;}, show(){close({isEnded:true});}};
    },
    request(req) {
      const route = req.url.split("/miniprogram/points")[1];
      calls.push([route,req.data]);
      let data = {wallet};
      if (route === "/ad/start") data = {ticket:"server-ticket"};
      if (route === "/ad/claim") data = {adReward:7, wallet:{...wallet,balance:10}};
      if (route === "/sign") data = {signReward:20,wallet:{...wallet,signed:true,balance:23}};
      if (route === "/tasks/claim") data = {taskReward:20,wallet:{...wallet,balance:23}};
      req.success({statusCode:200,data});
    },
  };
  delete require.cache[file];
  require(file);
  const panel = {
    ...component.methods, attachedPage:true,
    data:{...component.data, intent:{title:"原邀请",create:false}},
    triggerEvent(name,data){events.push([name,data]);},
    setData(update){Object.assign(this.data,update);},
  };
  t.after(()=>{
    component.lifetimes.detached.call(panel);
    delete global.Component;
    delete global.wx;
    delete require.cache[file];
  });
  return {panel,events,calls,wallet};
}

test("已签到且积分不足时通过配置广告达到 10 分，用户确认后才入座",async t=>{
  const {panel,events,calls}=mountWallet(t);
  await panel.refresh();
  assert.equal(panel.data.panel,"low");
  panel.earn();
  assert.equal(panel.data.ad.reward,7);
  await panel.sign();
  await panel.watchRewardedAd();
  assert.deepEqual(calls.slice(1),[["/ad/start",{revision:12}],["/ad/claim",{ticket:"server-ticket"}]]);
  assert.equal(panel.data.wallet.balance,10);
  assert.equal(panel.data.panel,"credited");
  assert.equal(panel.data.credit,7);
  assert.equal(events.some(e=>e[0]==="enter"),false);
  panel.enter();
  assert.equal(events.at(-1)[0],"enter");
});

test("比赛弹窗按服务器奖励领取签到和每日任务，不提交本地计算的分值",async t=>{
  const {panel,calls,wallet}=mountWallet(t);
  wallet.signed=false;
  delete wallet.rewardedAd;
  await panel.refresh();
  panel.earn();
  assert.equal(panel.data.ad,null);
  await Promise.all([panel.sign(),panel.sign()]);
  assert.equal(panel.data.credit,20);
  assert.equal(calls.length,2);
  panel.earn();
  await panel.taskTap({currentTarget:{dataset:{id:"first"}}});
  assert.deepEqual(calls.at(-1),["/tasks/claim",{day:wallet.tasks.day,ids:["first"]}]);
  assert.equal(panel.data.credit,20);
  assert.equal(panel.data.intent.title,"原邀请");
});
