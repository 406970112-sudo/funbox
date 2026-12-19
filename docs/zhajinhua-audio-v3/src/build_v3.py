#!/usr/bin/env python3
"""Build V3 showcase MP3s (female & male voices), A/B preview HTML, and pure-MP3 ZIP."""
import base64
import json
import shutil
import struct
import subprocess
import tempfile
import wave
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
V3 = Path(__file__).resolve().parents[1]
V2 = ROOT / "docs" / "zhajinhua-audio-v2"
OLD = ROOT / "frontend" / "assets" / "three-card"
LAME = "/opt/homebrew/bin/lame"
SR = 44100

def load_wav(path: Path):
    with wave.open(str(path), "rb") as w:
        assert w.getframerate() == SR and w.getsampwidth() == 2
        ch = w.getnchannels()
        raw = w.readframes(w.getnframes())
    vals = struct.unpack("<" + "h" * (len(raw) // 2), raw)
    if ch == 1:
        f = [v / 32768.0 for v in vals]
        return f, list(f)
    return [v / 32768.0 for v in vals[0::2]], [v / 32768.0 for v in vals[1::2]]

def decode_mp3(mp3_path: Path, tmp: Path, tag: str):
    wav = tmp / f"{tag}.wav"
    subprocess.run(["afconvert", "-f", "WAVE", "-d", "LEI16@44100", str(mp3_path), str(wav)], check=True)
    return load_wav(wav)

def build_showcase(voice_dir: Path, out_mp3: Path, tmp: Path):
    bgmL, bgmR = load_wav(V3 / "audio" / "teahouse.wav")
    sfx_names = ["deal", "turn", "tap", "look", "call", "raise", "clock", "challenge", "duel", "pot", "win", "bonus", "fold"]
    sfx_cache = {n: load_wav(V3 / "audio" / f"{n}.wav") for n in sfx_names}
    say_names = ["look", "call", "raise", "fold", "compare", "all", "yes", "no", "cancel", "timeout"]
    say_cache = {n: decode_mp3(voice_dir / f"say-{n}.mp3", tmp, f"{voice_dir.name}-{n}") for n in say_names}

    total_sec = 34.0
    N = int(total_sec * SR)

    sfx_events = [
        (3.80,  "deal",      0.56),
        (4.24,  "deal",      0.56),
        (4.68,  "deal",      0.56),
        (5.90,  "turn",      0.72),
        (7.10,  "tap",       0.58),
        (7.24,  "look",      0.58),
        (8.90,  "tap",       0.58),
        (9.60,  "call",      0.86),  # chip landing after voice
        (11.35, "raise",     0.86),  # chip landing after voice
        (12.90, "fold",      0.56),
        (14.40, "clock",     0.80),
        (15.80, "challenge", 0.66),
        (17.35, "duel",      0.86),
        (18.85, "pot",       0.80),
        (20.45, "win",       0.82),
        (23.15, "bonus",     0.82),
    ]
    say_events = [
        (7.20,  "look",    0.98),
        (9.02,  "call",    0.98),
        (10.77, "raise",   0.98),
        (12.84, "fold",    0.98),
        (15.74, "compare", 0.98),
        (25.60, "all",     0.96),
        (27.05, "yes",     0.96),
        (28.05, "no",      0.96),
        (29.25, "cancel",  0.96),
        (30.75, "timeout", 0.96),
    ]

    bgm_env = [0.56] * N
    for t, name, _ in sfx_events:
        sl, _ = sfx_cache[name]
        s0 = max(0, int((t - 0.12) * SR))
        s1 = min(N, int(t * SR) + len(sl) + int(0.22 * SR))
        for i in range(s0, s1):
            bgm_env[i] = min(bgm_env[i], 0.32)
    for t, name, _ in say_events:
        vl, _ = say_cache[name]
        s0 = max(0, int((t - 0.16) * SR))
        s1 = min(N, int(t * SR) + len(vl) + int(0.26 * SR))
        for i in range(s0, s1):
            bgm_env[i] = min(bgm_env[i], 0.16)

    outL = [0.0] * N
    outR = [0.0] * N
    sm = 0.0
    a = 1.0 / (0.042 * SR)
    for i in range(N):
        sm += (bgm_env[i] - sm) * a
        g = sm
        if i < int(0.22 * SR):
            g *= i / (0.22 * SR)
        elif i > N - int(1.6 * SR):
            g *= max(0.0, (N - i) / (1.6 * SR))
        outL[i] = bgmL[i % len(bgmL)] * g
        outR[i] = bgmR[i % len(bgmR)] * g

    def mix(events, cache):
        for t, name, gain in events:
            cl, cr = cache[name]
            off = int(t * SR)
            for k in range(len(cl)):
                j = off + k
                if j >= N:
                    break
                outL[j] += cl[k] * gain
                outR[j] += cr[k] * gain

    mix(sfx_events, sfx_cache)
    mix(say_events, say_cache)

    pk = max(max(abs(x) for x in outL), max(abs(x) for x in outR), 1e-6)
    ceil = 10 ** (-1.0 / 20.0)
    if pk > ceil:
        tr = ceil / pk
        outL = [x * tr for x in outL]
        outR = [x * tr for x in outR]

    inter = []
    for i in range(N):
        inter.append(max(-32767, min(32767, int(round(outL[i] * 32767.0)))))
        inter.append(max(-32767, min(32767, int(round(outR[i] * 32767.0)))))

    dw = tmp / f"showcase-{voice_dir.name}.wav"
    with wave.open(str(dw), "wb") as o:
        o.setnchannels(2)
        o.setsampwidth(2)
        o.setframerate(SR)
        o.writeframes(struct.pack("<" + "h" * len(inter), *inter))

    subprocess.run([LAME, "--silent", "-m", "j", "-b", "128", "-q", "2", str(dw), str(out_mp3)], check=True)
    b = out_mp3.read_bytes()
    assert b[0] == 0xFF and (b[1] & 0xFE) == 0xFA
    print(f"Showcase OK: {out_mp3.name} ({len(b)/1024:.0f} KB, {total_sec:.1f}s)")

def b64(p: Path) -> str:
    return base64.b64encode(p.read_bytes()).decode("ascii")

ITEMS = [
    ("tap", "按钮点击", "点按操作按钮与切换设置", 0.36, "柔和木质感轻叩"),
    ("deal", "发牌", "开局三圈顺时针发牌", 0.32, "真实纸牌弹出与蓝呢滑行"),
    ("look", "看牌", "掀开牌角偷看手牌", 0.27, "细腻亚麻纸牌弯折声"),
    ("fold", "弃牌", "收牌扣桌/超时弃牌", 0.26, "顺滑甩牌落地闷响"),
    ("call", "跟注", "蓝筹码落入底池", 0.50, "两枚陶土筹码真实叠落"),
    ("raise", "加注", "红筹码成叠推入底池", 0.50, "丝绒推筹 + 多枚错落撞击"),
    ("pot", "收底池", "局末筹码飞向赢家", 0.60, "大把筹码扫池倾泻"),
    ("turn", "轮到我", "回合切换到本人操作", 0.49, "温暖电颤琴 + 卡林巴五度轻音"),
    ("clock", "5秒提醒", "倒计时剩5秒触发一次", 0.52, "精致怀表滴答 + 柔和钢片琴"),
    ("challenge", "发起比牌", "选择对手发起比牌", 0.31, "筹码推进 + 定音鼓 + 悬疑和弦"),
    ("duel", "亮牌对决", "双方亮牌揭晓胜负", 0.60, "双牌利落翻桌 + 紧实鼓点"),
    ("win", "赢下底池", "本人赢得或平分底池", 0.48, "筹码雨 + 古筝五声 + Dmaj9"),
    ("bonus", "喜钱奖励", "首轮闷牌后顺金/豹子", 0.60, "明亮钢片琴 + 古筝高频华彩"),
]

SAY_META = [
    ("look", "看牌"),
    ("call", "跟注"),
    ("raise", "加注"),
    ("fold", "弃牌"),
    ("compare", "比牌"),
    ("all", "全场比牌"),
    ("yes", "同意"),
    ("no", "不同意"),
    ("cancel", "取消比牌"),
    ("timeout", "超时弃牌"),
]

def build_html():
    payload = {
        "bgm": {
            "v3":  {"name": "新版 V3 · 欢乐斗地主风（136 BPM · 70.6s）", "data": b64(V3 / "audio" / "teahouse.mp3")},
            "v2":  {"name": "上一版 V2 · 轻爵士茶桌（112 BPM · 68.6s）", "data": b64(V2 / "audio" / "teahouse.mp3")},
            "old": {"name": "原版 · 老友茶桌（MP3 · 65.5s）", "data": b64(OLD / "teahouse.mp3")},
            "volume": 0.31,
        },
        "sfx": {},
        "voices": {"xiaoyi": {}, "yunxi": {}, "old": {}},
    }
    for key, label, desc, vol, note in ITEMS:
        payload["sfx"][key] = {
            "label": label, "desc": desc, "vol": vol, "note": note,
            "new": b64(V3 / "audio" / f"{key}.mp3"),
            "old": b64(OLD / f"{key}.mp3"),
        }
    for slug, _ in SAY_META:
        payload["voices"]["xiaoyi"][slug] = b64(V3 / "voice-xiaoyi" / f"say-{slug}.mp3")
        payload["voices"]["yunxi"][slug]  = b64(V3 / "voice-yunxi" / f"say-{slug}.mp3")
        payload["voices"]["old"][slug]    = b64(OLD / f"say-{slug}.mp3")

    html = r"""<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>炸金花 · V3 欢快配乐 + 重制人声 + 音效试听台</title>
<style>
  :root { --bg: #0b1930; --card: rgba(255,255,255,0.085); --bd: rgba(255,255,255,0.14); --gold: #f6c96b; --text: #f3f7ff; --muted: rgba(226,236,255,0.7); --green: #4ade80; }
  * { box-sizing: border-box; }
  body {
    margin: 0; min-height: 100vh; color: var(--text);
    font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
    background: radial-gradient(circle at 50% 8%, rgba(56,130,235,0.44), transparent 55%), radial-gradient(circle at 50% 90%, rgba(16,48,102,0.85), transparent 65%), var(--bg);
    padding: 26px 18px 60px;
  }
  .wrap { max-width: 980px; margin: 0 auto; }
  h1 { margin: 0; font-size: 24px; display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
  .badge { font-size: 12px; font-weight: 700; color: #241902; background: linear-gradient(135deg,#fde68a,#f5b947); padding: 3px 10px; border-radius: 999px; }
  .sub { margin: 6px 0 18px; color: var(--muted); font-size: 13.5px; line-height: 1.5; }
  .panel { background: var(--card); border: 1px solid var(--bd); border-radius: 18px; padding: 18px 20px; margin-bottom: 16px; box-shadow: 0 16px 38px rgba(0,0,0,0.28); }
  .row { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; }
  .title { font-size: 16.5px; font-weight: 700; }
  .meta { font-size: 12.5px; color: var(--muted); margin-top: 3px; }
  .seg { display: inline-flex; background: rgba(0,0,0,0.3); border: 1px solid rgba(255,255,255,0.12); border-radius: 10px; padding: 3px; gap: 3px; flex-wrap: wrap; }
  .seg button { border: 0; background: transparent; color: var(--muted); font-size: 12.5px; padding: 6px 12px; border-radius: 7px; cursor: pointer; font-weight: 600; }
  .seg button.active { background: linear-gradient(135deg,#f8d27d,#e7a93a); color: #201603; }
  .controls { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; margin-top: 14px; }
  .btn-primary { border: 0; background: linear-gradient(135deg,#fde68a,#f2b441); color: #1e1502; font-weight: 700; font-size: 14px; padding: 10px 18px; border-radius: 12px; cursor: pointer; min-width: 112px; }
  .btn-ghost { border: 1px solid rgba(255,255,255,0.2); background: rgba(255,255,255,0.08); color: var(--text); font-size: 13px; font-weight: 600; padding: 9px 14px; border-radius: 11px; cursor: pointer; }
  .btn-ghost.running { border-color: var(--green); background: rgba(74,222,128,0.18); color: #dcfce7; }
  .progress { flex: 1; min-width: 190px; display: flex; align-items: center; gap: 10px; }
  input[type="range"] { flex: 1; accent-color: var(--gold); }
  .time { font-variant-numeric: tabular-nums; font-size: 12.5px; color: var(--muted); min-width: 82px; text-align: right; }
  .opts { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; margin-top: 12px; padding-top: 12px; border-top: 1px solid rgba(255,255,255,0.1); font-size: 12.5px; color: var(--muted); }
  .chips { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
  .pill { border: 1px solid rgba(255,255,255,0.16); background: rgba(0,0,0,0.2); color: var(--muted); border-radius: 999px; padding: 4px 10px; font-size: 12px; cursor: pointer; }
  .pill.active { border-color: var(--gold); color: var(--gold); background: rgba(246,201,107,0.18); }
  .sim-status { display: none; margin-top: 12px; padding: 8px 12px; border-radius: 10px; background: rgba(246,201,107,0.14); border: 1px solid rgba(246,201,107,0.32); color: #fef3c7; font-size: 13px; }
  .sim-status.show { display: block; }
  .say-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(176px, 1fr)); gap: 9px; margin-top: 12px; }
  .say-card { background: rgba(9,22,44,0.55); border: 1px solid rgba(255,255,255,0.11); border-radius: 12px; padding: 10px; }
  .say-card .lbl { font-weight: 700; font-size: 14px; margin-bottom: 7px; }
  .say-card .btns { display: flex; gap: 5px; }
  .say-card button { flex: 1; border-radius: 7px; padding: 5px 4px; font-size: 11.5px; font-weight: 600; cursor: pointer; border: 1px solid rgba(255,255,255,0.15); background: rgba(255,255,255,0.08); color: var(--text); }
  .say-card button.main { background: linear-gradient(135deg,#f8d27d,#e7a93a); color: #1f1603; border: 0; }
  .sfx-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 11px; margin-top: 12px; }
  .sfx-card { background: rgba(9,22,44,0.55); border: 1px solid rgba(255,255,255,0.11); border-radius: 13px; padding: 13px; display: flex; flex-direction: column; gap: 6px; }
  .sfx-card.playing { border-color: var(--gold); background: rgba(246,201,107,0.12); }
  .sfx-top { display: flex; justify-content: space-between; align-items: baseline; }
  .sfx-name { font-weight: 700; font-size: 14.5px; }
  .sfx-key { font-family: ui-monospace, monospace; font-size: 11px; color: var(--muted); }
  .sfx-desc { font-size: 12px; color: var(--muted); }
  .sfx-note { font-size: 12px; color: #dbeafe; }
  .sfx-btns { display: flex; gap: 7px; margin-top: auto; padding-top: 4px; }
  .sfx-btns button { flex: 1; padding: 7px; border-radius: 8px; border: 0; font-size: 12.5px; font-weight: 650; cursor: pointer; }
  .btn-new { background: linear-gradient(135deg,#f8d27d,#e7a93a); color: #1f1603; }
  .btn-old { background: rgba(255,255,255,0.09); border: 1px solid rgba(255,255,255,0.16) !important; color: var(--text); }
  label.check { display: inline-flex; align-items: center; gap: 5px; color: var(--text); cursor: pointer; }
</style>
</head>
<body>
<div class="wrap">
  <h1>炸金花 · 音频全面重制试听台 <span class="badge">V3 欢快版 · 纯 MP3</span></h1>
  <p class="sub">参考欢乐斗地主轻松欢快节奏全新原创（D 大调 · 136 BPM · 70.6s 无缝循环），并重制两套高表现力普通话人声（元气女声 / 阳光男声）+ 13 条牌桌音效。</p>

  <section class="panel">
    <div class="row">
      <div>
        <div class="title" id="bgmTitle">新版 V3 · 欢乐斗地主风（136 BPM · 70.6s）</div>
        <div class="meta">单簧管 · 班卓琴 · 拨弦提琴 · 明亮钢琴 · 弱音小号 · 钢片琴 · 木琴 · 古筝 · 拍手与铃鼓</div>
      </div>
      <div class="seg">
        <button data-bgm="v3" class="active">V3 欢快版</button>
        <button data-bgm="v2">V2 轻爵士</button>
        <button data-bgm="old">原版 MP3</button>
      </div>
    </div>
    <div class="controls">
      <button class="btn-primary" id="playBtn">▶ 播放配乐</button>
      <div class="progress">
        <input type="range" id="seekBar" min="0" max="100" step="0.05" value="0" />
        <span class="time" id="timeLabel">0:00 / 1:11</span>
      </div>
      <button class="btn-ghost" id="simBtn">▶ 模拟一局连播</button>
    </div>
    <div class="opts">
      <div class="chips">
        <span>配乐音量：</span>
        <button class="pill active" data-vol="0.31">牌桌默认 31%</button>
        <button class="pill" data-vol="0.65">放大细听 65%</button>
        <button class="pill" data-vol="0.05">语音旁听 5%</button>
        <button class="pill" data-vol="0.015">说话中 1.5%</button>
      </div>
      <div class="chips">
        <span>连播人声：</span>
        <button class="pill active" data-voice="xiaoyi">元气女声</button>
        <button class="pill" data-voice="yunxi">阳光男声</button>
        <button class="pill" data-voice="old">原版女声</button>
        <label class="check"><input type="checkbox" id="loopChk" checked /> 循环</label>
        <label class="check"><input type="checkbox" id="gameMixChk" checked /> 实际音量</label>
      </div>
    </div>
    <div class="sim-status" id="simStatus"></div>
  </section>

  <section class="panel">
    <div class="row">
      <div class="title">10 条操作人声播报对比</div>
      <span class="meta">主推：元气女声（小伊） · 备选：阳光男声（云希） · 原版：Kokoro 女声</span>
    </div>
    <div class="say-grid" id="sayGrid"></div>
  </section>

  <section class="panel">
    <div class="row">
      <div class="title">13 条操作与牌桌音效（D 大调，与配乐同调）</div>
      <div class="chips">
        <button class="pill" id="deal3New">连播三圈发牌（新版）</button>
        <button class="pill" id="deal3Old">连播三圈发牌（原版）</button>
      </div>
    </div>
    <div class="sfx-grid" id="sfxGrid"></div>
  </section>
</div>
<script>
const DATA = __PAYLOAD__;
const SAY_META = __SAY_META__;
const toURL = (b64) => {
  const bin = atob(b64);
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  return URL.createObjectURL(new Blob([arr], { type: 'audio/mpeg' }));
};
const urls = {
  bgm: { v3: toURL(DATA.bgm.v3.data), v2: toURL(DATA.bgm.v2.data), old: toURL(DATA.bgm.old.data) },
  sfx: {}, voices: { xiaoyi: {}, yunxi: {}, old: {} }
};
for (const [k, v] of Object.entries(DATA.sfx)) urls.sfx[k] = { new: toURL(v.new), old: toURL(v.old) };
for (const [vk, dict] of Object.entries(DATA.voices)) for (const [sk, b] of Object.entries(dict)) urls.voices[vk][sk] = toURL(b);

let bgmMode = 'v3', voiceMode = 'xiaoyi', bgmVol = DATA.bgm.volume;
const bgm = new Audio(urls.bgm.v3); bgm.loop = true; bgm.volume = bgmVol;
const playBtn = document.getElementById('playBtn');
const seekBar = document.getElementById('seekBar');
const timeLabel = document.getElementById('timeLabel');
const bgmTitle = document.getElementById('bgmTitle');
const loopChk = document.getElementById('loopChk');
const gameMixChk = document.getElementById('gameMixChk');
const simBtn = document.getElementById('simBtn');
const simStatus = document.getElementById('simStatus');

const fmt = s => !isFinite(s) ? '0:00' : `${Math.floor(s/60)}:${String(Math.floor(s%60)).padStart(2,'0')}`;
const syncUI = () => {
  playBtn.textContent = bgm.paused ? '▶ 播放配乐' : '⏸ 暂停配乐';
  timeLabel.textContent = `${fmt(bgm.currentTime)} / ${fmt(bgm.duration||0)}`;
  if (bgm.duration) { seekBar.max = bgm.duration; seekBar.value = bgm.currentTime; }
};
bgm.addEventListener('timeupdate', syncUI);
bgm.addEventListener('loadedmetadata', syncUI);
playBtn.addEventListener('click', () => bgm.paused ? bgm.play().then(syncUI) : (bgm.pause(), syncUI()));
seekBar.addEventListener('input', () => { bgm.currentTime = Number(seekBar.value); syncUI(); });
loopChk.addEventListener('change', () => bgm.loop = loopChk.checked);

document.querySelectorAll('[data-bgm]').forEach(btn => btn.addEventListener('click', () => {
  const m = btn.dataset.bgm; if (m === bgmMode) return;
  document.querySelectorAll('[data-bgm]').forEach(b => b.classList.toggle('active', b === btn));
  const was = !bgm.paused, ratio = bgm.duration ? bgm.currentTime / bgm.duration : 0;
  bgmMode = m; bgm.src = urls.bgm[m]; bgm.volume = bgmVol; bgmTitle.textContent = DATA.bgm[m].name;
  bgm.addEventListener('loadedmetadata', () => { bgm.currentTime = Math.min(bgm.duration * ratio, Math.max(0, bgm.duration - 0.1)); if (was) bgm.play().then(syncUI); syncUI(); }, { once: true });
}));

document.querySelectorAll('[data-vol]').forEach(btn => btn.addEventListener('click', () => {
  document.querySelectorAll('[data-vol]').forEach(b => b.classList.toggle('active', b === btn));
  bgmVol = Number(btn.dataset.vol); bgm.volume = bgmVol;
}));

document.querySelectorAll('[data-voice]').forEach(btn => btn.addEventListener('click', () => {
  document.querySelectorAll('[data-voice]').forEach(b => b.classList.toggle('active', b === btn));
  voiceMode = btn.dataset.voice;
}));

const playVoice = (slug, mode = voiceMode) => { const a = new Audio(urls.voices[mode][slug]); a.volume = 0.96; a.play(); };
const sayGrid = document.getElementById('sayGrid');
for (const [slug, label] of SAY_META) {
  const el = document.createElement('div'); el.className = 'say-card';
  el.innerHTML = `<div class="lbl">${label}</div><div class="btns"><button class="main">女声</button><button class="boy">男声</button><button class="old">原版</button></div>`;
  el.querySelector('.main').onclick = () => playVoice(slug, 'xiaoyi');
  el.querySelector('.boy').onclick = () => playVoice(slug, 'yunxi');
  el.querySelector('.old').onclick = () => playVoice(slug, 'old');
  sayGrid.appendChild(el);
}

const cards = {};
const playSfx = (key, mode) => {
  const a = new Audio(urls.sfx[key][mode]);
  a.volume = gameMixChk.checked ? DATA.sfx[key].vol : 0.92;
  a.play();
  const c = cards[key];
  if (c) { c.classList.add('playing'); clearTimeout(c._t); c._t = setTimeout(() => c.classList.remove('playing'), 480); }
};
const sfxGrid = document.getElementById('sfxGrid');
for (const [k, info] of Object.entries(DATA.sfx)) {
  const el = document.createElement('div'); el.className = 'sfx-card';
  el.innerHTML = `<div class="sfx-top"><span class="sfx-name">${info.label}</span><span class="sfx-key">${k} · ${Math.round(info.vol*100)}%</span></div>
    <div class="sfx-desc">${info.desc}</div><div class="sfx-note">新版：${info.note}</div>
    <div class="sfx-btns"><button class="btn-new">▶ 新版</button><button class="btn-old">原版</button></div>`;
  el.querySelector('.btn-new').onclick = () => playSfx(k, 'new');
  el.querySelector('.btn-old').onclick = () => playSfx(k, 'old');
  sfxGrid.appendChild(el); cards[k] = el;
}
document.getElementById('deal3New').onclick = () => [0,435,870].forEach(ms => setTimeout(() => playSfx('deal','new'), ms));
document.getElementById('deal3Old').onclick = () => [0,435,870].forEach(ms => setTimeout(() => playSfx('deal','old'), ms));

let timers = [], running = false;
const stopSim = () => { timers.forEach(clearTimeout); timers = []; running = false; simBtn.classList.remove('running'); simBtn.textContent = '▶ 模拟一局连播'; simStatus.classList.remove('show'); };
simBtn.onclick = () => {
  if (running) return stopSim();
  running = true; simBtn.classList.add('running'); simBtn.textContent = '■ 停止连播'; simStatus.classList.add('show');
  if (bgm.paused) bgm.play().then(syncUI);
  const sm = bgmMode === 'old' ? 'old' : 'new';
  const vl = voiceMode === 'xiaoyi' ? '元气女声' : voiceMode === 'yunxi' ? '阳光男声' : '原版女声';
  const seq = [
    [0,    `开局发牌（第 1 圈）`, () => playSfx('deal', sm)],
    [435,  `开局发牌（第 2 圈）`, () => playSfx('deal', sm)],
    [870,  `开局发牌（第 3 圈）`, () => playSfx('deal', sm)],
    [1750, `轮到我行动`, () => playSfx('turn', sm)],
    [2750, `看牌！（${vl} + 音效）`, () => { playSfx('tap', sm); setTimeout(() => { playVoice('look'); playSfx('look', sm); }, 110); }],
    [4000, `跟注！（${vl} + 落筹）`, () => { playSfx('tap', sm); setTimeout(() => { playVoice('call'); setTimeout(() => playSfx('call', sm), 580); }, 110); }],
    [5550, `加注！（${vl} + 落筹）`, () => { playVoice('raise'); setTimeout(() => playSfx('raise', sm), 580); }],
    [7150, `倒计时 5 秒提醒`, () => playSfx('clock', sm)],
    [8400, `比牌！（${vl} + 音效）`, () => { playVoice('compare'); playSfx('challenge', sm); }],
    [9850, `亮牌对决！`, () => playSfx('duel', sm)],
    [11200,`收底池`, () => playSfx('pot', sm)],
    [12700,`赢下底池！`, () => playSfx('win', sm)],
    [14900,`喜钱奖励！`, () => playSfx('bonus', sm)],
    [16850,`弃牌（${vl} + 音效）`, () => { playVoice('fold'); playSfx('fold', sm); }],
    [18300,`演示结束`, () => stopSim()],
  ];
  for (const [at, text, fn] of seq) timers.push(setTimeout(() => { simStatus.textContent = text; fn(); }, at));
};
</script>
</body>
</html>
"""
    out = V3 / "preview.html"
    out.write_text(html.replace("__PAYLOAD__", json.dumps(payload, ensure_ascii=False)).replace("__SAY_META__", json.dumps(SAY_META, ensure_ascii=False)), encoding="utf-8")
    print(f"HTML OK: {out} ({out.stat().st_size/1024/1024:.2f} MB)")

def build_zip():
    out_zip = V3 / "炸金花配乐音效人声V3-试听包.zip"
    root_name = "炸金花配乐音效人声V3-MP3试听包"
    sfx_files = [
        ("teahouse.mp3",  "01-背景音乐-欢乐茶桌V3.mp3"),
        ("deal.mp3",      "02-发牌-deal.mp3"),
        ("look.mp3",      "03-看牌-look.mp3"),
        ("fold.mp3",      "04-弃牌-fold.mp3"),
        ("call.mp3",      "05-跟注-call.mp3"),
        ("raise.mp3",     "06-加注-raise.mp3"),
        ("pot.mp3",       "07-收底池-pot.mp3"),
        ("turn.mp3",      "08-轮到我-turn.mp3"),
        ("clock.mp3",     "09-五秒提醒-clock.mp3"),
        ("challenge.mp3", "10-发起比牌-challenge.mp3"),
        ("duel.mp3",      "11-亮牌对决-duel.mp3"),
        ("win.mp3",       "12-赢下底池-win.mp3"),
        ("bonus.mp3",     "13-喜钱奖励-bonus.mp3"),
        ("tap.mp3",       "14-按钮点击-tap.mp3"),
    ]
    say_files = [
        ("say-look.mp3",    "01-看牌-say-look.mp3"),
        ("say-call.mp3",    "02-跟注-say-call.mp3"),
        ("say-raise.mp3",   "03-加注-say-raise.mp3"),
        ("say-fold.mp3",    "04-弃牌-say-fold.mp3"),
        ("say-compare.mp3", "05-比牌-say-compare.mp3"),
        ("say-all.mp3",     "06-全场比牌-say-all.mp3"),
        ("say-yes.mp3",     "07-同意-say-yes.mp3"),
        ("say-no.mp3",      "08-不同意-say-no.mp3"),
        ("say-cancel.mp3",  "09-取消比牌-say-cancel.mp3"),
        ("say-timeout.mp3", "10-超时弃牌-say-timeout.mp3"),
    ]
    readme = """炸金花 · V3 欢快版背景音乐 + 操作音效 + 重制人声（通用 MP3 版）
=================================================================

全部音频均为标准 CBR 44.1kHz .mp3 格式，iPhone / Android / 微信 / 电脑均可直接播放。

推荐试听方式：
1. 手机最省事（无需解压直接发微信也能听）：
   - 「00-完整试听-欢快配乐加音效加元气女声.mp3」（约 34s，主推）
   - 「01-完整试听-欢快配乐加音效加阳光男声.mp3」（约 34s，备选）
2. 逐条听：
   - 「MP3音频/」：新版欢乐斗地主风配乐（70.6s 循环）+ 13 条 D 大调操作音效
   - 「新版人声-元气女声/」：10 条重制女声播报（zh-CN-XiaoyiNeural，活泼清脆）
   - 「备选人声-阳光男声/」：10 条重制男声播报（zh-CN-YunxiNeural，爽朗欢快）
3. 电脑端对比：双击「试听对比网页.html」，支持配乐三选一（V3欢快 / V2轻爵士 / 原版）+ 人声三选一（元气女声 / 阳光男声 / 原版女声）+ 模拟一局连播。
"""
    with zipfile.ZipFile(out_zip, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=6) as zf:
        zf.write(V3 / "炸金花V3-完整试听-元气女声.mp3", f"{root_name}/00-完整试听-欢快配乐加音效加元气女声.mp3")
        zf.write(V3 / "炸金花V3-完整试听-阳光男声.mp3", f"{root_name}/01-完整试听-欢快配乐加音效加阳光男声.mp3")
        zf.write(V3 / "preview.html", f"{root_name}/试听对比网页.html")
        zf.writestr(f"{root_name}/使用说明.txt", readme.encode("utf-8"))
        for s, d in sfx_files:
            zf.write(V3 / "audio" / s, f"{root_name}/MP3音频/{d}")
        for s, d in say_files:
            zf.write(V3 / "voice-xiaoyi" / s, f"{root_name}/新版人声-元气女声/{d}")
            zf.write(V3 / "voice-yunxi" / s,  f"{root_name}/备选人声-阳光男声/{d}")
    with zipfile.ZipFile(out_zip, "r") as zf:
        assert zf.testzip() is None
        print(f"ZIP OK: {out_zip} ({out_zip.stat().st_size/1024/1024:.2f} MB), {len(zf.namelist())} files")

def main():
    tmp = Path(tempfile.mkdtemp(prefix="zjh_v3_"))
    try:
        build_showcase(V3 / "voice-xiaoyi", V3 / "炸金花V3-完整试听-元气女声.mp3", tmp)
        build_showcase(V3 / "voice-yunxi",  V3 / "炸金花V3-完整试听-阳光男声.mp3", tmp)
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    build_html()
    build_zip()

if __name__ == "__main__":
    main()
