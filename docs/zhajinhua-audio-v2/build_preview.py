#!/usr/bin/env python3
"""Build a self-contained HTML preview comparing old MP3 vs new V2 MP3 assets."""
import base64
import json
import os
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OLD_DIR = ROOT / "frontend" / "assets" / "three-card"
NEW_DIR = Path(__file__).resolve().parent / "audio"
OUT_HTML = Path(__file__).resolve().parent / "preview.html"

# Match miniprogram/packages/three-card/table/audio.js volumes
ITEMS = [
    ("tap", "按钮点击", "点按操作按钮与切换设置", 0.36, "柔和木质感轻叩，清脆不刺耳"),
    ("deal", "发牌", "开局三圈顺时针发牌", 0.32, "真实纸牌弹出与蓝呢桌面滑行"),
    ("look", "看牌", "掀开牌角偷看手牌", 0.27, "细腻亚麻纸牌弯折声 + 轻柔提示"),
    ("fold", "弃牌", "收牌扣桌/超时弃牌", 0.26, "顺滑甩牌落地，柔和闷响"),
    ("call", "跟注", "蓝筹码落入底池", 0.50, "两枚陶土筹码真实叠落清脆声"),
    ("raise", "加注", "红筹码成叠推入底池", 0.50, "丝绒推筹 + 多枚筹码错落撞击"),
    ("pot", "收底池", "局末筹码飞向赢家", 0.60, "大把筹码扫过桌面倾泻感"),
    ("turn", "轮到我", "回合切换到本人操作", 0.49, "温暖电颤琴 + 卡林巴五度轻音（D大调）"),
    ("clock", "5秒提醒", "倒计时剩5秒触发一次", 0.52, "精致怀表滴答 + 柔和钢片琴提示"),
    ("challenge", "发起比牌", "选择对手发起单挑/全场比牌", 0.31, "筹码推进 + 定音鼓低鸣 + 悬疑和弦"),
    ("duel", "亮牌对决", "双方亮牌揭晓胜负", 0.60, "双牌利落翻桌 + 紧实鼓点冲击"),
    ("win", "赢下底池", "本人赢得或平分底池", 0.48, "筹码雨 + 古筝五声上行 + 温暖 Dmaj9"),
    ("bonus", "喜钱奖励", "首轮闷牌后打出顺金/豹子", 0.60, "明亮钢片琴 + 古筝高频闪烁华彩"),
]

def b64(path: Path) -> str:
    return base64.b64encode(path.read_bytes()).decode("ascii")

payload = {
    "bgm": {
        "old": {"mime": "audio/mpeg", "data": b64(OLD_DIR / "teahouse.mp3"), "name": "原版 · 老友茶桌（MP3 65.5s）"},
        "new": {"mime": "audio/mpeg", "data": b64(NEW_DIR / "teahouse.mp3"), "name": "新版 · 老友茶桌 V2（MP3 68.6s）"},
        "volume": 0.31,
    },
    "sfx": {},
    "say": {},
}

for key, label, desc, vol, note in ITEMS:
    payload["sfx"][key] = {
        "label": label,
        "desc": desc,
        "vol": vol,
        "note": note,
        "old": {"mime": "audio/mpeg", "data": b64(OLD_DIR / f"{key}.mp3")},
        "new": {"mime": "audio/mpeg", "data": b64(NEW_DIR / f"{key}.mp3")},
    }

for say_key in ["look", "call", "raise", "fold", "compare", "timeout", "all", "yes", "no", "cancel"]:
    p = OLD_DIR / f"say-{say_key}.mp3"
    if p.exists():
        payload["say"][say_key] = {"mime": "audio/mpeg", "data": b64(p)}

HTML = r"""<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>炸金花 · 配乐与音效 V2 试听对比</title>
<style>
  :root {
    --bg-deep: #0b1930;
    --bg-felt: #163b73;
    --card: rgba(255, 255, 255, 0.08);
    --card-border: rgba(255, 255, 255, 0.14);
    --gold: #f6c96b;
    --gold-dim: rgba(246, 201, 107, 0.18);
    --blue: #58a6ff;
    --text: #f3f7ff;
    --muted: rgba(226, 236, 255, 0.68);
    --green: #4ade80;
    --red: #fb7185;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    min-height: 100vh;
    font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
    color: var(--text);
    background:
      radial-gradient(circle at 50% 10%, rgba(45, 110, 205, 0.42), transparent 55%),
      radial-gradient(circle at 50% 85%, rgba(16, 48, 102, 0.8), transparent 65%),
      var(--bg-deep);
    padding: 28px 18px 64px;
  }
  .wrap { max-width: 960px; margin: 0 auto; }
  header {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    justify-content: space-between;
    gap: 12px;
    margin-bottom: 22px;
  }
  h1 {
    margin: 0;
    font-size: 24px;
    letter-spacing: 0.4px;
    display: flex;
    align-items: center;
    gap: 10px;
  }
  .badge {
    font-size: 12px;
    font-weight: 600;
    color: #241902;
    background: linear-gradient(135deg, #fde68a, #f5b947);
    padding: 3px 9px;
    border-radius: 999px;
  }
  .sub { margin: 6px 0 0; color: var(--muted); font-size: 13.5px; line-height: 1.5; }
  .panel {
    background: var(--card);
    border: 1px solid var(--card-border);
    border-radius: 18px;
    padding: 20px;
    backdrop-filter: blur(12px);
    box-shadow: 0 18px 40px rgba(0, 0, 0, 0.28);
    margin-bottom: 18px;
  }
  .bgm-top {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 14px;
    margin-bottom: 14px;
  }
  .bgm-title { font-size: 17px; font-weight: 650; }
  .bgm-meta { font-size: 12.5px; color: var(--muted); margin-top: 4px; }
  .seg {
    display: inline-flex;
    background: rgba(0,0,0,0.28);
    border: 1px solid rgba(255,255,255,0.12);
    border-radius: 10px;
    padding: 3px;
    gap: 3px;
  }
  .seg button {
    border: 0;
    background: transparent;
    color: var(--muted);
    font-size: 13px;
    padding: 6px 14px;
    border-radius: 7px;
    cursor: pointer;
    font-weight: 600;
    transition: 0.16s;
  }
  .seg button.active {
    background: linear-gradient(135deg, #f8d27d, #e7a93a);
    color: #201603;
  }
  .seg button.active-old {
    background: rgba(255,255,255,0.2);
    color: #fff;
  }
  .controls {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 12px;
  }
  .btn-primary {
    border: 0;
    background: linear-gradient(135deg, #fde68a, #f2b441);
    color: #1e1502;
    font-weight: 700;
    font-size: 14px;
    padding: 10px 20px;
    border-radius: 12px;
    cursor: pointer;
    transition: transform 0.1s, filter 0.15s;
    min-width: 112px;
  }
  .btn-primary:hover { filter: brightness(1.06); }
  .btn-primary:active { transform: scale(0.97); }
  .btn-ghost {
    border: 1px solid rgba(255,255,255,0.2);
    background: rgba(255,255,255,0.08);
    color: var(--text);
    font-size: 13px;
    font-weight: 600;
    padding: 9px 14px;
    border-radius: 11px;
    cursor: pointer;
    transition: 0.15s;
  }
  .btn-ghost:hover { background: rgba(255,255,255,0.15); }
  .btn-ghost.running {
    border-color: var(--green);
    background: rgba(74, 222, 128, 0.18);
    color: #dcfce7;
  }
  .progress-wrap {
    flex: 1;
    min-width: 200px;
    display: flex;
    align-items: center;
    gap: 10px;
  }
  input[type="range"] {
    flex: 1;
    accent-color: var(--gold);
    cursor: pointer;
  }
  .time { font-variant-numeric: tabular-nums; font-size: 12.5px; color: var(--muted); min-width: 82px; text-align: right; }
  .options-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    margin-top: 14px;
    padding-top: 12px;
    border-top: 1px solid rgba(255,255,255,0.1);
    font-size: 12.5px;
    color: var(--muted);
  }
  .chip-group { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
  .pill {
    border: 1px solid rgba(255,255,255,0.16);
    background: rgba(0,0,0,0.2);
    color: var(--muted);
    border-radius: 999px;
    padding: 4px 10px;
    font-size: 12px;
    cursor: pointer;
  }
  .pill.active {
    border-color: var(--gold);
    color: var(--gold);
    background: var(--gold-dim);
  }
  .sim-status {
    margin-top: 12px;
    font-size: 13px;
    color: #fef3c7;
    background: rgba(246, 201, 107, 0.12);
    border: 1px solid rgba(246, 201, 107, 0.28);
    border-radius: 10px;
    padding: 8px 12px;
    display: none;
  }
  .sim-status.show { display: block; }
  .grid-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    margin-bottom: 14px;
  }
  .grid-head h2 { margin: 0; font-size: 16.5px; }
  .grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(265px, 1fr));
    gap: 12px;
  }
  .sfx-card {
    background: rgba(9, 22, 44, 0.56);
    border: 1px solid rgba(255,255,255,0.11);
    border-radius: 14px;
    padding: 14px;
    display: flex;
    flex-direction: column;
    gap: 8px;
    transition: border-color 0.18s, transform 0.12s, background 0.18s;
  }
  .sfx-card.playing {
    border-color: var(--gold);
    background: rgba(246, 201, 107, 0.12);
    transform: translateY(-1px);
  }
  .sfx-top { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; }
  .sfx-name { font-weight: 700; font-size: 15px; }
  .sfx-key { font-family: ui-monospace, SFMono-Regular, monospace; font-size: 11.5px; color: var(--muted); }
  .sfx-desc { font-size: 12.5px; color: var(--muted); line-height: 1.4; }
  .sfx-note { font-size: 12px; color: #dbeafe; line-height: 1.4; }
  .sfx-btns { display: flex; gap: 8px; margin-top: auto; padding-top: 4px; }
  .sfx-btns button {
    flex: 1;
    border-radius: 9px;
    padding: 7px 10px;
    font-size: 12.5px;
    font-weight: 650;
    cursor: pointer;
    border: 1px solid transparent;
    transition: 0.12s;
  }
  .btn-new {
    background: linear-gradient(135deg, rgba(248, 210, 125, 0.95), rgba(231, 169, 58, 0.95));
    color: #1f1603;
  }
  .btn-new:hover { filter: brightness(1.07); }
  .btn-old {
    background: rgba(255,255,255,0.08);
    border-color: rgba(255,255,255,0.16) !important;
    color: var(--text);
  }
  .btn-old:hover { background: rgba(255,255,255,0.16); }
  .btn-extra {
    flex: 0 0 auto !important;
    background: rgba(88, 166, 255, 0.16);
    border-color: rgba(88, 166, 255, 0.35) !important;
    color: #dbeafe;
  }
  footer {
    margin-top: 16px;
    color: var(--muted);
    font-size: 12.5px;
    line-height: 1.65;
  }
  label.check { display: inline-flex; align-items: center; gap: 5px; cursor: pointer; color: var(--text); }
</style>
</head>
<body>
<div class="wrap">
  <header>
    <div>
      <h1>炸金花 · 音频重制试听台 <span class="badge">V2 预览版</span></h1>
      <p class="sub">D 大调 Bossa-Jazz 轻爵士茶桌配乐（112 BPM · 68.6s 无缝循环）+ 13 条重制牌桌与操作音效。<br/>尚未覆盖项目内的正式 MP3 文件，试听满意后再转码替换并更新资源清单。</p>
    </div>
  </header>

  <section class="panel">
    <div class="bgm-top">
      <div>
        <div class="bgm-title" id="bgmTitle">新版 · 老友茶桌 V2（MP3 68.6s）</div>
        <div class="bgm-meta">电钢琴 Rhodes · 空心爵士吉他 · 原声低音提琴 · 刷鼓 Bossa · 电颤琴 · 古筝 · 卡林巴 · 立体声板式混响</div>
      </div>
      <div class="seg" role="tablist">
        <button id="modeNew" class="active">听新版 V2</button>
        <button id="modeOld">听原版 MP3</button>
      </div>
    </div>

    <div class="controls">
      <button class="btn-primary" id="playBtn">▶ 播放配乐</button>
      <div class="progress-wrap">
        <input type="range" id="seekBar" min="0" max="100" step="0.05" value="0" />
        <span class="time" id="timeLabel">0:00 / 1:09</span>
      </div>
      <button class="btn-ghost" id="simBtn">▶ 模拟一局连播</button>
    </div>

    <div class="options-row">
      <div class="chip-group">
        <span>配乐音量档位：</span>
        <button class="pill active" data-vol="0.31">牌桌默认 31%</button>
        <button class="pill" data-vol="0.65">放大细听 65%</button>
        <button class="pill" data-vol="0.05">语音旁听 5%</button>
        <button class="pill" data-vol="0.015">有人说话 1.5%</button>
      </div>
      <div class="chip-group">
        <label class="check"><input type="checkbox" id="loopChk" checked /> 循环播放</label>
        <label class="check"><input type="checkbox" id="gameMixChk" checked /> 音效按游戏实际音量</label>
        <label class="check"><input type="checkbox" id="sayChk" checked /> 连播时叠加现有播报</label>
      </div>
    </div>

    <div class="sim-status" id="simStatus"></div>
  </section>

  <section class="panel">
    <div class="grid-head">
      <h2>13 条操作与牌桌音效对比</h2>
      <div class="chip-group">
        <button class="pill" id="deal3New">连播三圈发牌（新版）</button>
        <button class="pill" id="deal3Old">连播三圈发牌（原版）</button>
      </div>
    </div>
    <div class="grid" id="sfxGrid"></div>
  </section>

  <section class="panel">
    <div class="grid-head">
      <h2>现有普通话播报（原版保留，未改动）</h2>
      <span class="sub" style="margin:0;">点击试听，也会随「模拟一局连播」一起播报</span>
    </div>
    <div class="chip-group" id="sayBar"></div>
  </section>

  <footer>
    <b>技术说明：</b>新版采用 macOS 原生 AudioToolbox / CoreAudio 采样的真实乐器音色（电钢琴、空心爵士吉他、原声低音提琴、爵士刷鼓、电颤琴、古筝、卡林巴、钢片琴、定音鼓）+ 自定义物理建模筹码/纸牌/怀表音效 + 立体声混响与均衡母带处理，循环首尾已做混响尾音环绕衔接。正式版原有人声播报（<code>say-*.mp3</code>）保持不变。
  </footer>
</div>

<script>
const DATA = __PAYLOAD__;
const toURL = (obj) => {
  const bin = atob(obj.data);
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  return URL.createObjectURL(new Blob([arr], { type: obj.mime }));
};

const urls = {
  bgm: { old: toURL(DATA.bgm.old), new: toURL(DATA.bgm.new) },
  sfx: {},
  say: {},
};
for (const [k, v] of Object.entries(DATA.sfx)) {
  urls.sfx[k] = { old: toURL(v.old), new: toURL(v.new) };
}
for (const [k, v] of Object.entries(DATA.say)) {
  urls.say[k] = toURL(v);
}

let bgmMode = 'new';
let bgmVol = DATA.bgm.volume;
const bgm = new Audio(urls.bgm.new);
bgm.loop = true;
bgm.volume = bgmVol;

const playBtn = document.getElementById('playBtn');
const seekBar = document.getElementById('seekBar');
const timeLabel = document.getElementById('timeLabel');
const bgmTitle = document.getElementById('bgmTitle');
const modeNew = document.getElementById('modeNew');
const modeOld = document.getElementById('modeOld');
const loopChk = document.getElementById('loopChk');
const gameMixChk = document.getElementById('gameMixChk');
const sayChk = document.getElementById('sayChk');
const simBtn = document.getElementById('simBtn');
const simStatus = document.getElementById('simStatus');

const fmt = (s) => {
  if (!isFinite(s)) return '0:00';
  const m = Math.floor(s / 60);
  const r = Math.floor(s % 60);
  return `${m}:${String(r).padStart(2, '0')}`;
};

function updateBgmUI() {
  playBtn.textContent = bgm.paused ? '▶ 播放配乐' : '⏸ 暂停配乐';
  timeLabel.textContent = `${fmt(bgm.currentTime)} / ${fmt(bgm.duration || 0)}`;
  if (bgm.duration) {
    seekBar.max = bgm.duration;
    seekBar.value = bgm.currentTime;
  }
}

bgm.addEventListener('timeupdate', updateBgmUI);
bgm.addEventListener('loadedmetadata', updateBgmUI);
bgm.addEventListener('ended', updateBgmUI);

playBtn.addEventListener('click', () => {
  if (bgm.paused) bgm.play().then(updateBgmUI);
  else { bgm.pause(); updateBgmUI(); }
});

seekBar.addEventListener('input', () => {
  bgm.currentTime = Number(seekBar.value);
  updateBgmUI();
});

loopChk.addEventListener('change', () => { bgm.loop = loopChk.checked; });

function switchBgm(mode) {
  if (bgmMode === mode) return;
  const wasPlaying = !bgm.paused;
  const ratio = bgm.duration ? (bgm.currentTime / bgm.duration) : 0;
  bgmMode = mode;
  bgm.src = urls.bgm[mode];
  bgm.volume = bgmVol;
  bgmTitle.textContent = DATA.bgm[mode].name;
  modeNew.className = mode === 'new' ? 'active' : '';
  modeOld.className = mode === 'old' ? 'active-old' : '';
  bgm.addEventListener('loadedmetadata', () => {
    bgm.currentTime = Math.min(bgm.duration * ratio, Math.max(0, bgm.duration - 0.1));
    if (wasPlaying) bgm.play().then(updateBgmUI);
    updateBgmUI();
  }, { once: true });
}
modeNew.addEventListener('click', () => switchBgm('new'));
modeOld.addEventListener('click', () => switchBgm('old'));

document.querySelectorAll('.pill[data-vol]').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.pill[data-vol]').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    bgmVol = Number(btn.dataset.vol);
    bgm.volume = bgmVol;
  });
});

const cards = {};
function playSfx(key, mode) {
  const audio = new Audio(urls.sfx[key][mode]);
  audio.volume = gameMixChk.checked ? DATA.sfx[key].vol : 0.92;
  audio.play();
  const card = cards[key];
  if (card) {
    card.classList.add('playing');
    clearTimeout(card._t);
    card._t = setTimeout(() => card.classList.remove('playing'), 500);
  }
}

function playSay(name) {
  if (!sayChk.checked || !urls.say[name]) return;
  const a = new Audio(urls.say[name]);
  a.volume = 0.94;
  a.play();
}

const SAY_LABELS = [
  ['look', '看牌'],
  ['call', '跟注'],
  ['raise', '加注'],
  ['fold', '弃牌'],
  ['compare', '比牌'],
  ['timeout', '超时弃牌'],
  ['all', '全场比牌'],
  ['yes', '同意'],
  ['no', '不同意'],
  ['cancel', '取消比牌'],
];
const sayBar = document.getElementById('sayBar');
for (const [k, label] of SAY_LABELS) {
  if (!urls.say[k]) continue;
  const b = document.createElement('button');
  b.className = 'btn-ghost';
  b.textContent = `播报：${label}`;
  b.addEventListener('click', () => {
    const a = new Audio(urls.say[k]);
    a.volume = 0.94;
    a.play();
  });
  sayBar.appendChild(b);
}

const grid = document.getElementById('sfxGrid');
for (const [key, info] of Object.entries(DATA.sfx)) {
  const el = document.createElement('div');
  el.className = 'sfx-card';
  el.innerHTML = `
    <div class="sfx-top">
      <span class="sfx-name">${info.label}</span>
      <span class="sfx-key">${key} · ${Math.round(info.vol * 100)}%</span>
    </div>
    <div class="sfx-desc">${info.desc}</div>
    <div class="sfx-note">新版：${info.note}</div>
    <div class="sfx-btns">
      <button class="btn-new">▶ 新版</button>
      <button class="btn-old">原版</button>
    </div>
  `;
  el.querySelector('.btn-new').addEventListener('click', () => playSfx(key, 'new'));
  el.querySelector('.btn-old').addEventListener('click', () => playSfx(key, 'old'));
  grid.appendChild(el);
  cards[key] = el;
}

function dealThree(mode) {
  [0, 435, 870].forEach(ms => setTimeout(() => playSfx('deal', mode), ms));
}
document.getElementById('deal3New').addEventListener('click', () => dealThree('new'));
document.getElementById('deal3Old').addEventListener('click', () => dealThree('old'));

// Simulated full hand playback
let simTimers = [];
let simRunning = false;
function stopSim() {
  simTimers.forEach(clearTimeout);
  simTimers = [];
  simRunning = false;
  simBtn.classList.remove('running');
  simBtn.textContent = '▶ 模拟一局连播';
  simStatus.classList.remove('show');
}

simBtn.addEventListener('click', () => {
  if (simRunning) return stopSim();
  simRunning = true;
  simBtn.classList.add('running');
  simBtn.textContent = '■ 停止连播';
  simStatus.classList.add('show');
  if (bgm.paused) {
    bgm.volume = bgmVol;
    bgm.play().then(updateBgmUI);
  }
  const m = bgmMode;
  const label = m === 'new' ? '新版 V2' : '原版 MP3';
  const seq = [
    [0,    `[${label}] 开局发牌（第 1 圈）`, () => playSfx('deal', m)],
    [435,  `[${label}] 开局发牌（第 2 圈）`, () => playSfx('deal', m)],
    [870,  `[${label}] 开局发牌（第 3 圈）`, () => playSfx('deal', m)],
    [1750, `[${label}] 轮到本人行动`,         () => playSfx('turn', m)],
    [2650, `[${label}] 玩家「看牌」（含播报）`, () => { playSfx('tap', m); setTimeout(() => { playSay('look'); playSfx('look', m); }, 110); }],
    [3900, `[${label}] 玩家「跟注」（含播报）`, () => { playSfx('tap', m); setTimeout(() => { playSay('call'); setTimeout(() => playSfx('call', m), 580); }, 110); }],
    [5400, `[${label}] 对手「加注」（含播报）`, () => { playSay('raise'); setTimeout(() => playSfx('raise', m), 580); }],
    [7050, `[${label}] 倒计时最后 5 秒提醒`,  () => playSfx('clock', m)],
    [8300, `[${label}] 发起「比牌」（含播报）`, () => { playSay('compare'); playSfx('challenge', m); }],
    [9750, `[${label}] 双方亮牌对决！`,       () => playSfx('duel', m)],
    [11050,`[${label}] 赢得底池 · 庆祝！`,    () => playSfx('win', m)],
    [13000,`[${label}] 首轮闷牌触发喜钱！`,   () => playSfx('bonus', m)],
    [14950,`[${label}] 另一位玩家「弃牌」（含播报）`, () => { playSay('fold'); playSfx('fold', m); }],
    [16400,`演示结束`,                        () => stopSim()],
  ];
  for (const [at, text, fn] of seq) {
    simTimers.push(setTimeout(() => {
      simStatus.textContent = text;
      fn();
    }, at));
  }
});
</script>
</body>
</html>
"""

final_html = HTML.replace("__PAYLOAD__", json.dumps(payload, ensure_ascii=False))
OUT_HTML.write_text(final_html, encoding="utf-8")
size_mb = OUT_HTML.stat().st_size / (1024 * 1024)
print(f"Built {OUT_HTML} ({size_mb:.2f} MB)")
