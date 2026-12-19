#!/usr/bin/env python3
"""Generate redesigned Mandarin card-game voice packs via edge-tts + broadcast mastering."""
import asyncio
import math
import os
import shutil
import struct
import subprocess
import tempfile
import wave
from pathlib import Path
import edge_tts

ROOT = Path(__file__).resolve().parents[1]
LAME = "/opt/homebrew/bin/lame"
SR = 44100

# Text, file slug, xiaoyi (rate, pitch), yunxi (rate, pitch)
LINES = [
    ("look",    "看牌！",     ("+8%",  "+4Hz"), ("+8%",  "+3Hz")),
    ("call",    "跟注！",     ("+10%", "+2Hz"), ("+10%", "+2Hz")),
    ("raise",   "加注！",     ("+8%",  "+6Hz"), ("+8%",  "+5Hz")),
    ("fold",    "弃牌。",     ("+0%",  "-4Hz"), ("+0%",  "-3Hz")),
    ("compare", "比牌！",     ("+6%",  "+5Hz"), ("+6%",  "+4Hz")),
    ("all",     "全场比牌！", ("+8%",  "+5Hz"), ("+8%",  "+4Hz")),
    ("yes",     "同意！",     ("+10%", "+4Hz"), ("+10%", "+3Hz")),
    ("no",      "不同意。",   ("+4%",  "-2Hz"), ("+4%",  "-2Hz")),
    ("cancel",  "取消比牌。", ("+6%",  "+0Hz"), ("+6%",  "+0Hz")),
    ("timeout", "超时弃牌。", ("+8%",  "+1Hz"), ("+8%",  "+1Hz")),
]

VOICES = [
    ("voice-xiaoyi", "zh-CN-XiaoyiNeural", 2),
    ("voice-yunxi",  "zh-CN-YunxiNeural",  3),
]

class Biquad:
    def __init__(self, b0, b1, b2, a1, a2):
        self.b0, self.b1, self.b2, self.a1, self.a2 = b0, b1, b2, a1, a2
        self.x1 = self.x2 = self.y1 = self.y2 = 0.0
    def tick(self, x):
        y = self.b0 * x + self.b1 * self.x1 + self.b2 * self.x2 - self.a1 * self.y1 - self.a2 * self.y2
        self.x2 = self.x1; self.x1 = x; self.y2 = self.y1; self.y1 = y
        return y

def highpass(freq, q=0.7071):
    w = 2 * math.pi * freq / SR
    a = math.sin(w) / (2 * q)
    c = math.cos(w)
    a0 = 1 + a
    return Biquad(((1 + c) / 2) / a0, -(1 + c) / a0, ((1 + c) / 2) / a0, (-2 * c) / a0, (1 - a) / a0)

def peaking(freq, q, gain_db):
    A = 10 ** (gain_db / 40.0)
    w = 2 * math.pi * freq / SR
    a = math.sin(w) / (2 * q)
    c = math.cos(w)
    a0 = 1 + a / A
    return Biquad((1 + a * A) / a0, (-2 * c) / a0, (1 - a * A) / a0, (-2 * c) / a0, (1 - a / A) / a0)

def master_voice(raw_mp3: Path, out_mp3: Path, tmp_dir: Path):
    wav_in = tmp_dir / (out_mp3.stem + ".in.wav")
    wav_out = tmp_dir / (out_mp3.stem + ".out.wav")
    subprocess.run(["afconvert", "-f", "WAVE", "-d", "LEI16@44100", "-c", "1", str(raw_mp3), str(wav_in)], check=True)
    with wave.open(str(wav_in), "rb") as w:
        raw = w.readframes(w.getnframes())
    s = [v / 32768.0 for v in struct.unpack("<" + "h" * (len(raw) // 2), raw)]

    # Trim dead leading/trailing silence (threshold ~ -38 dBFS)
    thr = 10 ** (-38.0 / 20.0)
    first = next((i for i, x in enumerate(s) if abs(x) > thr), 0)
    last = next((i for i in range(len(s) - 1, -1, -1) if abs(s[i]) > thr), len(s) - 1)
    pad_head = int(0.018 * SR)
    pad_tail = int(0.075 * SR)
    s = s[max(0, first - pad_head):min(len(s), last + pad_tail)]

    # Broadcast polish: HPF 105Hz + warmth 260Hz + crisp presence 3.2kHz + gentle air dip 7.2kHz
    filters = [
        highpass(105),
        peaking(260, 1.0, 1.2),
        peaking(3200, 1.1, 2.0),
        peaking(7400, 1.4, -1.2),
    ]
    proc = []
    for x in s:
        v = x
        for f in filters:
            v = f.tick(v)
        # Soft gentle broadcast glue saturation
        proc.append(math.tanh(v * 1.35) / 1.35)

    # Normalize RMS slightly toward -15.5 dBFS capped at -1.2 dBFS peak
    rms = math.sqrt(sum(v * v for v in proc) / max(1, len(proc)))
    gain = (10 ** (-15.0 / 20.0)) / max(rms, 1e-6)
    peak = max(abs(v * gain) for v in proc) if proc else 0
    ceil = 10 ** (-1.2 / 20.0)
    if peak > ceil:
        gain *= ceil / peak
    proc = [v * gain for v in proc]

    # Tiny fade in/out to avoid any clicks
    fi = min(len(proc) // 6, int(0.006 * SR))
    fo = min(len(proc) // 4, int(0.028 * SR))
    for i in range(fi):
        proc[i] *= i / max(1, fi)
    for i in range(fo):
        proc[len(proc) - fo + i] *= (1.0 - i / max(1, fo)) ** 1.5

    ints = [max(-32767, min(32767, int(round(v * 32767.0)))) for v in proc]
    with wave.open(str(wav_out), "wb") as o:
        o.setnchannels(1)
        o.setsampwidth(2)
        o.setframerate(SR)
        o.writeframes(struct.pack("<" + "h" * len(ints), *ints))

    subprocess.run([LAME, "--silent", "-m", "m", "-b", "96", "-q", "2", str(wav_out), str(out_mp3)], check=True)
    b = out_mp3.read_bytes()
    assert len(b) > 1024 and b[0] == 0xFF and (b[1] & 0xFE) == 0xFA, (out_mp3, b[:4].hex())
    return len(proc) / SR, len(b)

async def main():
    tmp = Path(tempfile.mkdtemp(prefix="zjh_voices_"))
    try:
        for folder, voice_name, idx in VOICES:
            out_dir = ROOT / folder
            out_dir.mkdir(parents=True, exist_ok=True)
            for slug, text, *opts in LINES:
                rate, pitch = opts[idx - 2]
                raw = tmp / f"{folder}-{slug}.mp3"
                comm = edge_tts.Communicate(text, voice_name, rate=rate, pitch=pitch)
                await comm.save(str(raw))
                dur, size = master_voice(raw, out_dir / f"say-{slug}.mp3", tmp)
                print(f"{folder}/say-{slug:7s}.mp3  text={text:6s}  dur={dur:.2f}s  size={size}B")
    finally:
        shutil.rmtree(tmp, ignore_errors=True)

if __name__ == "__main__":
    asyncio.run(main())
