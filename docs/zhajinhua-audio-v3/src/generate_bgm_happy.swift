import Foundation
import AVFoundation
import AudioToolbox

struct SeededRNG {
    var state: UInt64
    mutating func next() -> Double {
        state = state &* 6364136223846793005 &+ 1442695040888963407
        return Double((state >> 11) & ((1 << 53) - 1)) / Double(1 << 53)
    }
    mutating func signed() -> Double { next() * 2.0 - 1.0 }
}

struct NoteEvent {
    let note: UInt8
    let vel: UInt8
    let start: Double
    let dur: Double
    let ch: UInt8
}

final class Biquad {
    var b0 = 1.0, b1 = 0.0, b2 = 0.0, a1 = 0.0, a2 = 0.0
    var x1L = 0.0, x2L = 0.0, y1L = 0.0, y2L = 0.0
    var x1R = 0.0, x2R = 0.0, y1R = 0.0, y2R = 0.0

    static func lowpass(sr: Double, freq: Double, q: Double = 0.7071) -> Biquad {
        let f = Biquad()
        let w = 2.0 * .pi * freq / sr, a = sin(w) / (2.0 * q), c = cos(w), a0 = 1.0 + a
        f.b0 = ((1.0 - c) * 0.5) / a0; f.b1 = (1.0 - c) / a0; f.b2 = f.b0
        f.a1 = (-2.0 * c) / a0; f.a2 = (1.0 - a) / a0
        return f
    }
    static func highpass(sr: Double, freq: Double, q: Double = 0.7071) -> Biquad {
        let f = Biquad()
        let w = 2.0 * .pi * freq / sr, a = sin(w) / (2.0 * q), c = cos(w), a0 = 1.0 + a
        f.b0 = ((1.0 + c) * 0.5) / a0; f.b1 = -(1.0 + c) / a0; f.b2 = f.b0
        f.a1 = (-2.0 * c) / a0; f.a2 = (1.0 - a) / a0
        return f
    }
    static func peaking(sr: Double, freq: Double, q: Double, gainDB: Double) -> Biquad {
        let f = Biquad(), A = pow(10.0, gainDB / 40.0)
        let w = 2.0 * .pi * freq / sr, a = sin(w) / (2.0 * q), c = cos(w), a0 = 1.0 + a / A
        f.b0 = (1.0 + a * A) / a0; f.b1 = (-2.0 * c) / a0; f.b2 = (1.0 - a * A) / a0
        f.a1 = (-2.0 * c) / a0; f.a2 = (1.0 - a / A) / a0
        return f
    }
    static func highShelf(sr: Double, freq: Double, gainDB: Double) -> Biquad {
        let f = Biquad(), A = pow(10.0, gainDB / 40.0)
        let w = 2.0 * .pi * freq / sr, c = cos(w)
        let sq = 2.0 * sqrt(A) * (sin(w) / 2.0) * sqrt(2.0)
        let a0 = (A + 1.0) - (A - 1.0) * c + sq
        f.b0 = (A * ((A + 1.0) + (A - 1.0) * c + sq)) / a0
        f.b1 = (-2.0 * A * ((A - 1.0) + (A + 1.0) * c)) / a0
        f.b2 = (A * ((A + 1.0) + (A - 1.0) * c - sq)) / a0
        f.a1 = (2.0 * ((A - 1.0) - (A + 1.0) * c)) / a0
        f.a2 = ((A + 1.0) - (A - 1.0) * c - sq) / a0
        return f
    }
    static func lowShelf(sr: Double, freq: Double, gainDB: Double) -> Biquad {
        let f = Biquad(), A = pow(10.0, gainDB / 40.0)
        let w = 2.0 * .pi * freq / sr, c = cos(w)
        let sq = 2.0 * sqrt(A) * (sin(w) / 2.0) * sqrt(2.0)
        let a0 = (A + 1.0) + (A - 1.0) * c + sq
        f.b0 = (A * ((A + 1.0) - (A - 1.0) * c + sq)) / a0
        f.b1 = (2.0 * A * ((A - 1.0) - (A + 1.0) * c)) / a0
        f.b2 = (A * ((A + 1.0) - (A - 1.0) * c - sq)) / a0
        f.a1 = (-2.0 * ((A - 1.0) + (A + 1.0) * c)) / a0
        f.a2 = ((A + 1.0) + (A - 1.0) * c - sq) / a0
        return f
    }
    @inline(__always) func process(_ l: inout Float, _ r: inout Float) {
        let xl = Double(l), xr = Double(r)
        let yl = b0 * xl + b1 * x1L + b2 * x2L - a1 * y1L - a2 * y2L
        x2L = x1L; x1L = xl; y2L = y1L; y1L = yl
        let yr = b0 * xr + b1 * x1R + b2 * x2R - a1 * y1R - a2 * y2R
        x2R = x1R; x1R = xr; y2R = y1R; y1R = yr
        l = Float(yl); r = Float(yr)
    }
}

func applyFilters(_ L: inout [Float], _ R: inout [Float], _ fs: [Biquad]) {
    for i in 0..<L.count {
        var l = L[i], r = R[i]
        for f in fs { f.process(&l, &r) }
        L[i] = l; R[i] = r
    }
}

// Crisp bright studio room reverb (tighter than lounge V2 so staccato bounce pops!)
final class Comb {
    var b: [Float]; var i = 0; var lp: Float = 0; let fb: Float; let d: Float
    init(_ n: Int, fb: Float, d: Float) { b = Array(repeating: 0, count: n); self.fb = fb; self.d = d }
    @inline(__always) func tick(_ x: Float) -> Float {
        let o = b[i]; lp = o * (1 - d) + lp * d; b[i] = x + lp * fb
        i += 1; if i >= b.count { i = 0 }; return o
    }
}
final class Allpass {
    var b: [Float]; var i = 0; let g: Float
    init(_ n: Int, g: Float = 0.5) { b = Array(repeating: 0, count: n); self.g = g }
    @inline(__always) func tick(_ x: Float) -> Float {
        let o = b[i]; let y = -x + o; b[i] = x + o * g
        i += 1; if i >= b.count { i = 0 }; return y
    }
}
func roomReverb(_ inL: [Float], _ inR: [Float], sr: Double) -> ([Float], [Float]) {
    let cL = [1051, 1187, 1277, 1361].map { Comb($0, fb: 0.66, d: 0.34) }
    let cR = [1073, 1209, 1299, 1383].map { Comb($0, fb: 0.66, d: 0.34) }
    let aL = [225, 341, 441].map { Allpass($0, g: 0.5) }
    let aR = [243, 361, 463].map { Allpass($0, g: 0.5) }
    let pd = Int(0.012 * sr)
    var pdL = Array(repeating: Float(0), count: pd), pdR = Array(repeating: Float(0), count: pd)
    var pi = 0
    let hp = Biquad.highpass(sr: sr, freq: 240)
    let lp = Biquad.lowpass(sr: sr, freq: 6200)
    var outL = Array(repeating: Float(0), count: inL.count)
    var outR = Array(repeating: Float(0), count: inL.count)
    for i in 0..<inL.count {
        var il = inL[i], ir = inR[i]
        hp.process(&il, &ir); lp.process(&il, &ir)
        let dl = pdL[pi], dr = pdR[pi]
        pdL[pi] = il; pdR[pi] = ir
        pi = (pi + 1) % pd
        let mL = (dl * 0.72 + dr * 0.28) * 0.32
        let mR = (dr * 0.72 + dl * 0.28) * 0.32
        var sl: Float = 0, srS: Float = 0
        for c in cL { sl += c.tick(mL) }
        for c in cR { srS += c.tick(mR) }
        for a in aL { sl = a.tick(sl) }
        for a in aR { srS = a.tick(srS) }
        outL[i] = sl * 0.45; outR[i] = srS * 0.45
    }
    return (outL, outR)
}

let dlsURL = URL(fileURLWithPath: "/System/Library/Components/CoreAudio.component/Contents/Resources/gs_instruments.dls")
let SR = 44100.0

func renderStem(program: UInt8, bankMSB: UInt8, events: [NoteEvent], totalFrames: Int) throws -> ([Float], [Float]) {
    let engine = AVAudioEngine()
    let sampler = AVAudioUnitSampler()
    engine.attach(sampler)
    let fmt = AVAudioFormat(standardFormatWithSampleRate: SR, channels: 2)!
    engine.connect(sampler, to: engine.mainMixerNode, format: fmt)
    try sampler.loadSoundBankInstrument(at: dlsURL, program: program, bankMSB: bankMSB, bankLSB: 0)
    try engine.enableManualRenderingMode(.offline, format: fmt, maximumFrameCount: 512)
    try engine.start()

    enum K { case off, on }
    struct M { let f: Int; let k: K; let n: UInt8; let v: UInt8; let ch: UInt8 }
    var msgs: [M] = []
    msgs.reserveCapacity(events.count * 2)
    for ev in events {
        let onF = max(0, Int(round(ev.start * SR)))
        let offF = max(onF + 1, Int(round((ev.start + ev.dur) * SR)))
        if onF < totalFrames {
            msgs.append(M(f: onF, k: .on, n: ev.note, v: ev.vel, ch: ev.ch))
            if offF < totalFrames { msgs.append(M(f: offF, k: .off, n: ev.note, v: 0, ch: ev.ch)) }
        }
    }
    msgs.sort { $0.f == $1.f ? ($0.k == .off && $1.k == .on) : ($0.f < $1.f) }

    var outL = Array(repeating: Float(0), count: totalFrames)
    var outR = Array(repeating: Float(0), count: totalFrames)
    let buf = AVAudioPCMBuffer(pcmFormat: fmt, frameCapacity: 512)!
    var cur = 0, mi = 0
    while cur < totalFrames {
        while mi < msgs.count && msgs[mi].f <= cur {
            let m = msgs[mi]
            if m.k == .on { sampler.startNote(m.n, withVelocity: m.v, onChannel: m.ch) }
            else { sampler.stopNote(m.n, onChannel: m.ch) }
            mi += 1
        }
        let nxt = mi < msgs.count ? msgs[mi].f : totalFrames
        let cnt = min(512, min(totalFrames - cur, max(16, nxt - cur)))
        if try engine.renderOffline(AVAudioFrameCount(cnt), to: buf) == .success {
            let cl = buf.floatChannelData![0], cr = buf.floatChannelData![1]
            let n = Int(buf.frameLength)
            for j in 0..<n { outL[cur + j] = cl[j]; outR[cur + j] = cr[j] }
            cur += n
        } else { break }
    }
    engine.stop()
    return (outL, outR)
}

func saveWAV(path: String, _ L: [Float], _ R: [Float]) throws {
    let url = URL(fileURLWithPath: path)
    let settings: [String: Any] = [
        AVFormatIDKey: kAudioFormatLinearPCM, AVSampleRateKey: SR,
        AVNumberOfChannelsKey: 2, AVLinearPCMBitDepthKey: 16,
        AVLinearPCMIsFloatKey: false, AVLinearPCMIsBigEndianKey: false, AVLinearPCMIsNonInterleaved: false
    ]
    let fmt = AVAudioFormat(standardFormatWithSampleRate: SR, channels: 2)!
    let file = try AVAudioFile(forWriting: url, settings: settings, commonFormat: .pcmFormatFloat32, interleaved: false)
    let chunk = 4096
    let buf = AVAudioPCMBuffer(pcmFormat: fmt, frameCapacity: AVAudioFrameCount(chunk))!
    var i = 0
    while i < L.count {
        let n = min(chunk, L.count - i)
        buf.frameLength = AVAudioFrameCount(n)
        for j in 0..<n {
            buf.floatChannelData![0][j] = max(-1, min(1, L[i + j]))
            buf.floatChannelData![1][j] = max(-1, min(1, R[i + j]))
        }
        try file.write(from: buf)
        i += n
    }
}

// MARK: - Original Composition: 《欢笑牌局》 V3 (Inspired by 欢乐斗地主's upbeat bouncy spirit!)
// Key: D Major (harmonically matched to ALL 13 SFX!), Tempo: 136 BPM, 40 Bars = 70.59s seamless loop
let bpm = 136.0
let beatDur = 60.0 / bpm
let barDur = beatDur * 4.0
let totalBars = 40
let tailBars = 3
let loopFrames = Int(round(Double(totalBars) * barDur * SR))
let tailFrames = Int(round(Double(tailBars) * barDur * SR))
let renderFrames = loopFrames + tailFrames

struct Chord {
    let root: UInt8
    let fifth: UInt8
    let third: UInt8
    let triad: [UInt8]      // bright staccato off-beat piano/banjo
    let pizzLow: [UInt8]    // cheeky pizzicato bounce
    let stab: [UInt8]       // brass accent
}

let D   = Chord(root: 38, fifth: 45, third: 42, triad: [54, 57, 62], pizzLow: [50, 54, 57], stab: [62, 66, 69])
let D7  = Chord(root: 38, fifth: 45, third: 42, triad: [54, 60, 62], pizzLow: [50, 54, 60], stab: [60, 66, 69])
let Bm  = Chord(root: 47, fifth: 42, third: 50, triad: [54, 59, 62], pizzLow: [47, 50, 54], stab: [59, 62, 66])
let Fsm = Chord(root: 42, fifth: 49, third: 45, triad: [54, 57, 61], pizzLow: [49, 54, 57], stab: [61, 66, 69])
let Fs7 = Chord(root: 42, fifth: 49, third: 46, triad: [52, 58, 61], pizzLow: [49, 52, 58], stab: [58, 61, 64])
let G   = Chord(root: 43, fifth: 38, third: 47, triad: [55, 59, 62], pizzLow: [47, 50, 55], stab: [62, 67, 71])
let Em7 = Chord(root: 40, fifth: 47, third: 43, triad: [55, 59, 62], pizzLow: [52, 55, 59], stab: [62, 64, 67])
let E7  = Chord(root: 40, fifth: 47, third: 44, triad: [56, 59, 62], pizzLow: [52, 56, 62], stab: [59, 62, 68])
let A7  = Chord(root: 45, fifth: 40, third: 49, triad: [55, 61, 64], pizzLow: [52, 55, 61], stab: [61, 64, 67])

// 40-bar joyful structure: A1 (0..7), A2 (8..15), B (16..23), C (24..31), A3 (32..39)
let prog: [Chord] = [
    // A1: Super sunny bouncy opening hook
    D,  Bm,  G,  A7,
    D,  Bm,  Em7, A7,
    // A2: Livelier! Handclaps + glockenspiel + cheeky brass answers
    D,  Bm,  G,  A7,
    Fsm, Bm, Em7, A7,
    // B: Mischievous playful bluffing bridge (classic card-game minor bounce!)
    Bm, Fs7, Bm, Bm,
    G,  D,   E7, A7,
    // C: Call-and-response banter (banjo/koto vs pizzicato/xylophone!)
    G,  A7,  Fsm, Bm,
    Em7, A7, D,   D7,
    // A3: Full-band joyful grand finale reprise back to Bar 0
    D,  Bm,  G,  A7,
    Fsm, Bm, Em7, A7
]

var rng = SeededRNG(state: 0x1219_2026_D0D1_2200)
func ht(_ beats: Double, _ j: Double = 0.004) -> Double { max(0, beats * beatDur + rng.signed() * j) }
func cv(_ v: Double) -> UInt8 { UInt8(max(20, min(124, Int(round(v))))) }

var bassEvs: [NoteEvent] = []
var tubaEvs: [NoteEvent] = []
var pianoEvs: [NoteEvent] = []
var banjoEvs: [NoteEvent] = []
var pizzEvs: [NoteEvent] = []
var clarEvs: [NoteEvent] = []
var xyloEvs: [NoteEvent] = []
var glockEvs: [NoteEvent] = []
var kotoEvs: [NoteEvent] = []
var brassEvs: [NoteEvent] = []
var drumEvs: [NoteEvent] = []

func addNote(_ arr: inout [NoteEvent], bar: Int, beat: Double, note: UInt8, len: Double, vel: Double, j: Double = 0.004) {
    let b = Double(bar) * 4.0 + beat
    arr.append(NoteEvent(note: note, vel: cv(vel + rng.signed() * 4.0), start: ht(b, j), dur: max(0.055, len * beatDur), ch: 0))
}
func addChord(_ arr: inout [NoteEvent], bar: Int, beat: Double, notes: [UInt8], len: Double, vel: Double, roll: Double = 0.0) {
    let b = Double(bar) * 4.0 + beat
    for (idx, n) in notes.enumerated() {
        arr.append(NoteEvent(note: n, vel: cv(vel + rng.signed() * 4.5), start: ht(b) + Double(idx) * roll, dur: max(0.055, len * beatDur), ch: 0))
    }
}

// --- 1. Bouncy Oom-Pah Rhythm Section (欢乐斗地主 groove!) ---
for bar in 0..<totalBars {
    let ch = prog[bar]
    let nextRoot = prog[(bar + 1) % totalBars].root
    let sec = bar / 8 // 0=A1, 1=A2, 2=B, 3=C, 4=A3
    let inBar = bar % 8
    let b0 = Double(bar) * 4.0

    // Oom-Pah Upright Bass + playful Tuba bounce on 1 & 3 (plus walking turnaround!)
    let approach: UInt8 = nextRoot > ch.root ? nextRoot - 1 : (nextRoot < ch.root ? nextRoot + 1 : ch.fifth)
    if sec == 2 && inBar < 4 {
        // B bridge: sneaky tiptoe staccato walking bass!
        let walk: [UInt8] = inBar == 0 ? [ch.root, ch.third, ch.fifth, ch.root + 12]
            : inBar == 1 ? [ch.root, ch.third, ch.fifth, 47]
            : [ch.root, ch.third, ch.fifth, inBar == 3 ? 43 : ch.root + 12]
        for (i, wn) in walk.enumerated() {
            addNote(&bassEvs, bar: bar, beat: Double(i), note: wn, len: 0.48, vel: 88)
            if i == 0 || i == 2 { addNote(&tubaEvs, bar: bar, beat: Double(i), note: wn, len: 0.40, vel: 68) }
        }
    } else {
        addNote(&bassEvs, bar: bar, beat: 0.0, note: ch.root, len: 0.56, vel: 94)
        addNote(&tubaEvs, bar: bar, beat: 0.0, note: ch.root, len: 0.42, vel: sec == 3 ? 52 : 72)
        addNote(&bassEvs, bar: bar, beat: 2.0, note: ch.fifth, len: 0.56, vel: 88)
        addNote(&tubaEvs, bar: bar, beat: 2.0, note: ch.fifth, len: 0.42, vel: sec == 3 ? 48 : 66)
        // Cheeky springy pickup on 3.5 at phrase turnarounds
        if inBar == 3 || inBar == 7 {
            addNote(&bassEvs, bar: bar, beat: 3.0, note: ch.third, len: 0.45, vel: 80)
            addNote(&bassEvs, bar: bar, beat: 3.5, note: approach, len: 0.40, vel: 84)
        } else if sec == 1 || sec == 4 {
            addNote(&bassEvs, bar: bar, beat: 3.5, note: ch.root, len: 0.35, vel: 64)
        }
    }

    // Bright Piano: crisp snappy off-beat "CHICK" stride chords on 2 & 4 (plus joyful bounce on 1.5/3.5!)
    let pVel = sec == 3 ? 56.0 : sec == 4 ? 76.0 : 68.0
    addChord(&pianoEvs, bar: bar, beat: 1.0, notes: ch.triad, len: 0.38, vel: pVel)
    addChord(&pianoEvs, bar: bar, beat: 3.0, notes: ch.triad, len: 0.38, vel: pVel + 2)
    if bar % 2 == 1 && bar != 39 {
        addChord(&pianoEvs, bar: bar, beat: 1.5, notes: ch.triad, len: 0.25, vel: pVel - 16)
    }
    if inBar == 7 {
        addChord(&pianoEvs, bar: bar, beat: 3.5, notes: ch.triad, len: 0.28, vel: pVel - 8)
    }

    // Banjo: cheerful plucked off-beat sparkle!
    let bjVel = sec == 3 ? 74.0 : 58.0
    addChord(&banjoEvs, bar: bar, beat: 0.5, notes: [ch.triad[0] + 12, ch.triad[2]], len: 0.28, vel: bjVel - 8)
    addChord(&banjoEvs, bar: bar, beat: 1.5, notes: [ch.triad[1], ch.triad[2]], len: 0.28, vel: bjVel)
    addChord(&banjoEvs, bar: bar, beat: 2.5, notes: [ch.triad[0] + 12, ch.triad[1]], len: 0.28, vel: bjVel - 6)
    if bar != 39 {
        addChord(&banjoEvs, bar: bar, beat: 3.5, notes: [ch.triad[1], ch.triad[2]], len: 0.28, vel: bjVel - 2)
    }

    // Pizzicato Strings: cheeky staccato bouncy pulse!
    let pzVel = sec == 2 ? 78.0 : 64.0
    addChord(&pizzEvs, bar: bar, beat: 0.0, notes: [ch.pizzLow[0]], len: 0.28, vel: pzVel - 4)
    addChord(&pizzEvs, bar: bar, beat: 1.0, notes: ch.pizzLow, len: 0.26, vel: pzVel)
    addChord(&pizzEvs, bar: bar, beat: 2.0, notes: [ch.pizzLow[1]], len: 0.28, vel: pzVel - 6)
    addChord(&pizzEvs, bar: bar, beat: 3.0, notes: ch.pizzLow, len: 0.26, vel: pzVel + 2)

    // Cheerful Drum Kit (Standard/Room kit program 0): bouncy boom-chick + handclaps + tambourine + fills!
    // GM: 36 kick, 38 snare, 39 handclap, 42 closed hat, 46 open hat, 54 tambourine, 76 hi woodblock, 77 lo woodblock
    let kVol = sec == 2 ? 78.0 : 90.0
    let sVol = sec == 3 ? 64.0 : 76.0
    drumEvs.append(NoteEvent(note: 36, vel: cv(kVol + rng.signed() * 3), start: ht(b0 + 0.0), dur: 0.16, ch: 9))
    drumEvs.append(NoteEvent(note: 36, vel: cv(kVol - 6 + rng.signed() * 3), start: ht(b0 + 2.0), dur: 0.16, ch: 9))
    if sec == 1 || sec == 4 {
        if bar % 2 == 1 { drumEvs.append(NoteEvent(note: 36, vel: cv(kVol - 18), start: ht(b0 + 2.5), dur: 0.12, ch: 9)) }
    }

    // Snappy snare + playful handclap on 2 & 4!
    drumEvs.append(NoteEvent(note: 38, vel: cv(sVol + rng.signed() * 4), start: ht(b0 + 1.0), dur: 0.14, ch: 9))
    drumEvs.append(NoteEvent(note: 38, vel: cv(sVol + 3 + rng.signed() * 4), start: ht(b0 + 3.0), dur: 0.14, ch: 9))
    if sec == 1 || sec == 4 || (sec == 2 && inBar >= 4) {
        drumEvs.append(NoteEvent(note: 39, vel: cv(66), start: ht(b0 + 1.0, 0.006), dur: 0.12, ch: 9))
        drumEvs.append(NoteEvent(note: 39, vel: cv(70), start: ht(b0 + 3.0, 0.006), dur: 0.12, ch: 9))
    }

    // Bouncy upbeat hi-hat & tambourine
    for step in 0..<8 {
        let sb = Double(step) * 0.5
        if bar == 39 && step == 7 { continue }
        let isUp = (step % 2 == 1)
        let hNote: UInt8 = (step == 7 && inBar % 4 == 3 && bar != 39) ? 46 : 42
        drumEvs.append(NoteEvent(note: hNote, vel: cv((isUp ? 48.0 : 34.0) + rng.signed() * 4), start: ht(b0 + sb, 0.004), dur: 0.09, ch: 9))
        if sec == 1 || sec == 4 || (sec == 3 && inBar >= 4) {
            drumEvs.append(NoteEvent(note: 54, vel: cv(isUp ? 50 : 30), start: ht(b0 + sb, 0.005), dur: 0.08, ch: 9))
        }
    }

    // Playful woodblock ticks in B (sneaky bluff!) & C (banter!)
    if sec == 2 && inBar < 4 {
        drumEvs.append(NoteEvent(note: 76, vel: cv(62), start: ht(b0 + 0.5), dur: 0.08, ch: 9))
        drumEvs.append(NoteEvent(note: 77, vel: cv(58), start: ht(b0 + 2.5), dur: 0.08, ch: 9))
    }
    if sec == 3 {
        drumEvs.append(NoteEvent(note: 76, vel: cv(60), start: ht(b0 + 1.5), dur: 0.08, ch: 9))
        drumEvs.append(NoteEvent(note: 77, vel: cv(60), start: ht(b0 + 3.5), dur: 0.08, ch: 9))
    }

    // Snappy cheerful drum fill at end of every 8-bar section!
    if inBar == 7 {
        for (fb, fv) in [(2.5, 58.0), (3.0, 68.0), (3.25, 72.0), (3.5, 80.0), (3.75, 86.0)] {
            drumEvs.append(NoteEvent(note: 38, vel: cv(fv), start: ht(b0 + fb, 0.003), dur: 0.09, ch: 9))
        }
    }
}

// --- 2. SUPER CATCHY, CHEEKY, JOYFUL 100% ORIGINAL MELODY ---
// Helper for punchy staccato/legato melodic phrases
typealias MNote = (beat: Double, note: UInt8, len: Double, vel: Double)
func playPhrase(_ target: inout [NoteEvent], bar: Int, _ notes: [MNote], octave: Int = 0, velBias: Double = 0) {
    for n in notes {
        addNote(&target, bar: bar, beat: n.beat, note: UInt8(Int(n.note) + octave), len: n.len, vel: n.vel + velBias)
    }
}

// Main A-Hook Motif (super memorable, bouncy, grinning 8-bar melody in D Major!)
// Designed around D-E-F#-A-B pentatonic joy + cheeky chromatic grace notes!
let hookBars: [[MNote]] = [
    // Bar 0 (D): bouncy rising joyful hop! F#5-A5-F#5-E5-D5
    [(0.0,78,0.38,94),(0.5,81,0.38,96),(1.0,78,0.36,88),(1.5,76,0.36,84),(2.0,74,0.72,94),(3.0,71,0.38,84),(3.5,74,0.38,90)],
    // Bar 1 (Bm): playful leap! F#5-D5-B4-A4-B4-D5
    [(0.0,78,0.40,92),(0.5,74,0.38,86),(1.0,71,0.68,88),(2.0,69,0.36,82),(2.5,71,0.36,86),(3.0,74,0.42,92),(3.5,76,0.36,88)],
    // Bar 2 (G): sunny high grin! G5-B5-A5-G5-F#5
    [(0.0,79,0.40,96),(0.5,83,0.42,100),(1.0,81,0.36,90),(1.5,79,0.38,88),(2.0,78,0.70,92),(3.0,74,0.36,84),(3.5,76,0.36,88)],
    // Bar 3 (A7): cheeky quick turnaround laugh! E5-C#5-E5-A4 (pop!)
    [(0.0,76,0.36,92),(0.5,73,0.36,86),(1.0,76,0.38,92),(1.5,81,0.60,96),(2.5,79,0.34,86),(3.0,76,0.36,88),(3.5,73,0.36,84)],
    // Bar 4 (D/F#m): happy climbing phrase!
    [(0.0,74,0.38,92),(0.5,76,0.38,90),(1.0,78,0.38,96),(1.5,81,0.38,98),(2.0,86,0.72,102),(3.0,83,0.36,90),(3.5,81,0.36,92)],
    // Bar 5 (Bm): playful cascade!
    [(0.0,78,0.38,92),(0.5,74,0.38,86),(1.0,71,0.38,84),(1.5,74,0.38,90),(2.0,78,0.70,94),(3.0,74,0.38,86),(3.5,71,0.38,84)],
    // Bar 6 (Em7): cheeky zig-zag!
    [(0.0,79,0.36,94),(0.5,76,0.36,88),(1.0,74,0.36,86),(1.5,71,0.36,82),(2.0,74,0.38,88),(2.5,76,0.38,92),(3.0,79,0.40,94),(3.5,78,0.36,90)],
    // Bar 7 (A7): sunny zippy cadence (leaves joyful breath into next bar 0!)
    [(0.0,76,0.42,96),(0.5,73,0.38,88),(1.0,69,0.38,86),(1.5,73,0.38,90),(2.0,76,0.85,96),(3.25,73,0.28,82),(3.5,74,0.28,86),(3.75,76,0.26,90)],
]

// Section A1 (Bars 0–7): Clarinet leads with Xylophone sparkles!
for i in 0..<8 {
    playPhrase(&clarEvs, bar: i, hookBars[i], octave: 0, velBias: -4)
    if i % 2 == 0 {
        playPhrase(&xyloEvs, bar: i, Array(hookBars[i].prefix(4)), octave: 0, velBias: -14)
    }
    if i == 3 || i == 7 {
        addChord(&brassEvs, bar: i, beat: 2.0, notes: A7.stab, len: 0.30, vel: 72)
        addChord(&brassEvs, bar: i, beat: 2.5, notes: A7.stab, len: 0.25, vel: 78)
    }
}

// Section A2 (Bars 8–15): Bigger energy! Clarinet + Glockenspiel + Koto fills + cheeky muted trumpet stabs!
for i in 0..<8 {
    let b = 8 + i
    playPhrase(&clarEvs, bar: b, hookBars[i], octave: 0, velBias: 2)
    playPhrase(&glockEvs, bar: b, hookBars[i].filter { $0.beat == 0.0 || $0.beat == 2.0 }, octave: 12, velBias: -24)
    // Bright koto bouncy ornament on beat 3 of odd bars
    if i % 2 == 1 && i < 7 {
        addNote(&kotoEvs, bar: b, beat: 3.0, note: 62, len: 0.28, vel: 76)
        addNote(&kotoEvs, bar: b, beat: 3.25, note: 66, len: 0.28, vel: 80)
        addNote(&kotoEvs, bar: b, beat: 3.5, note: 69, len: 0.28, vel: 84)
        addNote(&kotoEvs, bar: b, beat: 3.75, note: 74, len: 0.28, vel: 88)
    }
    if i == 0 || i == 4 {
        addChord(&brassEvs, bar: b, beat: 0.0, notes: prog[b].stab, len: 0.26, vel: 68)
    }
    if i == 3 || i == 7 {
        addChord(&brassEvs, bar: b, beat: 2.0, notes: A7.stab, len: 0.24, vel: 76)
        addChord(&brassEvs, bar: b, beat: 2.5, notes: A7.stab, len: 0.24, vel: 82)
        addChord(&brassEvs, bar: b, beat: 3.0, notes: A7.stab, len: 0.28, vel: 86)
    }
}

// Section B (Bars 16–23): Mischievous sneaky "bluffing & grinning" bridge!
// Bm | F#7 | Bm | Bm | G | D | E7 | A7
let bridgeBars: [[MNote]] = [
    [(0.0,71,0.34,88),(0.5,74,0.34,88),(1.0,78,0.38,94),(1.5,74,0.32,84),(2.0,71,0.50,90),(3.0,66,0.34,80),(3.5,71,0.34,86)],
    [(0.0,73,0.34,90),(0.5,70,0.34,86),(1.0,66,0.38,88),(1.5,70,0.32,84),(2.0,73,0.65,94),(3.0,76,0.34,88),(3.5,73,0.34,84)],
    [(0.0,71,0.34,90),(0.5,73,0.34,88),(1.0,74,0.34,92),(1.5,76,0.34,92),(2.0,78,0.65,98),(3.0,74,0.34,88),(3.5,71,0.34,84)],
    [(0.0,78,0.34,94),(0.5,79,0.34,94),(1.0,81,0.38,98),(1.5,78,0.34,90),(2.0,74,0.85,96)],
    // Bright burst open into G -> D -> E7 -> A7!
    [(0.0,79,0.38,96),(0.5,83,0.38,100),(1.0,79,0.38,92),(1.5,74,0.38,88),(2.0,79,0.70,96),(3.0,83,0.38,96),(3.5,81,0.36,92)],
    [(0.0,78,0.38,96),(0.5,81,0.38,98),(1.0,78,0.38,92),(1.5,74,0.38,88),(2.0,78,0.70,96),(3.0,81,0.38,94),(3.5,78,0.36,90)],
    [(0.0,80,0.38,94),(0.5,76,0.38,90),(1.0,71,0.38,88),(1.5,74,0.38,88),(2.0,76,0.70,94),(3.0,80,0.36,92),(3.5,83,0.36,96)],
    [(0.0,81,0.40,98),(0.5,79,0.34,90),(1.0,76,0.34,88),(1.5,73,0.34,86),(2.0,76,0.45,92),(3.0,79,0.36,92),(3.5,81,0.36,96)],
]
for i in 0..<8 {
    let b = 16 + i
    if i < 4 {
        playPhrase(&clarEvs, bar: b, bridgeBars[i], velBias: -2)
        // cheeky muted trumpet tiptoe echo
        playPhrase(&brassEvs, bar: b, bridgeBars[i].filter { $0.beat == 2.0 }, velBias: -14)
    } else {
        playPhrase(&clarEvs, bar: b, bridgeBars[i], velBias: 4)
        playPhrase(&xyloEvs, bar: b, bridgeBars[i].filter { $0.beat == 0.0 || $0.beat == 1.0 || $0.beat == 3.0 }, velBias: -16)
    }
}

// Section C (Bars 24–31): Playful Call-and-Response Banter!
// G | A7 | F#m | Bm | Em7 | A7 | D | D7
// Odd-beats: Koto/Banjo asks! Even-bars: Xylophone/Brass answers!
playPhrase(&kotoEvs, bar: 24, [(0.0,74,0.30,86),(0.5,79,0.30,90),(1.0,83,0.36,96),(1.5,81,0.30,88),(2.0,79,0.50,92)], velBias: 0)
playPhrase(&xyloEvs, bar: 24, [(2.5,74,0.28,84),(3.0,76,0.28,88),(3.5,79,0.28,90)], velBias: -6)

playPhrase(&clarEvs, bar: 25, [(0.0,81,0.34,94),(0.5,79,0.30,88),(1.0,76,0.34,90),(1.5,73,0.32,86),(2.0,76,0.65,94)], velBias: 0)
addChord(&brassEvs, bar: 25, beat: 3.0, notes: A7.stab, len: 0.28, vel: 78)
addChord(&brassEvs, bar: 25, beat: 3.5, notes: A7.stab, len: 0.26, vel: 82)

playPhrase(&kotoEvs, bar: 26, [(0.0,73,0.30,88),(0.5,76,0.30,90),(1.0,81,0.36,96),(1.5,78,0.30,88),(2.0,73,0.50,90)], velBias: 0)
playPhrase(&xyloEvs, bar: 26, [(2.5,78,0.28,86),(3.0,81,0.28,90),(3.5,85,0.28,92)], velBias: -8)

playPhrase(&clarEvs, bar: 27, [(0.0,83,0.34,96),(0.5,81,0.30,88),(1.0,78,0.34,92),(1.5,74,0.32,86),(2.0,78,0.70,94)], velBias: 2)
addChord(&brassEvs, bar: 27, beat: 3.0, notes: Bm.stab, len: 0.30, vel: 76)

playPhrase(&kotoEvs, bar: 28, [(0.0,76,0.32,90),(0.5,79,0.32,92),(1.0,83,0.38,96),(1.5,79,0.32,88),(2.0,76,0.45,90),(2.5,74,0.32,86)], velBias: 0)
playPhrase(&clarEvs, bar: 29, [(0.0,73,0.32,90),(0.5,76,0.32,92),(1.0,79,0.32,94),(1.5,81,0.38,98),(2.0,85,0.68,98)], velBias: 2)

// Bar 30-31: Big smiling rising fanfare into A3 grand finale!
playPhrase(&glockEvs, bar: 30, [(0.0,74,0.36,84),(0.5,78,0.36,88),(1.0,81,0.36,92),(1.5,86,0.68,98)], velBias: -14)
playPhrase(&clarEvs, bar: 30, [(0.0,74,0.36,94),(0.5,78,0.36,96),(1.0,81,0.36,98),(1.5,86,0.78,104),(2.5,83,0.32,92),(3.0,81,0.32,92),(3.5,78,0.32,90)], velBias: 2)
playPhrase(&clarEvs, bar: 31, [(0.0,78,0.34,94),(0.5,79,0.34,96),(1.0,81,0.34,98),(1.5,84,0.38,100),(2.0,86,0.55,102)], velBias: 2)
addChord(&brassEvs, bar: 31, beat: 2.0, notes: D7.stab, len: 0.30, vel: 84)
addChord(&brassEvs, bar: 31, beat: 3.0, notes: D7.stab, len: 0.25, vel: 86)
addChord(&brassEvs, bar: 31, beat: 3.5, notes: D7.stab, len: 0.25, vel: 90)

// Section A3 (Bars 32–39): Grand sunny full-band reprise!
for i in 0..<8 {
    let b = 32 + i
    playPhrase(&clarEvs, bar: b, hookBars[i], octave: 0, velBias: 5)
    playPhrase(&xyloEvs, bar: b, hookBars[i].filter { $0.beat == 0.0 || $0.beat == 1.0 || $0.beat == 2.0 || $0.beat == 3.0 }, octave: 0, velBias: -12)
    playPhrase(&glockEvs, bar: b, hookBars[i].filter { $0.beat == 0.0 || $0.beat == 2.0 }, octave: 12, velBias: -20)
    if i % 2 == 0 {
        addChord(&brassEvs, bar: b, beat: 0.0, notes: prog[b].stab, len: 0.26, vel: 78)
    }
    if i == 7 {
        // Silky exuberant turnaround straight into Bar 0!
        addChord(&brassEvs, bar: b, beat: 2.0, notes: A7.stab, len: 0.28, vel: 86)
        addChord(&brassEvs, bar: b, beat: 3.0, notes: A7.stab, len: 0.28, vel: 90)
        addNote(&kotoEvs, bar: b, beat: 3.0, note: 69, len: 0.22, vel: 82)
        addNote(&kotoEvs, bar: b, beat: 3.25, note: 73, len: 0.22, vel: 86)
        addNote(&kotoEvs, bar: b, beat: 3.5, note: 76, len: 0.22, vel: 90)
        addNote(&kotoEvs, bar: b, beat: 3.75, note: 81, len: 0.22, vel: 92)
    }
}

func mixStem(
    _ mL: inout [Float], _ mR: inout [Float], _ rL: inout [Float], _ rR: inout [Float],
    _ sL: [Float], _ sR: [Float], gain: Float, pan: Float, rev: Float
) {
    let gL = gain * sqrt(0.5 * (1.0 - pan))
    let gR = gain * sqrt(0.5 * (1.0 + pan))
    let n = min(mL.count, sL.count)
    for i in 0..<n {
        mL[i] += sL[i] * gL; mR[i] += sR[i] * gR
        rL[i] += sL[i] * gL * rev; rR[i] += sR[i] * gR * rev
    }
}

print("Rendering upbeat V3 stems (\(totalBars) bars = \(String(format: "%.2f", Double(totalBars)*barDur))s loop at \(Int(bpm)) BPM)...")
let mMSB = UInt8(kAUSampler_DefaultMelodicBankMSB)
let dMSB = UInt8(kAUSampler_DefaultPercussionBankMSB)

var (bsL, bsR) = try renderStem(program: 32, bankMSB: mMSB, events: bassEvs, totalFrames: renderFrames)
applyFilters(&bsL, &bsR, [Biquad.highpass(sr: SR, freq: 42), Biquad.lowpass(sr: SR, freq: 950)])

var (tbL, tbR) = try renderStem(program: 58, bankMSB: mMSB, events: tubaEvs, totalFrames: renderFrames)
applyFilters(&tbL, &tbR, [Biquad.highpass(sr: SR, freq: 48), Biquad.lowpass(sr: SR, freq: 620)])

var (pnL, pnR) = try renderStem(program: 1, bankMSB: mMSB, events: pianoEvs, totalFrames: renderFrames)
applyFilters(&pnL, &pnR, [Biquad.highpass(sr: SR, freq: 190), Biquad.lowpass(sr: SR, freq: 5200), Biquad.peaking(sr: SR, freq: 2400, q: 1.1, gainDB: -2.0)])

var (bjL, bjR) = try renderStem(program: 105, bankMSB: mMSB, events: banjoEvs, totalFrames: renderFrames)
applyFilters(&bjL, &bjR, [Biquad.highpass(sr: SR, freq: 240), Biquad.lowpass(sr: SR, freq: 5400), Biquad.peaking(sr: SR, freq: 2600, q: 1.2, gainDB: -2.4)])

var (pzL, pzR) = try renderStem(program: 45, bankMSB: mMSB, events: pizzEvs, totalFrames: renderFrames)
applyFilters(&pzL, &pzR, [Biquad.highpass(sr: SR, freq: 140), Biquad.lowpass(sr: SR, freq: 5600)])

var (clL, clR) = try renderStem(program: 71, bankMSB: mMSB, events: clarEvs, totalFrames: renderFrames)
applyFilters(&clL, &clR, [Biquad.highpass(sr: SR, freq: 260), Biquad.lowpass(sr: SR, freq: 4600), Biquad.peaking(sr: SR, freq: 2200, q: 1.1, gainDB: -1.6)])

var (xyL, xyR) = try renderStem(program: 13, bankMSB: mMSB, events: xyloEvs, totalFrames: renderFrames)
applyFilters(&xyL, &xyR, [Biquad.highpass(sr: SR, freq: 350), Biquad.lowpass(sr: SR, freq: 6500)])

var (glL, glR) = try renderStem(program: 9, bankMSB: mMSB, events: glockEvs, totalFrames: renderFrames)
applyFilters(&glL, &glR, [Biquad.highpass(sr: SR, freq: 500), Biquad.lowpass(sr: SR, freq: 8200)])

var (ktL, ktR) = try renderStem(program: 107, bankMSB: mMSB, events: kotoEvs, totalFrames: renderFrames)
applyFilters(&ktL, &ktR, [Biquad.highpass(sr: SR, freq: 280), Biquad.lowpass(sr: SR, freq: 6000), Biquad.peaking(sr: SR, freq: 2500, q: 1.1, gainDB: -2.0)])

var (brL, brR) = try renderStem(program: 59, bankMSB: mMSB, events: brassEvs, totalFrames: renderFrames)
applyFilters(&brL, &brR, [Biquad.highpass(sr: SR, freq: 300), Biquad.lowpass(sr: SR, freq: 4800), Biquad.peaking(sr: SR, freq: 2400, q: 1.1, gainDB: -2.0)])

var (drL, drR) = try renderStem(program: 0, bankMSB: dMSB, events: drumEvs, totalFrames: renderFrames)
applyFilters(&drL, &drR, [Biquad.highpass(sr: SR, freq: 46), Biquad.peaking(sr: SR, freq: 340, q: 1.2, gainDB: -2.2), Biquad.highShelf(sr: SR, freq: 8000, gainDB: 1.5)])

var mixL = Array(repeating: Float(0), count: renderFrames)
var mixR = Array(repeating: Float(0), count: renderFrames)
var sL = Array(repeating: Float(0), count: renderFrames)
var sR = Array(repeating: Float(0), count: renderFrames)

mixStem(&mixL, &mixR, &sL, &sR, bsL, bsR, gain: 0.96, pan:  0.00, rev: 0.00)
mixStem(&mixL, &mixR, &sL, &sR, tbL, tbR, gain: 0.56, pan: -0.06, rev: 0.06)
mixStem(&mixL, &mixR, &sL, &sR, pnL, pnR, gain: 0.72, pan: -0.28, rev: 0.16)
mixStem(&mixL, &mixR, &sL, &sR, bjL, bjR, gain: 0.54, pan:  0.34, rev: 0.18)
mixStem(&mixL, &mixR, &sL, &sR, pzL, pzR, gain: 0.80, pan: -0.18, rev: 0.20)
mixStem(&mixL, &mixR, &sL, &sR, clL, clR, gain: 0.62, pan:  0.06, rev: 0.24)
mixStem(&mixL, &mixR, &sL, &sR, xyL, xyR, gain: 0.54, pan:  0.22, rev: 0.24)
mixStem(&mixL, &mixR, &sL, &sR, glL, glR, gain: 0.34, pan: -0.26, rev: 0.32)
mixStem(&mixL, &mixR, &sL, &sR, ktL, ktR, gain: 0.58, pan:  0.28, rev: 0.26)
mixStem(&mixL, &mixR, &sL, &sR, brL, brR, gain: 0.42, pan: -0.22, rev: 0.22)
mixStem(&mixL, &mixR, &sL, &sR, drL, drR, gain: 0.68, pan:  0.04, rev: 0.14)

print("Applying crisp bright room reverb & mastering...")
let (wL, wR) = roomReverb(sL, sR, sr: SR)
for i in 0..<renderFrames { mixL[i] += wL[i] * 0.72; mixR[i] += wR[i] * 0.72 }

// Circular tail wrap for seamless looping
var loopL = Array(mixL[0..<loopFrames])
var loopR = Array(mixR[0..<loopFrames])
for i in 0..<tailFrames {
    let f = Float(1.0 - Double(i) / Double(tailFrames))
    loopL[i] += mixL[loopFrames + i] * f
    loopR[i] += mixR[loopFrames + i] * f
}

applyFilters(&loopL, &loopR, [
    Biquad.highpass(sr: SR, freq: 42),
    Biquad.lowShelf(sr: SR, freq: 115, gainDB: 1.4),
    Biquad.peaking(sr: SR, freq: 2450, q: 1.1, gainDB: -2.2),
    Biquad.highShelf(sr: SR, freq: 9500, gainDB: 1.4)
])

var sq: Double = 0
for i in 0..<loopFrames { sq += Double(loopL[i]*loopL[i] + loopR[i]*loopR[i]) }
let rms = sqrt(sq / Double(loopFrames * 2))
let targetRMS = pow(10.0, -15.6 / 20.0)
let pre = Float(targetRMS / max(rms, 1e-6))
let ceilPk: Float = pow(10.0, -1.5 / 20.0)
var pk: Float = 0
for i in 0..<loopFrames {
    let l = Float(tanh(Double(loopL[i] * pre) * 0.94) / 0.94)
    let r = Float(tanh(Double(loopR[i] * pre) * 0.94) / 0.94)
    loopL[i] = l; loopR[i] = r
    pk = max(pk, max(abs(l), abs(r)))
}
if pk > ceilPk {
    let t = ceilPk / pk
    for i in 0..<loopFrames { loopL[i] *= t; loopR[i] *= t }
    pk = ceilPk
}
sq = 0
for i in 0..<loopFrames { sq += Double(loopL[i]*loopL[i] + loopR[i]*loopR[i]) }
let fRMS = sqrt(sq / Double(loopFrames * 2))

// 3ms loop seam de-click
let seam = Int(0.003 * SR)
for i in 0..<seam {
    let a = Float(i) / Float(seam)
    let idx = loopFrames - seam + i
    loopL[idx] = loopL[idx] * (1 - a) + loopL[0] * a
    loopR[idx] = loopR[idx] * (1 - a) + loopR[0] * a
}

let outPath = "docs/zhajinhua-audio-v3/audio/teahouse.wav"
try saveWAV(path: outPath, loopL, loopR)
print(String(format: "Saved %@ (%.2fs, peak=%.1fdB, rms=%.1fdB)", outPath, Double(loopFrames)/SR, 20*log10(pk), 20*log10(fRMS)))
