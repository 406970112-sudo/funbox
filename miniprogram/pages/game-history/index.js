const { navigateTo } = require("../../utils/page-entry");
const { withTemplate } = require("../../utils/template-host");
const { clearSession, getAccessToken, getStoredUser } = require("../../utils/auth");
const { getScoreErrorMessage, listScoreHistory } = require("../../utils/score-api");
const { loadGames, replayBoard, junqiArea } = require("./games");
const { bindPageTheme, getInitialPageThemeData } = require("../../utils/theme");
const { buildHistoryItems, formatCNY } = require("../../utils/score-format");
const { buildHistorySparkline } = require("../../utils/score-visuals");
const { reduceMotionEnabled, motionClass } = require("../../utils/ui-motion");
const { getFeatureEntriesSnapshot, onFeatureSnapshot } = require("../../utils/feature-entries");
const haptics = require("../../utils/haptics");

function holdemPlacement() {
  return ["home", "discover", "recent"].find(from => getFeatureEntriesSnapshot(from).entries.holdem === "visible") || "";
}

const PAGE_SIZE = 5;
const GAMES = [
  { key: "cards", label: "牌局" },
  { key: "games", label: "游戏" },
];
const TIME_RANGES = [
  { key: "all", label: "全部", days: 0 },
  { key: "7d", label: "近 7 天", days: 7 },
  { key: "30d", label: "近 30 天", days: 30 },
  { key: "90d", label: "近 90 天", days: 90 },
];

Page(withTemplate("score.history", {
  data: {
    ...getInitialPageThemeData(),
    games: GAMES,
    activeGame: "cards",
    partial: false,
    filters: TIME_RANGES,
    activeRange: "all",
    rooms: [],
    matches: [],
    stats: null,
    replay: null, junqiArea: null, autoplay: false,
    loading: false,
    errorMessage: "",
    page: 1,
    pageSize: PAGE_SIZE,
    total: 0,
    totalPages: 1,
    hasPrev: false,
    hasNext: false,
    summary: null,
    selectedRoom: null,
    reduceMotion: false,
  },

  onLoad(options = {}) {
    if (options.game === "games") this.setData({ activeGame: "games" });
  },

  onShow() {
    this._opening = false;
    this.setData({ motionClass: motionClass(), reduceMotion: reduceMotionEnabled() });
    if (!getAccessToken()) {
      this.redirectToAuth();
      return;
    }
    this.unbindTheme = bindPageTheme(this);
    this.stopHoldemEntry?.();
    this.stopHoldemEntry = onFeatureSnapshot(() => {
      const placement = this.data.matches.some(m => m.holdemID) ? holdemPlacement() : "";
      if (this.data.holdemPlacement !== placement) this.setData({ holdemPlacement: placement });
    });
    return this.loadPage(this.data.page || 1);
  },

  onHide() {
    this.stopHoldemEntry?.();
    this.stopHistory();
    this.requestID = (this.requestID || 0) + 1;
    this.unbindTheme?.();
    this.unbindTheme = null;
    this.stopChart();
  },

  onUnload() {
    this.onHide();
  },

  onResize() {
    if (this.data.junqiArea) this.setData({ junqiArea: junqiArea() });
  },

  stopChart() {
    if (this._sparkTimer) clearTimeout(this._sparkTimer);
    this._sparkTimer = null;
    this._chart = null;
  },

  onPullDownRefresh() {
    return this.loadPage(this.data.page || 1).finally(() => wx.stopPullDownRefresh());
  },

  redirectToAuth() {
    if (this.redirecting) return;
    this.redirecting = true;
    // A guest can be redirected by the template gate before onLoad runs.
    const games = this.data.activeGame === "games" || (!this._tplLoaded && this._tplOptions?.game === "games");
    const returnTo = "/pages/game-history/index" + (games ? "?game=games" : "");
    clearSession();
    wx.redirectTo({
      url: `/pages/auth/index?mode=login&returnTo=${encodeURIComponent(returnTo)}`,
    });
  },

  currentFrom() {
    const range = TIME_RANGES.find((item) => item.key === this.data.activeRange);
    if (!range || !range.days) return "";
    return new Date(Date.now() - range.days * 24 * 60 * 60 * 1000).toISOString();
  },

  async loadPage(page) {
    this.stopChart();
    const game = this.data.activeGame;
    this.stopHistory();
    const token = getAccessToken();
    if (!token) return this.redirectToAuth();
    if (this._historyToken && this._historyToken !== token) page = 1;
    const previousId = token === this._historyToken ? this.data.selectedRoom?.id : null;
    this._historyToken = token;
    const safePage = Math.max(1, Math.trunc(Number(page) || 1));
    const requestID = (this.requestID || 0) + 1;
    this.requestID = requestID;
    this.setData({
      loading: true, errorMessage: "", selectedRoom: null, summary: null,
      rooms: [], matches: [], stats: null, replay: null, junqiArea: null, total: 0, partial: false, hasPrev: false, hasNext: false,
    });
    try {
      const options = { limit: PAGE_SIZE, offset: (safePage - 1) * PAGE_SIZE, from: this.currentFrom() };
      const response = game === "cards"
        ? await listScoreHistory(options)
        : await loadGames(getStoredUser()?.id, options);
      if (requestID !== this.requestID || token !== getAccessToken()) return;
      const total = Math.max(0, Number(response && response.total) || 0);
      const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
      if (safePage > totalPages) return this.loadPage(totalPages);
      const paging = {
        loading: false, total, totalPages, page: safePage,
        hasPrev: safePage > 1, hasNext: safePage < totalPages,
      };
      if (game !== "cards") {
        this.setData({ ...paging, ...response, holdemPlacement: response.matches.some(m => m.holdemID) ? holdemPlacement() : "" });
        return;
      }
      const rawRooms = (response && response.rooms) || [];
      const rooms = buildHistoryItems(rawRooms).map((item, i) => ({ ...item, gameType: rawRooms[i].gameType }));
      const spark = buildHistorySparkline(rawRooms);
      const summary = spark.count > 0
        ? {
          count: spark.count,
          excluded: rooms.length - spark.count,
          winRateText: `${spark.winRate}%`,
          netText: `${spark.netCents > 0 ? "+" : ""}${formatCNY(spark.netCents)}`,
          netPositive: spark.netCents > 0,
          netNegative: spark.netCents < 0,
          hasChart: spark.count >= 2,
        }
        : null;
      const selectedId = spark.roomIds.includes(previousId) ? previousId : spark.roomIds[spark.count - 1];
      this.setData({
        ...paging,
        rooms,
        selectedRoom: rooms.find(item => item.id === selectedId) || null,
        summary,
      }, () => {
        if (requestID === this.requestID && summary?.hasChart) this.drawSparkline(spark);
      });
    } catch (error) {
      if (requestID !== this.requestID || token !== getAccessToken()) return;
      if (error && error.statusCode === 401) {
        this.redirectToAuth();
        return;
      }
      const errorMessage = game === "cards" ? getScoreErrorMessage(error)
        : "游戏战绩暂时无法加载，请稍后重试";
      this.setData({ loading: false, errorMessage });
    }
  },

  changeGame(event) {
    const activeGame = event.currentTarget.dataset.game;
    if (activeGame === this.data.activeGame || !GAMES.some(g => g.key === activeGame)) return;
    haptics.tapLight();
    this.setData({ activeGame, page: 1 });
    return this.loadPage(1);
  },

  toggleReplay(event) {
    this.stopHistory();
    if (this._historyToken !== getAccessToken()) return;
    const match = this.data.matches.find(m => m.id === event.currentTarget.dataset.id);
    if (match?.holdemID) {
      const from = holdemPlacement();
      if (!from) return this.setData({ holdemPlacement: "" });
      return navigateTo(wx, { url: require("../../utils/holdem-link").PAGE + "?from=" + from + "&statement=" + encodeURIComponent(match.holdemID) });
    }
    const hasBoard = ["gomoku", "xiangqi", "junqi"].includes(match?.gameType) && match.moves.length;
    if (!match?.statement && !hasBoard) return;
    let replay = null;
    if (this.data.replay?.id !== match.id) replay = hasBoard ? replayBoard(match) : { id: match.id };
    this.setData({ replay, junqiArea: replay && match.gameType === "junqi" ? junqiArea() : null }, () => {
      if (replay && !this.data.reduceMotion) wx.pageScrollTo?.({ selector: "#match-" + replay.id, duration: 180 });
    });
  },

  tapCell() {}, // Shared chess board is read-only in history.

  stopHistory() {
    clearInterval(this.historyTimer);
    if (this.data.autoplay && !this._tplDisposed) this.setData({ autoplay: false });
  },
  playHistory() {
    if (this.data.autoplay) return this.stopHistory();
    const replay = this.data.replay;
    const match = this.data.matches.find(m => m.id === replay?.id);
    if (!match?.moves.length || this._historyToken !== getAccessToken()) return;
    if (replay.step === match.moves.length) this.showHistoryStep(0);
    this.setData({ autoplay: true });
    this.historyTimer = setInterval(() => {
      if (this._historyToken !== getAccessToken() || this.data.replay?.id !== match.id) return this.stopHistory();
      this.showHistoryStep(this.data.replay.step + 1);
      if (this.data.replay.step === match.moves.length) this.stopHistory();
    }, 650);
  },
  previewReplay(event) {
    this.stopHistory();
    if (Date.now() - this.previewTime < 60) return;
    this.previewTime = Date.now();
    this.showHistoryStep(event.detail.value);
  },
  seekReplay(event) {
    this.stopHistory();
    this.previewTime = 0;
    const delta = event.currentTarget.dataset.delta;
    this.showHistoryStep(delta == null ? event.detail.value : this.data.replay?.step + Number(delta));
  },
  showHistoryStep(step) {
    const replay = this.data.replay;
    if (!replay || this._historyToken !== getAccessToken() || step === replay.step) return;
    const match = this.data.matches.find(m => m.id === replay.id);
    if (match && Number.isInteger(step) && step >= 0 && step <= match.moves.length) {
      if (match.gameType === "xiangqi" || match.gameType === "junqi") this.setData({ replay: replayBoard(match, step) });
      else this.setData({ "replay.step": step });
    }
  },

  openRoom(event) {
    const room = this.data.rooms.find(item => item.id === event.currentTarget.dataset.id);
    if (!room || this._opening || this.data.loading || !this._historyToken || this._historyToken !== getAccessToken()) return;
    this._opening = true;
    const page = room.gameType === "zhajinhua" ? "poker-room" : "room";
    navigateTo(wx, {
      url: "/pages/score/" + page + "/index?roomId=" + encodeURIComponent(room.id) + "&identity=account",
      fail: () => {
        this._opening = false;
        wx.showToast({ title: "打开牌局失败，请重试", icon: "none" });
      },
    });
  },

  selectChartPoint(event) {
    const chart = this._chart;
    const finger = event.touches?.[0] || event.changedTouches?.[0];
    if (!chart || !finger || this.data.loading) return;
    const x = finger.x ?? (finger.clientX - chart.left);
    if (!Number.isFinite(x)) return;
    const last = chart.roomIds.length - 1;
    const index = Math.max(0, Math.min(last, Math.round((x - chart.padX) * last / chart.usableW)));
    const room = this.data.rooms.find(item => item.id === chart.roomIds[index]);
    if (!room || (room.id === this.data.selectedRoom?.id && !this._sparkTimer)) return;
    clearTimeout(this._sparkTimer);
    this._sparkTimer = null;
    this.setData({ selectedRoom: room });
    chart.render(1);
    if (event.type === "touchstart") haptics.tapLight();
  },

  drawSparkline(spark) {
    if (!spark || !spark.values || spark.values.length < 2 || typeof wx === "undefined" || typeof wx.createSelectorQuery !== "function") return;
    this.stopChart();
    const requestID = this.requestID;
    const query = wx.createSelectorQuery();
    query
      .select("#historySparkline")
      .fields({ node: true, size: true, rect: true })
      .exec((res) => {
        const target = res && res[0];
        if (requestID !== this.requestID || !target?.node) return;
        const canvas = target.node;
        const w = Math.round(target.width || 300);
        const h = Math.round(target.height || 86);
        const dpr = 2;
        canvas.width = w * dpr;
        canvas.height = h * dpr;
        const ctx = canvas.getContext("2d");
        ctx.scale(dpr, dpr);

        const padX = 16;
        const padY = 14;
        const midY = h / 2;
        const usableW = w - padX * 2;
        const usableHalfH = h / 2 - padY;
        const pts = spark.values.map((val, i) => ({
          x: padX + (usableW * i) / (spark.values.length - 1),
          y: midY - (val / spark.maxAbs) * usableHalfH,
          val,
        }));

        const renderProgress = (progress) => {
          ctx.clearRect(0, 0, w, h);
          // Zero dashed baseline
          ctx.save();
          ctx.setLineDash([4, 4]);
          ctx.strokeStyle = "#cbd5e1";
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(padX, midY);
          ctx.lineTo(w - padX, midY);
          ctx.stroke();
          ctx.restore();

          // Keep the line neutral; each point carries its own result color.
          const segCount = pts.length - 1;
          const totalPos = progress * segCount;
          const fullSegs = Math.floor(totalPos);
          const frac = totalPos - fullSegs;

          ctx.strokeStyle = "#90adf8";
          ctx.lineWidth = 2.5;
          ctx.lineCap = "round";
          ctx.lineJoin = "round";
          ctx.beginPath();
          ctx.moveTo(pts[0].x, pts[0].y);
          for (let i = 1; i <= fullSegs && i < pts.length; i += 1) {
            ctx.lineTo(pts[i].x, pts[i].y);
          }
          let tipX = pts[Math.min(fullSegs, pts.length - 1)].x;
          let tipY = pts[Math.min(fullSegs, pts.length - 1)].y;
          if (fullSegs < segCount && frac > 0) {
            const p0 = pts[fullSegs];
            const p1 = pts[fullSegs + 1];
            tipX = p0.x + (p1.x - p0.x) * frac;
            tipY = p0.y + (p1.y - p0.y) * frac;
            ctx.lineTo(tipX, tipY);
          }
          ctx.stroke();

          pts.forEach(({ x, y, val }, index) => {
            if (index > fullSegs) return;
            const selected = spark.roomIds[index] === this.data.selectedRoom?.id;
            const color = val > 0 ? "#2d5bff" : val < 0 ? "#c74d38" : "#66758d";
            if (selected) {
              ctx.beginPath();
              ctx.moveTo(x, 4);
              ctx.lineTo(x, h - 4);
              ctx.strokeStyle = "#b2bfda";
              ctx.lineWidth = 1;
              ctx.stroke();
              ctx.beginPath();
              ctx.arc(x, y, 10, 0, Math.PI * 2);
              ctx.fillStyle = color + "22";
              ctx.fill();
            }
            ctx.beginPath();
            ctx.arc(x, y, selected ? 5.5 : 4, 0, Math.PI * 2);
            ctx.fillStyle = color;
            ctx.fill();
            ctx.lineWidth = 1.5;
            ctx.strokeStyle = "#ffffff";
            ctx.stroke();
          });
        };
        this._chart = { roomIds: spark.roomIds, padX, usableW, left: target.left || 0, render: renderProgress };

        if (this.data.reduceMotion) {
          renderProgress(1);
          return;
        }
        let step = 1;
        const totalSteps = 16;
        const tick = () => {
          const t = step / totalSteps;
          const eased = 1 - (1 - t) * (1 - t);
          renderProgress(eased);
          if (step < totalSteps) {
            step += 1;
            this._sparkTimer = setTimeout(tick, 28);
          } else {
            this._sparkTimer = null;
          }
        };
        tick();
      });
  },

  changeRange(event) {
    const activeRange = event.currentTarget.dataset.range;
    if (!activeRange || activeRange === this.data.activeRange) return Promise.resolve();
    if (haptics && haptics.tapLight) haptics.tapLight();
    this.setData({ activeRange, page: 1 });
    return this.loadPage(1);
  },

  previousPage() {
    if (!this.data.hasPrev || this.data.loading) return Promise.resolve();
    return this.loadPage(this.data.page - 1);
  },

  nextPage() {
    if (!this.data.hasNext || this.data.loading) return Promise.resolve();
    return this.loadPage(this.data.page + 1);
  },

  retryLoad() {
    return this.loadPage(this.data.page || 1);
  },
}));
