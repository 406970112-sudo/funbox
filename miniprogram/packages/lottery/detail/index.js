const {
  getGameMeta,
  decorateDraw,
  getCheckerConfig,
  evaluateTicket,
} = require("../utils/lottery-format");
const { fetchIssueDetail, lotteryErrorMessage } = require("../utils/lottery-api");
const {
  generateRandomSelection,
  isSelectionComplete,
  savePick,
  removePick,
  evaluateSavedPicks,
} = require("../utils/lottery-picks");
const { reduceMotionEnabled } = require("../../../utils/ui-motion");
const haptics = require("../../../utils/haptics");

const SHAKE_THRESHOLD = 1.7;
const SHAKE_COOLDOWN_MS = 1200;

function createEmptySelection(config) {
  if (config.mode === "pool") {
    return { front: [], back: [] };
  }
  if (config.mode === "qxc") {
    return {
      positions: config.positions.map(() => ""),
      back: [],
    };
  }
  return {
    positions: config.positions.map(() => ""),
  };
}

function normalizeStr(val, padTwo) {
  const n = Number(String(val || "").trim());
  if (!Number.isFinite(n)) return String(val || "").trim();
  return padTwo ? String(n).padStart(2, "0") : String(n);
}

function buildCheckerView(game, draw, selection) {
  const config = getCheckerConfig(game);
  const evalResult = evaluateTicket(game, draw, selection);
  const view = {
    mode: config.mode,
    frontLabel: config.frontLabel || "",
    backLabel: config.backLabel || "",
    frontCount: config.frontCount || 0,
    backCount: config.backCount || 0,
    frontKind: config.frontKind || "red",
    backKind: config.backKind || "blue",
    frontSelectedCount: 0,
    backSelectedCount: 0,
    hasAnySelection: false,
    frontItems: [],
    backItems: [],
    positionRows: [],
    evalResult,
  };

  if (config.mode === "pool") {
    const drawFront = new Set((draw && draw.front || []).map(v => normalizeStr(v, true)));
    const drawBack = new Set((draw && draw.back || []).map(v => normalizeStr(v, true)));
    const pickedFront = new Set((selection.front || []).map(v => normalizeStr(v, true)));
    const pickedBack = new Set((selection.back || []).map(v => normalizeStr(v, true)));
    view.frontSelectedCount = pickedFront.size;
    view.backSelectedCount = pickedBack.size;
    view.hasAnySelection = pickedFront.size > 0 || pickedBack.size > 0;
    view.frontItems = config.frontNumbers.map(n => ({
      n,
      selected: pickedFront.has(n),
      hit: pickedFront.has(n) && (drawFront.has(n) || (game === "qlc" && drawBack.has(n))),
    }));
    view.backItems = config.backNumbers.map(n => ({
      n,
      selected: pickedBack.has(n),
      hit: pickedBack.has(n) && drawBack.has(n),
    }));
    return view;
  }

  const drawFront = (draw && draw.front || []).map(v => normalizeStr(v, false));
  const positions = selection.positions || config.positions.map(() => "");
  view.positionRows = config.positions.map((label, idx) => {
    const picked = positions[idx] != null ? String(positions[idx]) : "";
    const target = drawFront[idx];
    return {
      index: idx,
      label,
      picked,
      matched: picked !== "" && picked === target,
      digits: config.digitNumbers.map(n => ({
        n,
        selected: picked === n,
        hit: picked === n && n === target,
      })),
    };
  });

  if (config.mode === "qxc") {
    const drawBack = normalizeStr(draw && draw.back && draw.back[0], false);
    const pickedBack = (selection.back && selection.back[0]) != null ? String(selection.back[0]) : "";
    view.backSelectedCount = pickedBack !== "" ? 1 : 0;
    view.backItems = config.backNumbers.map(n => ({
      n,
      selected: pickedBack === n,
      hit: pickedBack === n && n === drawBack,
    }));
    view.hasAnySelection = positions.some(v => v !== "") || pickedBack !== "";
  } else {
    view.hasAnySelection = positions.some(v => v !== "");
  }

  return view;
}

Page({
  data: {
    game: "ssq",
    issue: "latest",
    gameMeta: getGameMeta("ssq"),
    sourceName: "中国福彩网",
    sourceUrl: "https://www.cwl.gov.cn",
    draw: null,
    prevIssue: "",
    nextIssue: "",
    loading: true,
    errorMessage: "",
    checkerOpen: true,
    checker: null,
    canSaveSelection: false,
    pickNoteInput: "",
    savedPicks: [],
    vaultWonCount: 0,
    reduceMotion: false,
    confettiTrigger: 0,
    toastText: "",
    toastTone: "success",
    toastNonce: 0,
  },

  onShow() {
    this.setData({ reduceMotion: reduceMotionEnabled() });
    this.startShakeWatch();
  },

  onHide() {
    this.stopShakeWatch();
  },

  onUnload() {
    this.stopShakeWatch();
  },

  startShakeWatch() {
    if (this._shakeBound || typeof wx === "undefined" || typeof wx.onAccelerometerChange !== "function") return;
    this._shakeBound = true;
    this._lastShakeAt = 0;
    this._onAccel = (res) => {
      if (!this.data.draw || !this.data.checkerOpen) return;
      const magnitude = Math.sqrt((res.x || 0) ** 2 + (res.y || 0) ** 2 + (res.z || 0) ** 2);
      const now = Date.now();
      if (magnitude > SHAKE_THRESHOLD && now - this._lastShakeAt > SHAKE_COOLDOWN_MS) {
        this._lastShakeAt = now;
        this.quickPick();
      }
    };
    try {
      wx.onAccelerometerChange(this._onAccel);
      if (typeof wx.startAccelerometer === "function") {
        wx.startAccelerometer({ interval: "normal" });
      }
    } catch (error) {
      // Ignore accelerometer errors on unsupported runtimes.
    }
  },

  stopShakeWatch() {
    if (!this._shakeBound) return;
    this._shakeBound = false;
    try {
      if (typeof wx.offAccelerometerChange === "function" && this._onAccel) {
        wx.offAccelerometerChange(this._onAccel);
      }
      if (typeof wx.stopAccelerometer === "function") {
        wx.stopAccelerometer({});
      }
    } catch (error) {
      // Ignore cleanup errors.
    }
    this._onAccel = null;
  },

  showToast(text, tone = "success") {
    this.setData({ toastText: text, toastTone: tone, toastNonce: (this.data.toastNonce || 0) + 1 });
  },

  refreshSavedPicks(game, draw, celebrateIfWon = false) {
    const vault = evaluateSavedPicks(game, draw);
    const patch = {
      savedPicks: vault.items,
      vaultWonCount: vault.wonCount,
    };
    if (celebrateIfWon && vault.wonCount > 0) {
      patch.confettiTrigger = Date.now();
      if (haptics && haptics.notifySuccess) haptics.notifySuccess();
      patch.toastText = `守号本本期命中 ${vault.wonCount} 注！`;
      patch.toastTone = "success";
      patch.toastNonce = (this.data.toastNonce || 0) + 1;
    }
    this.setData(patch);
  },

  applyCheckerUpdate(hitPicked = false) {
    const prevWon = Boolean(this.data.checker && this.data.checker.evalResult && this.data.checker.evalResult.won);
    const nextChecker = buildCheckerView(this.data.game, this.data.draw, this._selection);
    const nextWon = Boolean(nextChecker && nextChecker.evalResult && nextChecker.evalResult.won);
    const patch = {
      checker: nextChecker,
      canSaveSelection: isSelectionComplete(this.data.game, this._selection),
    };
    if (!prevWon && nextWon) {
      patch.confettiTrigger = Date.now();
      if (haptics && haptics.notifySuccess) haptics.notifySuccess();
      patch.toastText = `恭喜！${nextChecker.evalResult.badge}`;
      patch.toastTone = "success";
      patch.toastNonce = (this.data.toastNonce || 0) + 1;
    } else if (hitPicked) {
      if (haptics && haptics.tapMedium) haptics.tapMedium();
    } else if (haptics && haptics.tapLight) {
      haptics.tapLight();
    }
    this.setData(patch);
  },

  onLoad(options = {}) {
    const meta = getGameMeta(options.game || "ssq");
    const issue = options.issue || "latest";
    const config = getCheckerConfig(meta.game);
    this._selection = createEmptySelection(config);
    this.setData({
      game: meta.game,
      issue,
      gameMeta: meta,
      sourceName: meta.org === "cwl" ? "中国福彩网" : "中国体彩网",
      sourceUrl: meta.org === "cwl" ? "https://www.cwl.gov.cn" : "https://www.lottery.gov.cn",
    });
    if (typeof wx.setNavigationBarTitle === "function") {
      wx.setNavigationBarTitle({ title: `${meta.shortName}开奖详情` });
    }
    return this.loadIssue(meta.game, issue);
  },

  async loadIssue(game, issue) {
    const token = (this._reqSeq || 0) + 1;
    this._reqSeq = token;
    this.setData({ loading: true, errorMessage: "" });
    try {
      const res = await fetchIssueDetail(game, issue);
      if (this._reqSeq !== token) return;
      const meta = getGameMeta(res.game || game);
      const draw = decorateDraw({
        ...res.draw,
        game: meta.game,
        org: res.org || meta.org,
        orgName: res.orgName || meta.orgName,
        name: res.name || meta.name,
        schedule: res.schedule || meta.schedule,
      });
      if (!this._selection) {
        this._selection = createEmptySelection(getCheckerConfig(meta.game));
      }
      this.setData({
        game: meta.game,
        issue: draw ? draw.issue : issue,
        gameMeta: meta,
        sourceName: res.sourceName || (meta.org === "cwl" ? "中国福彩网" : "中国体彩网"),
        sourceUrl: res.sourceUrl || (meta.org === "cwl" ? "https://www.cwl.gov.cn" : "https://www.lottery.gov.cn"),
        draw,
        prevIssue: res.prevIssue || "",
        nextIssue: res.nextIssue || "",
        checker: buildCheckerView(meta.game, draw, this._selection),
        canSaveSelection: isSelectionComplete(meta.game, this._selection),
        loading: false,
        errorMessage: "",
      });
      this.refreshSavedPicks(meta.game, draw, true);
    } catch (error) {
      if (this._reqSeq !== token) return;
      this.setData({
        loading: false,
        errorMessage: lotteryErrorMessage(error),
      });
    }
  },

  goPrevIssue() {
    if (!this.data.prevIssue || this.data.loading) return;
    if (haptics && haptics.tapLight) haptics.tapLight();
    this.loadIssue(this.data.game, this.data.prevIssue);
  },

  goNextIssue() {
    if (!this.data.nextIssue || this.data.loading) return;
    if (haptics && haptics.tapLight) haptics.tapLight();
    this.loadIssue(this.data.game, this.data.nextIssue);
  },

  retryLoad() {
    this.loadIssue(this.data.game, this.data.issue);
  },

  openHistory() {
    wx.navigateTo({
      url: `/packages/lottery/history/index?game=${encodeURIComponent(this.data.game)}`,
    });
  },

  copyDrawSummary() {
    const draw = this.data.draw;
    if (!draw) return;
    const frontText = (draw.front || []).join(" ");
    const backText = (draw.back || []).length ? ` + ${(draw.back || []).join(" ")}` : "";
    const text = `${draw.name} 第${draw.issue}期（${draw.date}）开奖号码：${frontText}${backText}`;
    wx.setClipboardData({
      data: text,
      success: () => {
        if (haptics && haptics.tapLight) haptics.tapLight();
        this.showToast("已复制开奖号码", "success");
      },
    });
  },

  toggleChecker() {
    if (haptics && haptics.tapLight) haptics.tapLight();
    this.setData({ checkerOpen: !this.data.checkerOpen });
  },

  togglePoolBall(e) {
    const { area, num } = e.currentTarget.dataset;
    const config = getCheckerConfig(this.data.game);
    const maxCount = area === "back" ? config.backCount : config.frontCount;
    const list = [...(this._selection[area] || [])];
    const idx = list.indexOf(num);
    let added = false;
    if (idx >= 0) {
      list.splice(idx, 1);
    } else {
      if (list.length >= maxCount) {
        if (haptics && haptics.notifyWarn) haptics.notifyWarn();
        this.showToast(`最多选择 ${maxCount} 个号码`, "warn");
        return;
      }
      list.push(num);
      list.sort();
      added = true;
    }
    this._selection = { ...this._selection, [area]: list };
    const draw = this.data.draw || {};
    const drawFront = (draw.front || []).map(v => normalizeStr(v, true));
    const drawBack = (draw.back || []).map(v => normalizeStr(v, true));
    const norm = normalizeStr(num, true);
    const hitPicked = added && (area === "back" ? drawBack.includes(norm) : (drawFront.includes(norm) || (this.data.game === "qlc" && drawBack.includes(norm))));
    this.applyCheckerUpdate(hitPicked);
  },

  selectPositionDigit(e) {
    const posIndex = Number(e.currentTarget.dataset.pos);
    const num = String(e.currentTarget.dataset.num);
    const positions = [...(this._selection.positions || [])];
    const added = positions[posIndex] !== num;
    positions[posIndex] = added ? num : "";
    this._selection = { ...this._selection, positions };
    const target = this.data.draw && this.data.draw.front && normalizeStr(this.data.draw.front[posIndex], false);
    this.applyCheckerUpdate(added && num === target);
  },

  selectQxcBack(e) {
    const num = String(e.currentTarget.dataset.num);
    const current = this._selection.back && this._selection.back[0];
    const added = current !== num;
    this._selection = {
      ...this._selection,
      back: added ? [num] : [],
    };
    const target = this.data.draw && this.data.draw.back && normalizeStr(this.data.draw.back[0], false);
    this.applyCheckerUpdate(added && num === target);
  },

  clearChecker() {
    if (haptics && haptics.tapLight) haptics.tapLight();
    const config = getCheckerConfig(this.data.game);
    this._selection = createEmptySelection(config);
    this.setData({
      checker: buildCheckerView(this.data.game, this.data.draw, this._selection),
      canSaveSelection: false,
      pickNoteInput: "",
    });
  },

  quickPick() {
    const picked = generateRandomSelection(this.data.game);
    this._selection = picked;
    const nextChecker = buildCheckerView(this.data.game, this.data.draw, this._selection);
    const won = Boolean(nextChecker && nextChecker.evalResult && nextChecker.evalResult.won);
    const patch = {
      checker: nextChecker,
      canSaveSelection: true,
    };
    if (won) {
      patch.confettiTrigger = Date.now();
      if (haptics && haptics.notifySuccess) haptics.notifySuccess();
      patch.toastText = `手气不错！对照本期 ${nextChecker.evalResult.badge}`;
      patch.toastTone = "success";
      patch.toastNonce = (this.data.toastNonce || 0) + 1;
    } else {
      if (haptics && haptics.tapMedium) haptics.tapMedium();
      patch.toastText = "已摇出一组随机号码";
      patch.toastTone = "info";
      patch.toastNonce = (this.data.toastNonce || 0) + 1;
    }
    this.setData(patch);
  },

  onPickNoteInput(e) {
    this.setData({ pickNoteInput: e.detail.value });
  },

  saveCurrentSelection() {
    if (!isSelectionComplete(this.data.game, this._selection)) {
      if (haptics && haptics.notifyWarn) haptics.notifyWarn();
      this.showToast("请先选满一注完整号码", "warn");
      return;
    }
    const res = savePick(this.data.game, this._selection, this.data.pickNoteInput);
    if (!res.ok) {
      if (haptics && haptics.notifyWarn) haptics.notifyWarn();
      this.showToast(res.reason === "duplicate" ? "该组号码已在守号本中" : "号码不完整，无法保存", "warn");
      return;
    }
    if (haptics && haptics.notifySuccess) haptics.notifySuccess();
    this.setData({ pickNoteInput: "" });
    this.refreshSavedPicks(this.data.game, this.data.draw, false);
    this.showToast("已存入守号本，开奖自动对号", "success");
  },

  loadSavedPick(e) {
    const id = e.currentTarget.dataset.id;
    const target = (this.data.savedPicks || []).find((item) => item.id === id);
    if (!target || !target.selection) return;
    if (haptics && haptics.tapLight) haptics.tapLight();
    this._selection = JSON.parse(JSON.stringify(target.selection));
    this.setData({
      checkerOpen: true,
      checker: buildCheckerView(this.data.game, this.data.draw, this._selection),
      canSaveSelection: true,
    });
    this.showToast(`已载入「${target.note}」`, "info");
  },

  copySavedPick(e) {
    const id = e.currentTarget.dataset.id;
    const target = (this.data.savedPicks || []).find((item) => item.id === id);
    if (!target) return;
    const text = `${this.data.gameMeta.name} 守号（${target.note}）：${target.text}`;
    wx.setClipboardData({
      data: text,
      success: () => {
        if (haptics && haptics.tapLight) haptics.tapLight();
        this.showToast("已复制守号号码", "success");
      },
    });
  },

  deleteSavedPick(e) {
    const id = e.currentTarget.dataset.id;
    if (!id) return;
    removePick(this.data.game, id);
    if (haptics && haptics.tapLight) haptics.tapLight();
    this.refreshSavedPicks(this.data.game, this.data.draw, false);
    this.showToast("已删除该注守号", "info");
  },

  onShareAppMessage() {
    const draw = this.data.draw;
    const title = draw
      ? `${draw.name} 第${draw.issue}期开奖公告`
      : `${this.data.gameMeta.name}开奖详情`;
    return {
      title,
      path: `/packages/lottery/detail/index?game=${encodeURIComponent(this.data.game)}&issue=${encodeURIComponent(this.data.issue)}`,
    };
  },
});
