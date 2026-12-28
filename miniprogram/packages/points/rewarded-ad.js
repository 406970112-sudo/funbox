const { getStoredUser } = require("../../utils/auth");
const { featureStorageKey } = require("../../utils/feature-version");

const toast = title => wx.showToast({ title, icon: "none" });

// Save only after a complete close. A lost response can be retried with the
// same one-use ticket. Never persist a login credential or a client balance.
function pendingKey() {
  try {
    const id = getStoredUser()?.id;
    return id ? featureStorageKey("funbox.ad.pending." + id) : "";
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

// Only expose the documented error code, never the raw SDK message.
const adErrors = {
  1000: "微信广告请求失败",
  1001: "广告参数有误",
  1002: "广告位无效",
  1003: "微信广告服务异常",
  1004: "暂无合适的广告",
  1005: "广告组件审核中",
  1006: "广告组件审核未通过",
  1007: "广告组件已被封禁",
  1008: "广告位已关闭",
};
function errorDetail(error) {
  const code = Number(error?.errCode);
  const message = adErrors[code] || "广告加载失败，请稍后再试";
  return Number.isSafeInteger(code) && code ? message + "（" + code + "）" : message;
}

// A native ad can take the page through onHide/onShow. Only account changes
// and unload cancel the listener. Neither show() nor a timer grants points.
function play(page, adUnitId) {
  return new Promise(resolve => {
    let instance, rejectPending, settled = false;
    const close = res => finish(res?.isEnded === true ? "ended" : "skipped");
    const timeout = setTimeout(() => finish("failed", "广告加载超时，请稍后再试"), 4 * 60 * 1000);
    function finish(status, detail) {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      page.cancelVideo = null;
      try {
        instance?.offClose?.(close);
        instance?.offError?.(onError);
        instance?.destroy?.();
      } catch {}
      resolve({ status, detail });
    }
    // Both onError and the rejected SDK promise can report the same failure.
    // Settle each operation only once, even when only the event arrives.
    function onError(error) {
      if (rejectPending) rejectPending(error);
      else finish("failed", errorDetail(error));
    }
    function request(method) {
      return new Promise((resolve, reject) => {
        rejectPending = reject;
        Promise.resolve(instance[method]()).then(resolve, reject);
      });
    }
    async function show() {
      try {
        await request("show");
      } catch (error) {
        if (settled) return;
        const code = Number(error?.errCode);
        if (!page.visit || !instance.load || (code && code !== 1000 && code !== 1003)) {
          return finish("failed", errorDetail(error));
        }
        try {
          await request("load");
          if (settled) return;
          if (!page.visit || !page.live(page.token)) return finish("cancelled");
          await request("show");
        } catch (retryError) {
          finish("failed", errorDetail(retryError?.errCode ? retryError : error));
        }
      } finally {
        rejectPending = null;
      }
    }
    page.cancelVideo = () => finish("cancelled");
    try {
      instance = wx.createRewardedVideoAd({ adUnitId, multiton: true, disableFallbackSharePage: true });
      instance.onClose(close);
      instance.onError(onError);
      show();
    } catch (error) { finish("failed", errorDetail(error)); }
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
      const { status, detail } = await play(page, ad.adUnitId);
      if (!page.live(token) || status === "cancelled") return;
      if (status !== "ended") {
        const failed = status === "failed";
        page.setData({ ad: failed ? { ...ad, action: "重新加载", detail } : ad });
        toast(failed ? detail + "，未扣次数" : "未完整观看，不计次数");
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
