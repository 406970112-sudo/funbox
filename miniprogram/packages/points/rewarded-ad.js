const { getStoredUser } = require("../../utils/auth");

const toast = title => wx.showToast({ title, icon: "none" });

// Save only after a complete close. A lost response can be retried with the
// same one-use ticket. Never persist a login credential or a client balance.
function pendingKey() {
  try {
    const id = getStoredUser()?.id;
    return id ? "funbox.ad.pending." + id : "";
  } catch { return ""; }
}

function pending(page, value) {
  const key = pendingKey();
  if (value !== undefined) {
    page.pendingAd = value;
    try {
      if (key && value) wx.setStorageSync(key, value);
      else if (key) wx.removeStorageSync(key);
    } catch { /* Keep the in-page retry when device storage is unavailable. */ }
  } else if (!page.pendingAd && key) {
    try { page.pendingAd = wx.getStorageSync(key); } catch {}
  }
  const receipt = page.pendingAd;
  if (receipt && (!receipt.ticket || !Number.isFinite(receipt.expires) || Date.now() >= receipt.expires)) return pending(page, null);
  return page.pendingAd;
}

function adView(ad, retry, wait) {
  const full = ad.watched >= ad.dailyLimit;
  const action = retry ? "重新领取" : full ? "已领满" : wait ? wait + " 秒" : ad.watched ? "再看一次" : "去观看";
  const detail = retry ? "已看完，无需重复观看" : full ? "今日已得 " + ad.earned + " 积分，明天再来"
    : wait ? "已得 " + ad.earned + " 积分，稍后可再看" : "完整观看后自动到账";
  return { ...ad, full: full && !retry, action, detail, retry: !!retry, disabled: !retry && (full || wait > 0) };
}

function syncAd(page, wallet, tasks) {
  clearTimeout(page.adTimer);
  const ad = wallet.rewardedAd;
  if (!ad?.adUnitId || !tasks || typeof wx.createRewardedVideoAd !== "function") return null;
  const retry = pending(page);
  if (page.data.view === "center") {
    if (retry) tasks.subtitle = "广告奖励待领取";
    else if (ad.watched < ad.dailyLimit) tasks.subtitle = wallet.tasks.pending || wallet.tasks.dailyClaimed >= wallet.tasks.dailyLimit
      ? "看广告领积分" : "看广告或完成对战领积分";
  } else if (!wallet.tasks.pending && wallet.tasks.dailyClaimed >= wallet.tasks.dailyLimit) {
    tasks.action = wallet.tasks.weekClaimed >= wallet.tasks.weekLimit ? "本周对战奖励已领满" : "今日对战奖励已领满";
  }
  const until = Date.now() + ad.waitSeconds * 1000;
  const tick = () => {
    if (!page.visit || !page.live(page.token) || page.data.ad?.revision !== ad.revision) return;
    const left = Math.max(0, Math.ceil((until - Date.now()) / 1000));
    page.setData({ ad: adView(ad, null, left) });
    if (left) page.adTimer = setTimeout(tick, 1000);
  };
  if (page.visit && page.data.view === "tasks" && ad.waitSeconds && ad.watched < ad.dailyLimit && !retry) {
    page.adTimer = setTimeout(tick, 1000);
  }
  return adView(ad, retry, ad.waitSeconds);
}

function stopAd(page) {
  clearTimeout(page.adTimer);
  page.cancelVideo?.();
  page.pendingAd = null;
}

// A native ad can take the page through onHide/onShow. Only account changes
// and unload cancel the listener. Neither show() nor a timer grants points.
function play(page, adUnitId) {
  return new Promise(resolve => {
    let instance, settled = false;
    const close = res => finish(res?.isEnded === true ? "ended" : "skipped");
    const fail = () => finish("failed");
    const timeout = setTimeout(fail, 4 * 60 * 1000);
    function finish(status) {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      page.cancelVideo = null;
      try {
        instance?.offClose?.(close);
        instance?.offError?.(fail);
        instance?.destroy?.();
      } catch {}
      resolve(status);
    }
    page.cancelVideo = () => finish("cancelled");
    try {
      instance = wx.createRewardedVideoAd({ adUnitId, multiton: true, disableFallbackSharePage: true });
      instance.onClose(close);
      instance.onError(fail);
      Promise.resolve(instance.show()).catch(async () => {
        if (settled) return;
        await instance.load();
        if (!settled && page.visit) await instance.show();
        else fail();
      }).catch(fail);
    } catch { fail(); }
  });
}

function watchAd(page, call) {
  const { view, ad, busy } = page.data;
  if (view !== "tasks" || !page.visit || !ad || ad.disabled || busy || !page.live(page.token)) return;
  return page.run(async token => {
    clearTimeout(page.adTimer);
    let receipt = pending(page);
    if (!receipt && ad.retry) {
      toast("领取凭证已过期，正在刷新积分");
      return page.reload();
    }
    if (!receipt) {
      page.setData({ ad: { ...ad, action: "加载中" } });
      const expires = Date.now() + 15 * 60 * 1000;
      let ticket;
      try {
        ({ ticket } = await call(token, "/ad/start", { revision: ad.revision }));
      } catch (error) {
        if (!page.live(token)) return;
        if ([400, 401, 403, 409].includes(error.statusCode)) throw error;
        page.setData({ ad });
        toast("暂时无法加载广告，请稍后重试");
        return;
      }
      if (!page.live(token)) return;
      if (!page.visit || !ticket) { page.setData({ ad }); return; }
      const result = await play(page, ad.adUnitId);
      if (!page.live(token) || result === "cancelled") return;
      if (result !== "ended") {
        const failed = result === "failed";
        page.setData({ ad: failed ? { ...ad, action: "重新加载", detail: "暂无可用广告，请稍后再试" } : ad });
        toast(failed ? "广告暂时不可用，未扣次数" : "未完整观看，不计次数");
        return;
      }
      receipt = pending(page, { ticket, expires });
      if (!receipt) return page.reload();
    }
    page.setData({ ad: { ...ad, action: "领取中" } });
    try {
      const data = await call(token, "/ad/claim", { ticket: receipt.ticket });
      if (!page.live(token)) return;
      pending(page, null);
      page.showTaskGain(data, data.adReward, "ad", token, page.visit);
    } catch (error) {
      if (!page.live(token)) return;
      if ([400, 401, 403, 409].includes(error.statusCode)) {
        pending(page, null);
        throw error;
      }
      page.setData({ ad: adView(ad, receipt, 0) });
      toast("暂未确认到账，请重新领取");
    }
  });
}

module.exports = { syncAd, stopAd, watchAd };
