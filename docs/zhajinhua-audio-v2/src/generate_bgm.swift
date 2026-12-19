import Foundation
import AVFoundation
import AudioToolbox

// MARK: - Deterministic PRNG for reproducible humanization
struct SeededRNG {
    var state: UInt64
    mutating func next() -> Double {
        state = state &* 6364136223846793005 &+ 1442695040888963407
        return Double((state >> 11) & ((1 << 53) - 1)) / Double(1 << 53)
    }
    mutating func signed() -> Double { next() * 2.0 - 1.0 }
}

// MARK: - Musical Event Types
struct NoteEvent {
    let note: UInt8
    let vel: UInt8
    let start: Double   // seconds
    let dur: Double     // seconds
    let ch: UInt8
}

// MARK: - Biquad Filter & DSP Utilities
final class Biquad {
    var b0: Double = 1, b1: Double = 0, b2: Double = 0, a1: Double = 0, a2: Double = 0
    var x1L: Double = 0, x2L: Double = 0, y1L: Double = 0, y2L: Double = 0
    var x1R: Double = 0, x2R: Double = 0, y1R: Double = 0, y2R: Double = 0

    static func lowpass(sr: Double, freq: Double, q: Double = 0.7071) -> Biquad {
        let f = Biquad()
        let w = 2.0 * .pi * freq / sr
        let alpha = sin(w) / (2.0 * q)
        let c = cos(w)
        let a0 = 1.0 + alpha
        f.b0 = ((1.0 - c) / 2.0) / a0
        f.b1 = (1.0 - c) / a0
        f.b2 = f.b0
        f.a1 = (-2.0 * c) / a0
        f.a2 = (1.0 - alpha) / a0
        return f
    }

    static func highpass(sr: Double, freq: Double, q: Double = 0.7071) -> Biquad {
        let f = Biquad()
        let w = 2.0 * .pi * freq / sr
        let alpha = sin(w) / (2.0 * q)
        let c = cos(w)
        let a0 = 1.0 + alpha
        f.b0 = ((1.0 + c) / 2.0) / a0
        f.b1 = -(1.0 + c) / a0
        f.b2 = f.b0
        f.a1 = (-2.0 * c) / a0
        f.a2 = (1.0 - alpha) / a0
        return f
    }

    static func peaking(sr: Double, freq: Double, q: Double, gainDB: Double) -> Biquad {
        let f = Biquad()
        let A = pow(10.0, gainDB / 40.0)
        let w = 2.0 * .pi * freq / sr
        let alpha = sin(w) / (2.0 * q)
        let c = cos(w)
        let a0 = 1.0 + alpha / A
        f.b0 = (1.0 + alpha * A) / a0
        f.b1 = (-2.0 * c) / a0
        f.b2 = (1.0 - alpha * A) / a0
        f.a1 = (-2.0 * c) / a0
        f.a2 = (1.0 - alpha / A) / a0
        return f
    }

    static func highShelf(sr: Double, freq: Double, gainDB: Double) -> Biquad {
        let f = Biquad()
        let A = pow(10.0, gainDB / 40.0)
        let w = 2.0 * .pi * freq / sr
        let c = cos(w)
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
        let f = Biquad()
        let A = pow(10.0, gainDB / 40.0)
        let w = 2.0 * .pi * freq / sr
        let c = cos(w)
        let sq = 2.0 * sqrt(A) * (sin(w) / 2.0) * sqrt(2.0)
        let a0 = (A + 1.0) + (A - 1.0) * c + sq
        f.b0 = (A * ((A + 1.0) - (A - 1.0) * c + sq)) / a0
        f.b1 = (2.0 * A * ((A - 1.0) - (A + 1.0) * c)) / a0
        f.b2 = (A * ((A + 1.0) - (A - 1.0) * c - sq)) / a0
        f.a1 = (-2.0 * ((A - 1.0) + (A + 1.0) * c)) / a0
        f.a2 = ((A + 1.0) + (A - 1.0) * c - sq) / a0
        return f
    }

    @inline(__always)
    func process(_ l: inout Float, _ r: inout Float) {
        let xl = Double(l), xr = Double(r)
        let yl = b0 * xl + b1 * x1L + b2 * x2L - a1 * y1L - a2 * y2L
        x2L = x1L; x1L = xl; y2L = y1L; y1L = yl
        let yr = b0 * xr + b1 * x1R + b2 * x2R - a1 * y1R - a2 * y2R
        x2R = x1R; x1R = xr; y2R = y1R; y1R = yr
        l = Float(yl); r = Float(yr)
    }
}

func applyFilters(_ left: inout [Float], _ right: inout [Float], _ filters: [Biquad]) {
    for i in 0..<left.count {
        var l = left[i], r = right[i]
        for f in filters { f.process(&l, &r) }
        left[i] = l; right[i] = r
    }
}

// MARK: - Lush Stereo Plate/Room Reverb (Schroeder/Moorer tuned for acoustic warmth)
final class CombFilter {
    var buf: [Float]
    var idx = 0
    var lp: Float = 0
    let damp: Float
    let fb: Float
    init(size: Int, fb: Float, damp: Float) {
        self.buf = Array(repeating: 0, count: size)
        self.fb = fb
        self.damp = damp
    }
    @inline(__always)
    func tick(_ input: Float) -> Float {
        let out = buf[idx]
        lp = out * (1.0 - damp) + lp * damp
        buf[idx] = input + lp * fb
        idx += 1
        if idx >= buf.count { idx = 0 }
        return out
    }
}

final class AllpassFilter {
    var buf: [Float]
    var idx = 0
    let g: Float
    init(size: Int, g: Float = 0.5) {
        self.buf = Array(repeating: 0, count: size)
        self.g = g
    }
    @inline(__always)
    func tick(_ input: Float) -> Float {
        let b = buf[idx]
        let out = -input + b
        buf[idx] = input + b * g
        idx += 1
        if idx >= buf.count { idx = 0 }
        return out
    }
}

func processReverb(inL: [Float], inR: [Float], sr: Double) -> ([Float], [Float]) {
    let scale = sr / 44100.0
    let cSizesL = [1557, 1617, 1491, 1422, 1277, 1356].map { Int(Double($0) * scale) }
    let cSizesR = cSizesL.map { $0 + 23 }
    let aSizesL = [225, 556, 441, 341].map { Int(Double($0) * scale) }
    let aSizesR = aSizesL.map { $0 + 19 }
    let combsL = cSizesL.map { CombFilter(size: $0, fb: 0.78, damp: 0.36) }
    let combsR = cSizesR.map { CombFilter(size: $0, fb: 0.78, damp: 0.36) }
    let apsL = aSizesL.map { AllpassFilter(size: $0, g: 0.52) }
    let apsR = aSizesR.map { AllpassFilter(size: $0, g: 0.52) }

    // gentle pre-delay (18ms)
    let preDelay = Int(0.018 * sr)
    var pdL = Array(repeating: Float(0), count: preDelay)
    var pdR = Array(repeating: Float(0), count: preDelay)
    var pIdx = 0

    let n = inL.count
    var outL = Array(repeating: Float(0), count: n)
    var outR = Array(repeating: Float(0), count: n)

    // input HPF & LPF to keep reverb silky
    let hp = Biquad.highpass(sr: sr, freq: 220, q: 0.707)
    let lp = Biquad.lowpass(sr: sr, freq: 5200, q: 0.707)

    for i in 0..<n {
        var il = inL[i], ir = inR[i]
        hp.process(&il, &ir)
        lp.process(&il, &ir)
        let dl = pdL[pIdx], dr = pdR[pIdx]
        pdL[pIdx] = il; pdR[pIdx] = ir
        pIdx = (pIdx + 1) % preDelay

        let monoInL = (dl * 0.72 + dr * 0.28) * 0.28
        let monoInR = (dr * 0.72 + dl * 0.28) * 0.28
        var sl: Float = 0, srSum: Float = 0
        for c in combsL { sl += c.tick(monoInL) }
        for c in combsR { srSum += c.tick(monoInR) }
        for a in apsL { sl = a.tick(sl) }
        for a in apsR { srSum = a.tick(srSum) }
        outL[i] = sl * 0.48
        outR[i] = srSum * 0.48
    }
    return (outL, outR)
}

// MARK: - DLS Offline Renderer
let dlsURL = URL(fileURLWithPath: "/System/Library/Components/CoreAudio.component/Contents/Resources/gs_instruments.dls")
let sampleRate: Double = 44100.0

func renderStem(program: UInt8, bankMSB: UInt8, events: [NoteEvent], totalFrames: Int, sr: Double = sampleRate) throws -> ([Float], [Float]) {
    let engine = AVAudioEngine()
    let sampler = AVAudioUnitSampler()
    engine.attach(sampler)
    let fmt = AVAudioFormat(standardFormatWithSampleRate: sr, channels: 2)!
    engine.connect(sampler, to: engine.mainMixerNode, format: fmt)
    try sampler.loadSoundBankInstrument(at: dlsURL, program: program, bankMSB: bankMSB, bankLSB: 0)
    try engine.enableManualRenderingMode(.offline, format: fmt, maximumFrameCount: 512)
    try engine.start()

    // Prepare sample-accurate note on/off queue
    enum MsgKind { case off, on }
    struct Msg { let frame: Int; let kind: MsgKind; let note: UInt8; let vel: UInt8; let ch: UInt8 }
    var msgs: [Msg] = []
    msgs.reserveCapacity(events.count * 2)
    for ev in events {
        let onF = max(0, Int(round(ev.start * sr)))
        let offF = max(onF + 1, Int(round((ev.start + ev.dur) * sr)))
        if onF < totalFrames {
            msgs.append(Msg(frame: onF, kind: .on, note: ev.note, vel: ev.vel, ch: ev.ch))
            if offF < totalFrames {
                msgs.append(Msg(frame: offF, kind: .off, note: ev.note, vel: 0, ch: ev.ch))
            }
        }
    }
    msgs.sort {
        if $0.frame != $1.frame { return $0.frame < $1.frame }
        return $0.kind == .off && $1.kind == .on
    }

    var outL = Array(repeating: Float(0), count: totalFrames)
    var outR = Array(repeating: Float(0), count: totalFrames)
    let blockCap = 512
    let buf = AVAudioPCMBuffer(pcmFormat: fmt, frameCapacity: AVAudioFrameCount(blockCap))!

    var cur = 0
    var mi = 0
    while cur < totalFrames {
        while mi < msgs.count && msgs[mi].frame <= cur {
            let m = msgs[mi]
            if m.kind == .on {
                sampler.startNote(m.note, withVelocity: m.vel, onChannel: m.ch)
            } else {
                sampler.stopNote(m.note, onChannel: m.ch)
            }
            mi += 1
        }
        let nextEvent = mi < msgs.count ? msgs[mi].frame : totalFrames
        let count = min(blockCap, min(totalFrames - cur, max(16, nextEvent - cur)))
        let st = try engine.renderOffline(AVAudioFrameCount(count), to: buf)
        if st == .success {
            let cl = buf.floatChannelData![0]
            let cr = buf.floatChannelData![1]
            let n = Int(buf.frameLength)
            for j in 0..<n {
                outL[cur + j] = cl[j]
                outR[cur + j] = cr[j]
            }
            cur += n
        } else {
            break
        }
    }
    engine.stop()
    return (outL, outR)
}

func saveWAV(path: String, left: [Float], right: [Float], sr: Double = sampleRate) throws {
    let url = URL(fileURLWithPath: path)
    let settings: [String: Any] = [
        AVFormatIDKey: kAudioFormatLinearPCM,
        AVSampleRateKey: sr,
        AVNumberOfChannelsKey: 2,
        AVLinearPCMBitDepthKey: 16,
        AVLinearPCMIsFloatKey: false,
        AVLinearPCMIsBigEndianKey: false,
        AVLinearPCMIsNonInterleaved: false
    ]
    let fmt = AVAudioFormat(standardFormatWithSampleRate: sr, channels: 2)!
    let file = try AVAudioFile(forWriting: url, settings: settings, commonFormat: .pcmFormatFloat32, interleaved: false)
    let chunk = 4096
    let buf = AVAudioPCMBuffer(pcmFormat: fmt, frameCapacity: AVAudioFrameCount(chunk))!
    var i = 0
    while i < left.count {
        let n = min(chunk, left.count - i)
        buf.frameLength = AVAudioFrameCount(n)
        let lPtr = buf.floatChannelData![0]
        let rPtr = buf.floatChannelData![1]
        for j in 0..<n {
            lPtr[j] = max(-1.0, min(1.0, left[i + j]))
            rPtr[j] = max(-1.0, min(1.0, right[i + j]))
        }
        try file.write(from: buf)
        i += n
    }
}

// MARK: - Composition: 《老友茶桌》 V2 — Warm Modern Chinese Lounge Bossa-Jazz
// Key: D Major, 112 BPM, 32 Bars = 68.57s seamless loop
let bpm = 112.0
let beatDur = 60.0 / bpm          // 0.535714s
let barDur = beatDur * 4.0        // 2.142857s
let totalBars = 32
let tailBars = 3                  // render 3 extra bars for seamless circular tail wrap
let loopFrames = Int(round(Double(totalBars) * barDur * sampleRate))
let tailFrames = Int(round(Double(tailBars) * barDur * sampleRate))
let renderFrames = loopFrames + tailFrames

struct ChordDef {
    let bassRoot: UInt8
    let bassFifth: UInt8
    let voicing: [UInt8]      // lush Rhodes voicing
    let gtrVoicing: [UInt8]   // tight jazz/nylon comping
    let padVoicing: [UInt8]   // warm dreamy pad
    let label: String
}

// Chord library (D Major lounge jazz palette)
let Dmaj9  = ChordDef(bassRoot: 38, bassFifth: 45, voicing: [50, 57, 61, 64, 66], gtrVoicing: [54, 57, 61, 64], padVoicing: [50, 57, 61, 64, 66], label: "Dmaj9")
let Bm9    = ChordDef(bassRoot: 47, bassFifth: 42, voicing: [50, 54, 57, 61, 64], gtrVoicing: [54, 57, 61, 62], padVoicing: [47, 54, 57, 61, 62], label: "Bm9")
let Em9    = ChordDef(bassRoot: 40, bassFifth: 47, voicing: [52, 55, 59, 62, 66], gtrVoicing: [55, 59, 62, 66], padVoicing: [52, 55, 59, 62, 66], label: "Em9")
let A13s   = ChordDef(bassRoot: 45, bassFifth: 40, voicing: [55, 59, 62, 66],     gtrVoicing: [55, 57, 62, 66], padVoicing: [45, 55, 59, 62, 66], label: "A13sus4")
let A13    = ChordDef(bassRoot: 45, bassFifth: 40, voicing: [55, 61, 64, 66],     gtrVoicing: [55, 61, 64, 66], padVoicing: [45, 55, 61, 64, 66], label: "A13")
let Fsm9   = ChordDef(bassRoot: 42, bassFifth: 49, voicing: [52, 54, 57, 61, 64], gtrVoicing: [54, 57, 61, 64], padVoicing: [42, 54, 57, 61, 64], label: "F#m9")
let D9     = ChordDef(bassRoot: 38, bassFifth: 45, voicing: [54, 57, 60, 64],     gtrVoicing: [54, 60, 64, 66], padVoicing: [50, 54, 60, 64, 69], label: "D9")
let Gmaj9  = ChordDef(bassRoot: 43, bassFifth: 38, voicing: [54, 55, 59, 62, 69], gtrVoicing: [55, 59, 62, 66], padVoicing: [43, 54, 59, 62, 69], label: "Gmaj9")
let Gm6    = ChordDef(bassRoot: 43, bassFifth: 38, voicing: [52, 55, 58, 62],     gtrVoicing: [55, 58, 62, 64], padVoicing: [43, 55, 58, 62, 64], label: "Gm6")
let B7s    = ChordDef(bassRoot: 47, bassFifth: 42, voicing: [54, 57, 59, 64],     gtrVoicing: [54, 57, 61, 64], padVoicing: [47, 54, 57, 61, 64], label: "B11")

// 32-bar form: A1 (0..7), A2 (8..15), B (16..23), A3 (24..31)
let chords: [ChordDef] = [
    // A1: Sunlit warm tea table
    Dmaj9, Bm9, Em9, A13s,
    Dmaj9, D9,  Gmaj9, Gm6,
    // A2: Friendly banter
    Dmaj9, Bm9, Em9, A13s,
    Fsm9,  Bm9, Em9, A13,
    // B: Bridge (warm lush lift)
    Gmaj9, Gm6, Fsm9, B7s,
    Em9,   A13s, Dmaj9, A13s,
    // A3: Full groove back home
    Dmaj9, Bm9, Em9, Gm6,
    Fsm9,  Bm9, Em9, A13s
]

var rng = SeededRNG(state: 0x20261219_CAFEBEEF)
func humanTime(_ beats: Double, jitter: Double = 0.008) -> Double {
    beats * beatDur + rng.signed() * jitter
}
func clampVel(_ v: Double) -> UInt8 {
    UInt8(max(18, min(122, Int(round(v)))))
}
func swingBeat(_ b: Double) -> Double {
    // subtle 16th/8th bossa-jazz bounce on off-beat 8ths
    let frac = b - floor(b)
    if abs(frac - 0.5) < 0.02 { return b + 0.022 }
    return b
}

var rhodesEvs: [NoteEvent] = []
var gtrEvs: [NoteEvent] = []
var bassEvs: [NoteEvent] = []
var vibeEvs: [NoteEvent] = []
var kotoEvs: [NoteEvent] = []
var kalimbaEvs: [NoteEvent] = []
var padEvs: [NoteEvent] = []
var drumEvs: [NoteEvent] = []

// Helper to add a rolled Rhodes chord
func addRhodesChord(bar: Int, beat: Double, len: Double, chord: [UInt8], vel: Double) {
    let baseT = Double(bar) * 4.0 + beat
    for (idx, n) in chord.enumerated() {
        let roll = Double(idx) * 0.017
        rhodesEvs.append(NoteEvent(
            note: n,
            vel: clampVel(vel + Double(idx == chord.count - 1 ? 5 : -2) + rng.signed() * 4.5),
            start: max(0, humanTime(baseT, jitter: 0.005) + roll),
            dur: max(0.12, len * beatDur - roll + rng.signed() * 0.02),
            ch: 0
        ))
    }
}

// Helper for crisp bossa guitar chord strum
func addGtrComp(bar: Int, beat: Double, len: Double, chord: [UInt8], vel: Double, up: Bool = false) {
    let baseT = Double(bar) * 4.0 + swingBeat(beat)
    let ordered = up ? chord.reversed() : chord
    for (idx, n) in ordered.enumerated() {
        let roll = Double(idx) * 0.009
        gtrEvs.append(NoteEvent(
            note: n,
            vel: clampVel(vel + rng.signed() * 5.0),
            start: max(0, humanTime(baseT, jitter: 0.006) + roll),
            dur: max(0.08, len * beatDur),
            ch: 0
        ))
    }
}

// Helper for melody notes
func addMel(_ target: inout [NoteEvent], bar: Int, beat: Double, note: UInt8, len: Double, vel: Double, jitter: Double = 0.006) {
    let b = Double(bar) * 4.0 + swingBeat(beat)
    target.append(NoteEvent(
        note: note,
        vel: clampVel(vel + rng.signed() * 4.5),
        start: max(0, humanTime(b, jitter: jitter)),
        dur: max(0.08, len * beatDur),
        ch: 0
    ))
}

// --- 1. Rhythm Section: Rhodes, Guitar, Bass, Pad, Drums across all 32 bars ---
for bar in 0..<totalBars {
    let ch = chords[bar]
    let nextRoot = chords[(bar + 1) % totalBars].bassRoot
    let sec = bar / 8 // 0=A1, 1=A2, 2=B, 3=A3
    let inBar = bar % 8

    // Rhodes: warm velvety bossa-lounge voicings (slight variation per bar)
    if sec == 2 {
        // Bridge: airy long breathing chords
        addRhodesChord(bar: bar, beat: 0.0, len: 2.4, chord: ch.voicing, vel: 58)
        addRhodesChord(bar: bar, beat: 2.5, len: 1.4, chord: ch.voicing, vel: 48)
    } else if bar == 15 {
        // A2 turnaround split: Em -> A13
        addRhodesChord(bar: bar, beat: 0.0, len: 1.8, chord: ch.voicing, vel: 60)
        addRhodesChord(bar: bar, beat: 2.0, len: 1.85, chord: A13s.voicing, vel: 56)
    } else if bar == 31 {
        // Final bar opens sweetly into Bar 0 Dmaj9
        addRhodesChord(bar: bar, beat: 0.0, len: 1.9, chord: A13s.voicing, vel: 58)
        addRhodesChord(bar: bar, beat: 2.0, len: 1.8, chord: A13.voicing, vel: 52)
    } else if inBar % 2 == 0 {
        addRhodesChord(bar: bar, beat: 0.0, len: 1.9, chord: ch.voicing, vel: 60)
        addRhodesChord(bar: bar, beat: 2.5, len: 1.35, chord: ch.voicing, vel: 52)
    } else {
        addRhodesChord(bar: bar, beat: 0.0, len: 1.4, chord: ch.voicing, vel: 56)
        addRhodesChord(bar: bar, beat: 1.5, len: 1.35, chord: ch.voicing, vel: 50)
        addRhodesChord(bar: bar, beat: 3.0, len: 0.9, chord: ch.voicing, vel: 45)
    }

    // Hollow-body Jazz Guitar: subtle classic bossa 3-2 comp pattern
    let gVol = sec == 2 ? 44.0 : sec == 0 ? 48.0 : 54.0
    if inBar % 2 == 0 {
        addGtrComp(bar: bar, beat: 0.0, len: 0.65, chord: ch.gtrVoicing, vel: gVol)
        addGtrComp(bar: bar, beat: 1.5, len: 0.55, chord: ch.gtrVoicing, vel: gVol - 6, up: true)
        addGtrComp(bar: bar, beat: 3.0, len: 0.65, chord: ch.gtrVoicing, vel: gVol - 3)
    } else {
        addGtrComp(bar: bar, beat: 0.5, len: 0.5, chord: ch.gtrVoicing, vel: gVol - 5, up: true)
        addGtrComp(bar: bar, beat: 2.0, len: 0.65, chord: ch.gtrVoicing, vel: gVol - 1)
        if bar != 31 {
            addGtrComp(bar: bar, beat: 3.5, len: 0.4, chord: ch.gtrVoicing, vel: gVol - 9, up: true)
        }
    }

    // Acoustic Upright Bass: warm bossa root-fifth with tasty chromatic/stepwise pickups
    let b0 = Double(bar) * 4.0
    let approach: UInt8 = {
        if nextRoot > ch.bassRoot { return nextRoot - 1 }
        if nextRoot < ch.bassRoot { return nextRoot + 1 }
        return ch.bassFifth
    }()
    let rootHi = ch.bassRoot + 12 <= 52 ? ch.bassRoot + 12 : ch.bassRoot
    let bassVel = sec == 2 ? 72.0 : 80.0
    bassEvs.append(NoteEvent(note: ch.bassRoot, vel: clampVel(bassVel + rng.signed() * 4), start: max(0, humanTime(b0, jitter: 0.004)), dur: 1.35 * beatDur, ch: 0))
    bassEvs.append(NoteEvent(note: ch.bassRoot, vel: clampVel(bassVel - 22), start: humanTime(b0 + 1.5, jitter: 0.005), dur: 0.35 * beatDur, ch: 0))
    bassEvs.append(NoteEvent(note: ch.bassFifth, vel: clampVel(bassVel - 6 + rng.signed() * 4), start: humanTime(b0 + 2.0, jitter: 0.005), dur: 1.25 * beatDur, ch: 0))
    if inBar == 3 || inBar == 7 {
        // smooth walking lead-in into next phrase
        bassEvs.append(NoteEvent(note: approach, vel: clampVel(bassVel - 12), start: humanTime(b0 + 3.5, jitter: 0.005), dur: 0.45 * beatDur, ch: 0))
    } else if inBar % 2 == 1 {
        bassEvs.append(NoteEvent(note: rootHi, vel: clampVel(bassVel - 18), start: humanTime(b0 + 3.5, jitter: 0.005), dur: 0.42 * beatDur, ch: 0))
    } else {
        bassEvs.append(NoteEvent(note: ch.bassFifth, vel: clampVel(bassVel - 24), start: humanTime(b0 + 3.5, jitter: 0.005), dur: 0.35 * beatDur, ch: 0))
    }

    // Warm Pad: ultra-soft velvet breath in Bridge (B) and gentle warmth in A3
    if sec == 2 || (sec == 3 && inBar < 6) {
        let pVel = sec == 2 ? 42.0 : 28.0
        for n in ch.padVoicing {
            padEvs.append(NoteEvent(note: n, vel: clampVel(pVel), start: max(0, b0 * beatDur), dur: 3.92 * beatDur, ch: 0))
        }
    }

    // Brush Kit (program 40): soft bossa groove with real dynamic feel
    // GM drum notes: 36 kick, 37 sidestick/rim, 38 brush tap, 40 brush swirl, 42 closed hat, 44 pedal hat, 70 maracas/shaker
    let dKick: Double = sec == 2 ? 52 : 66
    let dRim: Double  = sec == 2 ? 38 : 50
    let dHat: Double  = sec == 0 ? 32 : sec == 2 ? 26 : 38

    // Classic bossa kick (gentle heart-thump on 1, &2, 3, &4)
    for (kb, kv) in [(0.0, dKick), (1.5, dKick - 14), (2.0, dKick - 5), (3.5, dKick - 16)] {
        if sec == 2 && kb == 1.5 { continue }
        drumEvs.append(NoteEvent(note: 36, vel: clampVel(kv + rng.signed() * 4), start: max(0, humanTime(b0 + kb, jitter: 0.005)), dur: 0.25, ch: 9))
    }

    // Bossa sidestick (2-bar clave pattern)
    let rimBeats: [Double] = (bar % 2 == 0) ? [0.0, 1.5, 3.0] : [0.5, 2.0, 3.5]
    for (ri, rb) in rimBeats.enumerated() {
        if bar % 2 == 0 && ri == 0 { continue } // let beat 1 breathe
        if bar == 31 && rb == 3.5 { continue }  // clean breath into bar 0
        let rv = dRim + (rb == 3.0 || rb == 2.0 ? 5.0 : -4.0)
        drumEvs.append(NoteEvent(note: 37, vel: clampVel(rv + rng.signed() * 5), start: humanTime(b0 + swingBeat(rb), jitter: 0.006), dur: 0.14, ch: 9))
    }

    // Soft feathered brush hi-hat / shaker on 8ths (velocity accented down/up)
    for step in 0..<8 {
        let sb = Double(step) * 0.5
        if bar == 31 && step == 7 { continue }
        let accent = (step % 2 == 0) ? 4.0 : -8.0
        let hatNote: UInt8 = (step % 4 == 2 && sec != 2) ? 44 : 42
        drumEvs.append(NoteEvent(note: hatNote, vel: clampVel(dHat + accent + rng.signed() * 4), start: max(0, humanTime(b0 + swingBeat(sb), jitter: 0.007)), dur: 0.10, ch: 9))
    }

    // Delicate shaker texture in A2 & A3
    if sec == 1 || sec == 3 {
        for s16 in 0..<16 {
            let sb = Double(s16) * 0.25
            let sv = (s16 % 4 == 0 ? 32.0 : s16 % 2 == 0 ? 25.0 : 19.0) + rng.signed() * 3.0
            drumEvs.append(NoteEvent(note: 70, vel: clampVel(sv), start: max(0, humanTime(b0 + sb, jitter: 0.006)), dur: 0.06, ch: 9))
        }
    }

    // Tasteful tiny brush swirl turnaround at end of every 8-bar section
    if inBar == 7 {
        drumEvs.append(NoteEvent(note: 40, vel: clampVel(44), start: humanTime(b0 + 3.0, jitter: 0.004), dur: 0.35, ch: 9))
    }
}

// --- 2. Catchy, Relaxed, East-Asian-Lounge Melody (Vibraphone + Koto + Kalimba interplay) ---
// Carefully verified chord-tone & pentatonic harmony — zero clashes, generous breathing space!

// Section A1 (Bars 0–7): Memorable breezy main hook on warm Vibraphone
// Bar 0 (Dmaj9): F#5 - E5 - D5, rest, A4 - B4
addMel(&vibeEvs, bar: 0, beat: 0.5, note: 78, len: 0.9, vel: 72)
addMel(&vibeEvs, bar: 0, beat: 1.5, note: 76, len: 0.5, vel: 64)
addMel(&vibeEvs, bar: 0, beat: 2.0, note: 74, len: 1.1, vel: 68)
addMel(&vibeEvs, bar: 0, beat: 3.5, note: 69, len: 0.45, vel: 58)
// Bar 1 (Bm9): C#5 - A4, breathing, F#4 - A4 - D5
addMel(&vibeEvs, bar: 1, beat: 0.0, note: 73, len: 1.2, vel: 70)
addMel(&vibeEvs, bar: 1, beat: 1.5, note: 69, len: 1.1, vel: 60)
addMel(&vibeEvs, bar: 1, beat: 3.0, note: 71, len: 0.45, vel: 58)
addMel(&vibeEvs, bar: 1, beat: 3.5, note: 74, len: 0.45, vel: 62)
// Bar 2 (Em9): E5 - D5 - B4 - G4
addMel(&vibeEvs, bar: 2, beat: 0.0, note: 76, len: 1.35, vel: 72)
addMel(&vibeEvs, bar: 2, beat: 1.5, note: 74, len: 0.85, vel: 64)
addMel(&vibeEvs, bar: 2, beat: 2.5, note: 71, len: 1.2, vel: 62)
// Bar 3 (A13sus4): F#5 - E5 (let rest breathe!)
addMel(&vibeEvs, bar: 3, beat: 0.5, note: 78, len: 0.55, vel: 66)
addMel(&vibeEvs, bar: 3, beat: 1.0, note: 76, len: 1.9, vel: 64)
addMel(&kalimbaEvs, bar: 3, beat: 3.0, note: 74, len: 0.5, vel: 58)
addMel(&kalimbaEvs, bar: 3, beat: 3.5, note: 76, len: 0.5, vel: 62)

// Bar 4 (Dmaj9): A5 - F#5 - E5 - D5
addMel(&vibeEvs, bar: 4, beat: 0.0, note: 81, len: 0.85, vel: 74)
addMel(&vibeEvs, bar: 4, beat: 1.0, note: 78, len: 0.8, vel: 68)
addMel(&vibeEvs, bar: 4, beat: 2.0, note: 76, len: 0.5, vel: 62)
addMel(&vibeEvs, bar: 4, beat: 2.5, note: 74, len: 1.3, vel: 68)
// Bar 5 (D9): C5! (blueish sunlit lift into Gmaj9!) - A4 - D5 - E5
addMel(&vibeEvs, bar: 5, beat: 0.5, note: 72, len: 1.0, vel: 68)
addMel(&vibeEvs, bar: 5, beat: 1.5, note: 69, len: 0.85, vel: 60)
addMel(&vibeEvs, bar: 5, beat: 2.5, note: 74, len: 0.5, vel: 62)
addMel(&vibeEvs, bar: 5, beat: 3.0, note: 76, len: 0.9, vel: 66)
// Bar 6 (Gmaj9): F#5 - D5 - B4 - A4
addMel(&vibeEvs, bar: 6, beat: 0.0, note: 78, len: 1.3, vel: 74)
addMel(&vibeEvs, bar: 6, beat: 1.5, note: 74, len: 0.85, vel: 66)
addMel(&vibeEvs, bar: 6, beat: 2.5, note: 71, len: 0.65, vel: 60)
addMel(&vibeEvs, bar: 6, beat: 3.25, note: 69, len: 0.65, vel: 58)
// Bar 7 (Gm6 — sweet sigh! Avoid F#; use G, A, Bb, D, E)
addMel(&vibeEvs, bar: 7, beat: 0.0, note: 70, len: 1.4, vel: 70) // Bb4 over Gm6 = pure velvet!
addMel(&vibeEvs, bar: 7, beat: 1.5, note: 74, len: 0.9, vel: 64)
addMel(&vibeEvs, bar: 7, beat: 2.5, note: 76, len: 0.9, vel: 62)
// Subtle koto pentatonic flourish into A2
addMel(&kotoEvs, bar: 7, beat: 3.0, note: 62, len: 0.4, vel: 48)
addMel(&kotoEvs, bar: 7, beat: 3.25, note: 64, len: 0.4, vel: 52)
addMel(&kotoEvs, bar: 7, beat: 3.5, note: 67, len: 0.4, vel: 56)
addMel(&kotoEvs, bar: 7, beat: 3.75, note: 69, len: 0.5, vel: 60)

// Section A2 (Bars 8–15): Variation + delicate Koto call-and-response!
addMel(&vibeEvs, bar: 8, beat: 0.0, note: 78, len: 1.0, vel: 74)
addMel(&vibeEvs, bar: 8, beat: 1.25, note: 81, len: 0.7, vel: 70)
addMel(&vibeEvs, bar: 8, beat: 2.0, note: 76, len: 1.2, vel: 68)
addMel(&kotoEvs, bar: 8, beat: 3.0, note: 74, len: 0.5, vel: 58)
addMel(&kotoEvs, bar: 8, beat: 3.5, note: 73, len: 0.5, vel: 62)

addMel(&vibeEvs, bar: 9, beat: 0.5, note: 74, len: 1.1, vel: 70)
addMel(&vibeEvs, bar: 9, beat: 2.0, note: 73, len: 0.9, vel: 64)
addMel(&vibeEvs, bar: 9, beat: 3.0, note: 69, len: 0.9, vel: 60)
addMel(&kotoEvs, bar: 9, beat: 3.5, note: 78, len: 0.6, vel: 56)

addMel(&vibeEvs, bar: 10, beat: 0.0, note: 76, len: 0.85, vel: 72)
addMel(&vibeEvs, bar: 10, beat: 1.0, note: 79, len: 0.9, vel: 72) // G5 over Em9
addMel(&vibeEvs, bar: 10, beat: 2.0, note: 78, len: 0.85, vel: 68)
addMel(&vibeEvs, bar: 10, beat: 3.0, note: 74, len: 0.9, vel: 62)

addMel(&vibeEvs, bar: 11, beat: 0.0, note: 76, len: 1.8, vel: 70)
addMel(&kalimbaEvs, bar: 11, beat: 2.0, note: 71, len: 0.45, vel: 58)
addMel(&kalimbaEvs, bar: 11, beat: 2.5, note: 74, len: 0.45, vel: 62)
addMel(&kalimbaEvs, bar: 11, beat: 3.0, note: 76, len: 0.55, vel: 66)
addMel(&kalimbaEvs, bar: 11, beat: 3.5, note: 78, len: 0.5, vel: 64)

// Bar 12 (F#m9): sweet soaring E5 - C#5 - A4 - B4
addMel(&vibeEvs, bar: 12, beat: 0.0, note: 76, len: 1.2, vel: 74)
addMel(&vibeEvs, bar: 12, beat: 1.5, note: 73, len: 0.85, vel: 66)
addMel(&vibeEvs, bar: 12, beat: 2.5, note: 69, len: 1.1, vel: 62)
addMel(&kotoEvs, bar: 12, beat: 3.5, note: 81, len: 0.6, vel: 56)

// Bar 13 (Bm9): D5 - F#5 - A5 - F#5
addMel(&vibeEvs, bar: 13, beat: 0.5, note: 74, len: 0.65, vel: 68)
addMel(&vibeEvs, bar: 13, beat: 1.25, note: 78, len: 0.7, vel: 72)
addMel(&vibeEvs, bar: 13, beat: 2.0, note: 81, len: 1.0, vel: 74)
addMel(&vibeEvs, bar: 13, beat: 3.25, note: 78, len: 0.65, vel: 66)

// Bar 14 (Em9): G5 - F#5 - E5 - D5
addMel(&vibeEvs, bar: 14, beat: 0.0, note: 79, len: 0.9, vel: 72)
addMel(&vibeEvs, bar: 14, beat: 1.0, note: 78, len: 0.9, vel: 68)
addMel(&vibeEvs, bar: 14, beat: 2.0, note: 76, len: 0.9, vel: 66)
addMel(&vibeEvs, bar: 14, beat: 3.0, note: 74, len: 0.9, vel: 62)

// Bar 15 (A13): E5 - C#5 -> gentle descending koto sweep into Bridge Gmaj9
addMel(&vibeEvs, bar: 15, beat: 0.0, note: 76, len: 1.2, vel: 70)
addMel(&vibeEvs, bar: 15, beat: 1.5, note: 73, len: 1.0, vel: 64)
addMel(&kotoEvs, bar: 15, beat: 2.75, note: 66, len: 0.4, vel: 54)
addMel(&kotoEvs, bar: 15, beat: 3.0, note: 69, len: 0.4, vel: 58)
addMel(&kotoEvs, bar: 15, beat: 3.25, note: 71, len: 0.4, vel: 60)
addMel(&kotoEvs, bar: 15, beat: 3.5, note: 74, len: 0.5, vel: 64)

// Section B (Bars 16–23): Dreamy Teahouse Bridge (Koto + soft Kalimba lead over warm pad!)
// Bar 16 (Gmaj9): bright luminous B5 / A5 / F#5 delicate pluck
addMel(&kotoEvs, bar: 16, beat: 0.0, note: 83, len: 1.4, vel: 72) // B5
addMel(&kotoEvs, bar: 16, beat: 1.5, note: 81, len: 0.9, vel: 66)
addMel(&kotoEvs, bar: 16, beat: 2.5, note: 78, len: 1.4, vel: 68)
// Bar 17 (Gm6): D5 - E5 - G5 - Bb5 (gentle emotional turn! zero F#)
addMel(&kotoEvs, bar: 17, beat: 0.5, note: 74, len: 0.8, vel: 64)
addMel(&kotoEvs, bar: 17, beat: 1.5, note: 76, len: 0.6, vel: 64)
addMel(&kotoEvs, bar: 17, beat: 2.25, note: 79, len: 0.85, vel: 68)
addMel(&vibeEvs, bar: 17, beat: 3.0, note: 82, len: 0.9, vel: 62) // Bb5 warm glow!
// Bar 18 (F#m9): A5 - F#5 - E5 - C#5
addMel(&kotoEvs, bar: 18, beat: 0.0, note: 81, len: 1.2, vel: 72)
addMel(&kotoEvs, bar: 18, beat: 1.5, note: 78, len: 0.8, vel: 66)
addMel(&kotoEvs, bar: 18, beat: 2.5, note: 76, len: 0.7, vel: 62)
addMel(&kotoEvs, bar: 18, beat: 3.25, note: 73, len: 0.7, vel: 60)
// Bar 19 (B11): F#5 - E5 - D5 - A4
addMel(&vibeEvs, bar: 19, beat: 0.0, note: 78, len: 1.1, vel: 68)
addMel(&vibeEvs, bar: 19, beat: 1.5, note: 76, len: 0.9, vel: 64)
addMel(&vibeEvs, bar: 19, beat: 2.5, note: 74, len: 1.3, vel: 60)
// Bar 20 (Em9): G5 - B5 - A5 - G5
addMel(&vibeEvs, bar: 20, beat: 0.0, note: 79, len: 0.9, vel: 70)
addMel(&vibeEvs, bar: 20, beat: 1.0, note: 83, len: 1.0, vel: 72)
addMel(&vibeEvs, bar: 20, beat: 2.25, note: 81, len: 0.8, vel: 66)
addMel(&vibeEvs, bar: 20, beat: 3.25, note: 79, len: 0.7, vel: 62)
// Bar 21 (A13sus4): F#5 - E5 - D5 - B4
addMel(&kalimbaEvs, bar: 21, beat: 0.0, note: 78, len: 0.8, vel: 66)
addMel(&kalimbaEvs, bar: 21, beat: 1.0, note: 76, len: 0.8, vel: 64)
addMel(&kalimbaEvs, bar: 21, beat: 2.0, note: 74, len: 0.9, vel: 62)
addMel(&kalimbaEvs, bar: 21, beat: 3.0, note: 71, len: 0.9, vel: 58)
// Bar 22 (Dmaj9): F#5 - A5 - D6 shimmer!
addMel(&kotoEvs, bar: 22, beat: 0.0, note: 66, len: 0.45, vel: 52)
addMel(&kotoEvs, bar: 22, beat: 0.25, note: 69, len: 0.45, vel: 56)
addMel(&kotoEvs, bar: 22, beat: 0.5, note: 74, len: 0.5, vel: 62)
addMel(&kotoEvs, bar: 22, beat: 1.0, note: 78, len: 1.2, vel: 68)
addMel(&vibeEvs, bar: 22, beat: 2.5, note: 81, len: 1.4, vel: 68)
// Bar 23 (A13sus4): gentle rising invite back to A3
addMel(&vibeEvs, bar: 23, beat: 0.5, note: 79, len: 0.9, vel: 64)
addMel(&vibeEvs, bar: 23, beat: 1.5, note: 76, len: 0.9, vel: 62)
addMel(&kotoEvs, bar: 23, beat: 2.75, note: 74, len: 0.4, vel: 56)
addMel(&kotoEvs, bar: 23, beat: 3.0, note: 76, len: 0.4, vel: 60)
addMel(&kotoEvs, bar: 23, beat: 3.5, note: 78, len: 0.5, vel: 66)

// Section A3 (Bars 24–31): Full warm groove, playful reprise & smooth seamless turnaround!
addMel(&vibeEvs, bar: 24, beat: 0.5, note: 78, len: 0.9, vel: 76)
addMel(&vibeEvs, bar: 24, beat: 1.5, note: 76, len: 0.5, vel: 68)
addMel(&vibeEvs, bar: 24, beat: 2.0, note: 74, len: 1.1, vel: 72)
addMel(&vibeEvs, bar: 24, beat: 3.5, note: 69, len: 0.45, vel: 62)
addMel(&kalimbaEvs, bar: 24, beat: 2.0, note: 66, len: 0.7, vel: 54) // sweet subtle harmony third

addMel(&vibeEvs, bar: 25, beat: 0.0, note: 73, len: 1.2, vel: 74)
addMel(&vibeEvs, bar: 25, beat: 1.5, note: 69, len: 1.0, vel: 64)
addMel(&kotoEvs, bar: 25, beat: 3.0, note: 74, len: 0.45, vel: 58)
addMel(&kotoEvs, bar: 25, beat: 3.5, note: 76, len: 0.45, vel: 62)

addMel(&vibeEvs, bar: 26, beat: 0.0, note: 79, len: 0.85, vel: 74)
addMel(&vibeEvs, bar: 26, beat: 1.0, note: 76, len: 0.9, vel: 70)
addMel(&vibeEvs, bar: 26, beat: 2.0, note: 74, len: 0.9, vel: 66)
addMel(&vibeEvs, bar: 26, beat: 3.0, note: 71, len: 0.9, vel: 62)

// Bar 27 (Gm6 — heartwarming sigh)
addMel(&vibeEvs, bar: 27, beat: 0.0, note: 70, len: 1.35, vel: 72)
addMel(&vibeEvs, bar: 27, beat: 1.5, note: 74, len: 0.9, vel: 66)
addMel(&vibeEvs, bar: 27, beat: 2.5, note: 76, len: 1.2, vel: 66)
addMel(&kalimbaEvs, bar: 27, beat: 0.0, note: 79, len: 0.8, vel: 56)

// Bar 28 (F#m9)
addMel(&vibeEvs, bar: 28, beat: 0.0, note: 81, len: 1.0, vel: 74)
addMel(&vibeEvs, bar: 28, beat: 1.25, note: 78, len: 0.8, vel: 68)
addMel(&vibeEvs, bar: 28, beat: 2.25, note: 76, len: 0.8, vel: 66)
addMel(&vibeEvs, bar: 28, beat: 3.25, note: 73, len: 0.7, vel: 62)

// Bar 29 (Bm9)
addMel(&vibeEvs, bar: 29, beat: 0.5, note: 74, len: 0.9, vel: 70)
addMel(&vibeEvs, bar: 29, beat: 1.5, note: 73, len: 0.8, vel: 64)
addMel(&vibeEvs, bar: 29, beat: 2.5, note: 71, len: 1.2, vel: 64)
addMel(&kotoEvs, bar: 29, beat: 3.5, note: 69, len: 0.5, vel: 56)

// Bar 30 (Em9)
addMel(&vibeEvs, bar: 30, beat: 0.0, note: 76, len: 1.1, vel: 72)
addMel(&vibeEvs, bar: 30, beat: 1.5, note: 74, len: 0.9, vel: 66)
addMel(&vibeEvs, bar: 30, beat: 2.5, note: 71, len: 1.2, vel: 62)

// Bar 31 (A13sus4 -> A13 — silky open resolution back to Bar 0 Dmaj9 beat 0.5 F#5!)
addMel(&vibeEvs, bar: 31, beat: 0.0, note: 74, len: 1.1, vel: 66)
addMel(&vibeEvs, bar: 31, beat: 1.5, note: 73, len: 1.2, vel: 64)
addMel(&kalimbaEvs, bar: 31, beat: 3.0, note: 69, len: 0.5, vel: 52)
addMel(&kalimbaEvs, bar: 31, beat: 3.5, note: 76, len: 0.5, vel: 56)

// Helper: simple pan + mix with reverb send
func mixStem(
    masterL: inout [Float], masterR: inout [Float],
    revL: inout [Float], revR: inout [Float],
    stemL: [Float], stemR: [Float],
    gain: Float, pan: Float, revSend: Float
) {
    let gL = gain * sqrt(0.5 * (1.0 - pan))
    let gR = gain * sqrt(0.5 * (1.0 + pan))
    let rL = gL * revSend
    let rR = gR * revSend
    let n = min(masterL.count, stemL.count)
    for i in 0..<n {
        let l = stemL[i] * gL
        let r = stemR[i] * gR
        masterL[i] += l
        masterR[i] += r
        revL[i] += stemL[i] * rL
        revR[i] += stemR[i] * rR
    }
}

print("Rendering stems (\(totalBars) bars = \(String(format: "%.2f", Double(totalBars)*barDur))s loop + \(tailBars) bar tail)...")
let melodicMSB = UInt8(kAUSampler_DefaultMelodicBankMSB)
let drumMSB = UInt8(kAUSampler_DefaultPercussionBankMSB)

var (rhL, rhR) = try renderStem(program: 4, bankMSB: melodicMSB, events: rhodesEvs, totalFrames: renderFrames)
applyFilters(&rhL, &rhR, [
    Biquad.highpass(sr: sampleRate, freq: 110),
    Biquad.lowpass(sr: sampleRate, freq: 4200, q: 0.7),
    Biquad.peaking(sr: sampleRate, freq: 2400, q: 1.2, gainDB: -2.0)
])
// Subtle Rhodes stereo auto-pan tremolo (gentle, cozy)
for i in 0..<rhL.count {
    let t = Double(i) / sampleRate
    let lfo = Float(sin(2.0 * .pi * 1.9 * t) * 0.14)
    rhL[i] *= (1.0 - lfo)
    rhR[i] *= (1.0 + lfo)
}

var (gtL, gtR) = try renderStem(program: 26, bankMSB: melodicMSB, events: gtrEvs, totalFrames: renderFrames)
applyFilters(&gtL, &gtR, [
    Biquad.highpass(sr: sampleRate, freq: 160),
    Biquad.lowpass(sr: sampleRate, freq: 4800, q: 0.7),
    Biquad.peaking(sr: sampleRate, freq: 2100, q: 1.0, gainDB: -2.2)
])

var (bsL, bsR) = try renderStem(program: 32, bankMSB: melodicMSB, events: bassEvs, totalFrames: renderFrames)
applyFilters(&bsL, &bsR, [
    Biquad.highpass(sr: sampleRate, freq: 38),
    Biquad.lowShelf(sr: sampleRate, freq: 95, gainDB: 1.8),
    Biquad.lowpass(sr: sampleRate, freq: 880, q: 0.7)
])

var (vbL, vbR) = try renderStem(program: 11, bankMSB: melodicMSB, events: vibeEvs, totalFrames: renderFrames)
applyFilters(&vbL, &vbR, [
    Biquad.highpass(sr: sampleRate, freq: 240),
    Biquad.lowpass(sr: sampleRate, freq: 6500, q: 0.7),
    Biquad.peaking(sr: sampleRate, freq: 3200, q: 1.0, gainDB: -1.8)
])

var (ktL, ktR) = try renderStem(program: 107, bankMSB: melodicMSB, events: kotoEvs, totalFrames: renderFrames)
applyFilters(&ktL, &ktR, [
    Biquad.highpass(sr: sampleRate, freq: 280),
    Biquad.lowpass(sr: sampleRate, freq: 5800, q: 0.75),
    Biquad.peaking(sr: sampleRate, freq: 2600, q: 1.1, gainDB: -2.8)
])

var (klL, klR) = try renderStem(program: 108, bankMSB: melodicMSB, events: kalimbaEvs, totalFrames: renderFrames)
applyFilters(&klL, &klR, [
    Biquad.highpass(sr: sampleRate, freq: 260),
    Biquad.lowpass(sr: sampleRate, freq: 6000, q: 0.7)
])

var (pdL, pdR) = try renderStem(program: 89, bankMSB: melodicMSB, events: padEvs, totalFrames: renderFrames)
applyFilters(&pdL, &pdR, [
    Biquad.highpass(sr: sampleRate, freq: 180),
    Biquad.lowpass(sr: sampleRate, freq: 2200, q: 0.7)
])

var (drL, drR) = try renderStem(program: 40, bankMSB: drumMSB, events: drumEvs, totalFrames: renderFrames)
applyFilters(&drL, &drR, [
    Biquad.highpass(sr: sampleRate, freq: 42),
    Biquad.peaking(sr: sampleRate, freq: 320, q: 1.2, gainDB: -2.0),
    Biquad.highShelf(sr: sampleRate, freq: 7500, gainDB: 1.5)
])

// Mix onto stereo bus + reverb send bus
var mixL = Array(repeating: Float(0), count: renderFrames)
var mixR = Array(repeating: Float(0), count: renderFrames)
var sendL = Array(repeating: Float(0), count: renderFrames)
var sendR = Array(repeating: Float(0), count: renderFrames)

mixStem(masterL: &mixL, masterR: &mixR, revL: &sendL, revR: &sendR, stemL: rhL, stemR: rhR, gain: 0.92, pan: -0.18, revSend: 0.24)
mixStem(masterL: &mixL, masterR: &mixR, revL: &sendL, revR: &sendR, stemL: gtL, stemR: gtR, gain: 0.78, pan:  0.34, revSend: 0.20)
mixStem(masterL: &mixL, masterR: &mixR, revL: &sendL, revR: &sendR, stemL: bsL, stemR: bsR, gain: 1.12, pan:  0.00, revSend: 0.00)
mixStem(masterL: &mixL, masterR: &mixR, revL: &sendL, revR: &sendR, stemL: vbL, stemR: vbR, gain: 0.88, pan:  0.14, revSend: 0.34)
mixStem(masterL: &mixL, masterR: &mixR, revL: &sendL, revR: &sendR, stemL: ktL, stemR: ktR, gain: 0.66, pan: -0.32, revSend: 0.36)
mixStem(masterL: &mixL, masterR: &mixR, revL: &sendL, revR: &sendR, stemL: klL, stemR: klR, gain: 0.62, pan:  0.28, revSend: 0.28)
mixStem(masterL: &mixL, masterR: &mixR, revL: &sendL, revR: &sendR, stemL: pdL, stemR: pdR, gain: 0.34, pan:  0.00, revSend: 0.45)
mixStem(masterL: &mixL, masterR: &mixR, revL: &sendL, revR: &sendR, stemL: drL, stemR: drR, gain: 0.92, pan:  0.04, revSend: 0.14)

print("Applying lush stereo plate reverb...")
let (wetL, wetR) = processReverb(inL: sendL, inR: sendR, sr: sampleRate)
for i in 0..<renderFrames {
    mixL[i] += wetL[i] * 0.78
    mixR[i] += wetR[i] * 0.78
}

// Circular tail wrap for 100% seamless looping!
var loopL = Array(mixL[0..<loopFrames])
var loopR = Array(mixR[0..<loopFrames])
for i in 0..<tailFrames {
    let fadeOut = Float(1.0 - Double(i) / Double(tailFrames))
    loopL[i] += mixL[loopFrames + i] * fadeOut
    loopR[i] += mixR[loopFrames + i] * fadeOut
}

// Gentle mastering EQ (room for Mandarin speech lines & clay chip SFX)
applyFilters(&loopL, &loopR, [
    Biquad.highpass(sr: sampleRate, freq: 34, q: 0.707),
    Biquad.lowShelf(sr: sampleRate, freq: 115, gainDB: 1.0),
    Biquad.peaking(sr: sampleRate, freq: 2300, q: 1.0, gainDB: -2.2),
    Biquad.highShelf(sr: sampleRate, freq: 10500, gainDB: 1.6)
])

// Smooth RMS normalization + soft analog glue saturation + peak ceiling (-1.5 dBFS)
var sumSq: Double = 0
for i in 0..<loopFrames {
    sumSq += Double(loopL[i] * loopL[i] + loopR[i] * loopR[i])
}
let rms = sqrt(sumSq / Double(loopFrames * 2))
let targetRMS = pow(10.0, -16.8 / 20.0) // ~0.144, warm and cozy
let preGain = Float(targetRMS / max(rms, 1e-6))

let ceilPeak: Float = pow(10.0, -1.5 / 20.0) // ~0.841
var peak: Float = 0
for i in 0..<loopFrames {
    // Gentle soft clip only on hot peaks
    let xL = loopL[i] * preGain
    let xR = loopR[i] * preGain
    let sL = Float(tanh(Double(xL) * 0.92) / 0.92)
    let sR = Float(tanh(Double(xR) * 0.92) / 0.92)
    loopL[i] = sL
    loopR[i] = sR
    peak = max(peak, max(abs(sL), abs(sR)))
}
if peak > ceilPeak {
    let trim = ceilPeak / peak
    for i in 0..<loopFrames {
        loopL[i] *= trim
        loopR[i] *= trim
    }
    peak = ceilPeak
}

// Re-measure final RMS
sumSq = 0
for i in 0..<loopFrames {
    sumSq += Double(loopL[i] * loopL[i] + loopR[i] * loopR[i])
}
let finalRMS = sqrt(sumSq / Double(loopFrames * 2))

// Tiny 4ms de-click crossfade at loop seam
let seam = Int(0.004 * sampleRate)
for i in 0..<seam {
    let a = Float(i) / Float(seam)
    let endIdx = loopFrames - seam + i
    let oldEndL = loopL[endIdx], oldEndR = loopR[endIdx]
    loopL[endIdx] = oldEndL * (1.0 - a) + loopL[0] * a
    loopR[endIdx] = oldEndR * (1.0 - a) + loopR[0] * a
}

let outPath = "docs/zhajinhua-audio-v2/audio/teahouse.wav"
try saveWAV(path: outPath, left: loopL, right: loopR)
print(String(format: "Saved %@ (%.2fs, peak=%.1fdB, rms=%.1fdB)", outPath, Double(loopFrames)/sampleRate, 20*log10(peak), 20*log10(finalRMS)))
