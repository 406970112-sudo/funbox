import Foundation
import AVFoundation
import AudioToolbox

// MARK: - Utilities
struct RNG {
    var s: UInt64
    mutating func next() -> Double {
        s = s &* 6364136223846793005 &+ 1442695040888963407
        return Double((s >> 11) & ((1 << 53) - 1)) / Double(1 << 53)
    }
    mutating func white() -> Double { next() * 2.0 - 1.0 }
}

final class Biquad {
    var b0 = 1.0, b1 = 0.0, b2 = 0.0, a1 = 0.0, a2 = 0.0
    var x1 = 0.0, x2 = 0.0, y1 = 0.0, y2 = 0.0

    func setLowpass(sr: Double, freq: Double, q: Double = 0.7071) {
        let f = max(20, min(sr * 0.45, freq))
        let w = 2.0 * .pi * f / sr
        let alpha = sin(w) / (2.0 * q)
        let c = cos(w), a0 = 1.0 + alpha
        b0 = ((1.0 - c) * 0.5) / a0; b1 = (1.0 - c) / a0; b2 = b0
        a1 = (-2.0 * c) / a0; a2 = (1.0 - alpha) / a0
    }
    func setHighpass(sr: Double, freq: Double, q: Double = 0.7071) {
        let f = max(20, min(sr * 0.45, freq))
        let w = 2.0 * .pi * f / sr
        let alpha = sin(w) / (2.0 * q)
        let c = cos(w), a0 = 1.0 + alpha
        b0 = ((1.0 + c) * 0.5) / a0; b1 = -(1.0 + c) / a0; b2 = b0
        a1 = (-2.0 * c) / a0; a2 = (1.0 - alpha) / a0
    }
    func setBandpass(sr: Double, freq: Double, q: Double = 1.0) {
        let f = max(20, min(sr * 0.45, freq))
        let w = 2.0 * .pi * f / sr
        let alpha = sin(w) / (2.0 * q)
        let c = cos(w), a0 = 1.0 + alpha
        b0 = alpha / a0; b1 = 0; b2 = -alpha / a0
        a1 = (-2.0 * c) / a0; a2 = (1.0 - alpha) / a0
    }
    func setPeaking(sr: Double, freq: Double, q: Double, gainDB: Double) {
        let A = pow(10.0, gainDB / 40.0)
        let f = max(20, min(sr * 0.45, freq))
        let w = 2.0 * .pi * f / sr
        let alpha = sin(w) / (2.0 * q)
        let c = cos(w), a0 = 1.0 + alpha / A
        b0 = (1.0 + alpha * A) / a0; b1 = (-2.0 * c) / a0; b2 = (1.0 - alpha * A) / a0
        a1 = (-2.0 * c) / a0; a2 = (1.0 - alpha / A) / a0
    }
    @inline(__always)
    func tick(_ x: Double) -> Double {
        let y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2
        x2 = x1; x1 = x; y2 = y1; y1 = y
        return y
    }
}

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

let SR: Double = 44100.0
let dlsURL = URL(fileURLWithPath: "/System/Library/Components/CoreAudio.component/Contents/Resources/gs_instruments.dls")
let outDir = "docs/zhajinhua-audio-v2/audio"

struct Buffer2 {
    var L: [Float]
    var R: [Float]
    init(_ dur: Double) {
        let n = Int(round(dur * SR))
        L = Array(repeating: 0, count: n)
        R = Array(repeating: 0, count: n)
    }
    init(_ l: [Float], _ r: [Float]) { L = l; R = r }
    mutating func add(_ idx: Int, _ mono: Double, pan: Double = 0.0) {
        if idx < 0 || idx >= L.count { return }
        let gL = sqrt(0.5 * (1.0 - max(-1, min(1, pan))))
        let gR = sqrt(0.5 * (1.0 + max(-1, min(1, pan))))
        L[idx] += Float(mono * gL)
        R[idx] += Float(mono * gR)
    }
    mutating func mixIn(_ other: Buffer2, gain: Float = 1.0, offsetSec: Double = 0.0, pan: Double = 0.0) {
        let off = Int(round(offsetSec * SR))
        let gL = Float(sqrt(0.5 * (1.0 - max(-1, min(1, pan))))) * gain * 1.4142
        let gR = Float(sqrt(0.5 * (1.0 + max(-1, min(1, pan))))) * gain * 1.4142
        for i in 0..<other.L.count {
            let j = i + off
            if j >= 0 && j < L.count {
                L[j] += other.L[i] * gL
                R[j] += other.R[i] * gR
            }
        }
    }
    mutating func addRoomReverb(wet: Float, fb: Float = 0.70, damp: Float = 0.42) {
        let csL = [1116, 1188, 1277, 1356].map { Comb($0, fb: fb, d: damp) }
        let csR = [1139, 1211, 1300, 1379].map { Comb($0, fb: fb, d: damp) }
        let asL = [225, 341].map { Allpass($0, g: 0.5) }
        let asR = [243, 361].map { Allpass($0, g: 0.5) }
        let hp = Biquad(); hp.setHighpass(sr: SR, freq: 200)
        let lp = Biquad(); lp.setLowpass(sr: SR, freq: 5800)
        for i in 0..<L.count {
            let m = Float(lp.tick(hp.tick(Double(L[i] + R[i]) * 0.5)))
            var ol: Float = 0, orr: Float = 0
            for c in csL { ol += c.tick(m * 0.35) }
            for c in csR { orr += c.tick(m * 0.35) }
            for a in asL { ol = a.tick(ol) }
            for a in asR { orr = a.tick(orr) }
            L[i] += ol * wet
            R[i] += orr * wet
        }
    }
    mutating func filter(hp: Double? = nil, lp: Double? = nil, peak: (Double, Double, Double)? = nil) {
        let hL = Biquad(), hR = Biquad(), lL = Biquad(), lR = Biquad(), pL = Biquad(), pR = Biquad()
        if let f = hp { hL.setHighpass(sr: SR, freq: f); hR.setHighpass(sr: SR, freq: f) }
        if let f = lp { lL.setLowpass(sr: SR, freq: f); lR.setLowpass(sr: SR, freq: f) }
        if let (f, q, g) = peak { pL.setPeaking(sr: SR, freq: f, q: q, gainDB: g); pR.setPeaking(sr: SR, freq: f, q: q, gainDB: g) }
        for i in 0..<L.count {
            var vl = Double(L[i]), vr = Double(R[i])
            if hp != nil { vl = hL.tick(vl); vr = hR.tick(vr) }
            if peak != nil { vl = pL.tick(vl); vr = pR.tick(vr) }
            if lp != nil { vl = lL.tick(vl); vr = lR.tick(vr) }
            L[i] = Float(vl); R[i] = Float(vr)
        }
    }
    mutating func fadeEnds(inMs: Double = 2.0, outMs: Double = 25.0) {
        let fi = min(L.count / 4, Int(inMs * 0.001 * SR))
        let fo = min(L.count / 2, Int(outMs * 0.001 * SR))
        for i in 0..<fi {
            let g = Float(i) / Float(max(1, fi))
            L[i] *= g; R[i] *= g
        }
        for i in 0..<fo {
            let g = Float(1.0 - Double(i) / Double(max(1, fo)))
            let s = g * g
            L[L.count - fo + i] *= s; R[R.count - fo + i] *= s
        }
    }
    mutating func normalize(peakDB: Double, softClip: Double = 0.0) {
        if softClip > 0 {
            for i in 0..<L.count {
                L[i] = Float(tanh(Double(L[i]) * softClip) / softClip)
                R[i] = Float(tanh(Double(R[i]) * softClip) / softClip)
            }
        }
        var pk: Float = 0
        for i in 0..<L.count { pk = max(pk, max(abs(L[i]), abs(R[i]))) }
        guard pk > 1e-6 else { return }
        let g = Float(pow(10.0, peakDB / 20.0)) / pk
        for i in 0..<L.count { L[i] *= g; R[i] *= g }
    }
}

struct NoteEv { let note: UInt8; let vel: UInt8; let start: Double; let dur: Double }

func renderDLS(program: UInt8, bankMSB: UInt8 = UInt8(kAUSampler_DefaultMelodicBankMSB), notes: [NoteEv], dur: Double) throws -> Buffer2 {
    let engine = AVAudioEngine()
    let sampler = AVAudioUnitSampler()
    engine.attach(sampler)
    let fmt = AVAudioFormat(standardFormatWithSampleRate: SR, channels: 2)!
    engine.connect(sampler, to: engine.mainMixerNode, format: fmt)
    try sampler.loadSoundBankInstrument(at: dlsURL, program: program, bankMSB: bankMSB, bankLSB: 0)
    try engine.enableManualRenderingMode(.offline, format: fmt, maximumFrameCount: 256)
    try engine.start()

    let total = Int(round(dur * SR))
    var out = Buffer2(dur)
    enum K { case off, on }
    struct M { let f: Int; let k: K; let n: UInt8; let v: UInt8 }
    var msgs: [M] = []
    for e in notes {
        let onF = max(0, Int(round(e.start * SR)))
        let offF = max(onF + 1, Int(round((e.start + e.dur) * SR)))
        if onF < total { msgs.append(M(f: onF, k: .on, n: e.note, v: e.vel)) }
        if offF < total { msgs.append(M(f: offF, k: .off, n: e.note, v: 0)) }
    }
    msgs.sort { $0.f == $1.f ? ($0.k == .off && $1.k == .on) : ($0.f < $1.f) }
    let buf = AVAudioPCMBuffer(pcmFormat: fmt, frameCapacity: 256)!
    var cur = 0, mi = 0
    while cur < total {
        while mi < msgs.count && msgs[mi].f <= cur {
            let m = msgs[mi]
            if m.k == .on { sampler.startNote(m.n, withVelocity: m.v, onChannel: 0) }
            else { sampler.stopNote(m.n, onChannel: 0) }
            mi += 1
        }
        let nxt = mi < msgs.count ? msgs[mi].f : total
        let cnt = min(256, min(total - cur, max(8, nxt - cur)))
        let st = try engine.renderOffline(AVAudioFrameCount(cnt), to: buf)
        if st == .success {
            let l = buf.floatChannelData![0], r = buf.floatChannelData![1]
            let n = Int(buf.frameLength)
            for j in 0..<n { out.L[cur + j] = l[j]; out.R[cur + j] = r[j] }
            cur += n
        } else { break }
    }
    engine.stop()
    return out
}

func save(_ name: String, _ buf: Buffer2) throws {
    let url = URL(fileURLWithPath: "\(outDir)/\(name).wav")
    let settings: [String: Any] = [
        AVFormatIDKey: kAudioFormatLinearPCM,
        AVSampleRateKey: SR,
        AVNumberOfChannelsKey: 2,
        AVLinearPCMBitDepthKey: 16,
        AVLinearPCMIsFloatKey: false,
        AVLinearPCMIsBigEndianKey: false,
        AVLinearPCMIsNonInterleaved: false
    ]
    let fmt = AVAudioFormat(standardFormatWithSampleRate: SR, channels: 2)!
    let file = try AVAudioFile(forWriting: url, settings: settings, commonFormat: .pcmFormatFloat32, interleaved: false)
    let chunk = 4096
    let p = AVAudioPCMBuffer(pcmFormat: fmt, frameCapacity: AVAudioFrameCount(chunk))!
    var i = 0
    while i < buf.L.count {
        let n = min(chunk, buf.L.count - i)
        p.frameLength = AVAudioFrameCount(n)
        for j in 0..<n {
            p.floatChannelData![0][j] = max(-1, min(1, buf.L[i + j]))
            p.floatChannelData![1][j] = max(-1, min(1, buf.R[i + j]))
        }
        try file.write(from: p)
        i += n
    }
    var pk: Float = 0, sq: Double = 0
    for k in 0..<buf.L.count {
        pk = max(pk, max(abs(buf.L[k]), abs(buf.R[k])))
        sq += Double(buf.L[k]*buf.L[k] + buf.R[k]*buf.R[k])
    }
    let rms = sqrt(sq / Double(max(1, buf.L.count * 2)))
    let padded = name.padding(toLength: 10, withPad: " ", startingAt: 0)
    print(String(format: "SFX %@ dur=%.2fs peak=%5.1fdB rms=%5.1fdB", padded, Double(buf.L.count)/SR, 20*log10(max(pk,1e-6)), 20*log10(max(rms,1e-6))))
}

// MARK: - Physical Foley Building Blocks

/// Adds one realistic clay/ceramic casino chip clink + subtle felt thud
func addClayChip(_ buf: inout Buffer2, at sec: Double, rng: inout RNG, amp: Double = 1.0, pitchMul: Double = 1.0, pan: Double = 0.0, heavy: Bool = false) {
    let start = Int(round(sec * SR))
    let durSamples = Int(0.085 * SR)
    // Authentic Paulson-style heavy clay-composite poker chip modes (warm, dense, zero glassy edge)
    let baseFreqs = [1380.0, 2120.0, 2890.0, 3840.0, 5150.0, 6680.0]
    let decays    = [0.011,  0.013,  0.011,  0.0085, 0.006,  0.0042]
    let weights   = [0.34,   0.42,   0.36,   0.22,   0.10,   0.04]
    let freqs = baseFreqs.map { $0 * pitchMul * (0.96 + rng.next() * 0.08) }
    let phases = (0..<freqs.count).map { _ in rng.next() * 2.0 * .pi }

    let bp = Biquad(); bp.setBandpass(sr: SR, freq: 3100 * pitchMul, q: 1.35)
    let thudFreq0 = (heavy ? 180.0 : 230.0) * (0.92 + rng.next() * 0.16)
    let woodFreq  = 740.0 * pitchMul * (0.93 + rng.next() * 0.14)
    var thudPhase = 0.0

    for i in 0..<durSamples {
        let t = Double(i) / SR
        // 1. Clay-composite mineral clack partials
        var ring = 0.0
        for m in 0..<freqs.count {
            let att = min(1.0, t / 0.00038)
            ring += sin(2.0 * .pi * freqs[m] * t + phases[m]) * exp(-t / decays[m]) * weights[m] * att
        }
        // 2. Crisp contact crack transient (1.3ms)
        let crackEnv = exp(-t / 0.0013)
        let crack = bp.tick(rng.white()) * crackEnv * 0.90

        // 3. Dense clay-on-felt/stack thud
        let tf = thudFreq0 * exp(-t * 30.0) + 86.0
        thudPhase += 2.0 * .pi * tf / SR
        let thudEnv = (heavy ? 0.58 : 0.36) * exp(-t / (heavy ? 0.024 : 0.015)) * min(1.0, t / 0.0005)
        let thud = sin(thudPhase) * thudEnv + sin(2.0 * .pi * woodFreq * t) * exp(-t / 0.0065) * 0.24

        buf.add(start + i, (ring * 0.90 + crack + thud) * amp, pan: pan)
    }
}

/// Adds crisp linen playing-card slide / snap across felt
func addCardSlide(_ buf: inout Buffer2, at sec: Double, dur: Double, rng: inout RNG, fStart: Double, fEnd: Double, q: Double = 1.6, amp: Double = 1.0, snap: Bool = true, pan: Double = 0.0) {
    let start = Int(round(sec * SR))
    let n = Int(round(dur * SR))
    let bp = Biquad()
    let bp2 = Biquad()
    let lp = Biquad(); lp.setLowpass(sr: SR, freq: 6800)
    var ph = 0.0

    for i in 0..<n {
        let u = Double(i) / Double(max(1, n - 1))
        let t = Double(i) / SR
        // smooth air glide envelope
        let env = pow(sin(.pi * u), 0.72) * (snap ? 0.68 + 0.45 * exp(-t / 0.018) : 1.0)
        // subtle texture flicker like linen weave across felt
        let tex = 0.85 + 0.15 * sin(2.0 * .pi * (140.0 + 90.0 * (1.0 - u)) * t)
        let freq = fStart * pow(fEnd / fStart, u)
        if i % 8 == 0 {
            bp.setBandpass(sr: SR, freq: freq, q: q)
            bp2.setBandpass(sr: SR, freq: min(7500, freq * 1.9), q: q * 1.25)
        }
        let w = rng.white()
        let glide = (bp.tick(w) * 1.15 + bp2.tick(w) * 0.45) * env * tex

        // initial cardstock flick snap
        var flick = 0.0
        if snap && t < 0.032 {
            let f = 260.0 * exp(-t * 40.0) + 125.0
            ph += 2.0 * .pi * f / SR
            flick = sin(ph) * exp(-t / 0.0085) * 0.42
        }
        buf.add(start + i, lp.tick(glide + flick) * amp, pan: pan)
    }
}

/// Adds soft muted felt table thump
func addFeltThump(_ buf: inout Buffer2, at sec: Double, f0: Double, f1: Double, decay: Double, amp: Double, pan: Double = 0.0) {
    let start = Int(round(sec * SR))
    let n = Int(round(decay * 5.0 * SR))
    var ph = 0.0
    for i in 0..<n {
        let t = Double(i) / SR
        let f = f1 + (f0 - f1) * exp(-t / (decay * 0.4))
        ph += 2.0 * .pi * f / SR
        let env = exp(-t / decay) * min(1.0, t / 0.0012)
        buf.add(start + i, sin(ph) * env * amp, pan: pan)
    }
}

/// Adds crisp mechanical watch/clock wood-brass tick
func addClockTick(_ buf: inout Buffer2, at sec: Double, pitch: Double, amp: Double, rng: inout RNG, pan: Double = 0.0) {
    let start = Int(round(sec * SR))
    let n = Int(0.055 * SR)
    let bp = Biquad(); bp.setBandpass(sr: SR, freq: pitch * 2.1, q: 3.5)
    for i in 0..<n {
        let t = Double(i) / SR
        let env = exp(-t / 0.0075) * min(1.0, t / 0.00025)
        let wood = sin(2.0 * .pi * pitch * t) * exp(-t / 0.011) * 0.65
        let brass = sin(2.0 * .pi * pitch * 2.74 * t) * exp(-t / 0.0065) * 0.28
        let tick = bp.tick(rng.white()) * env * 0.7
        buf.add(start + i, (wood + brass + tick) * amp, pan: pan)
    }
}

var rng = RNG(s: 0x5A4A48_2026_1219)

// =====================================================================
// 1. tap.wav — Soft luxury matte tactile click (~0.10s)
// =====================================================================
do {
    var b = Buffer2(0.11)
    let bp = Biquad(); bp.setBandpass(sr: SR, freq: 2400, q: 1.8)
    var ph = 0.0
    for i in 0..<Int(0.045 * SR) {
        let t = Double(i) / SR
        let f = 680.0 * exp(-t * 95.0) + 320.0
        ph += 2.0 * .pi * f / SR
        let body = sin(ph) * exp(-t / 0.009) * min(1.0, t / 0.0005) * 0.78
        let click = bp.tick(rng.white()) * exp(-t / 0.0028) * 0.45
        b.add(i, body + click)
    }
    b.filter(hp: 150, lp: 6500)
    b.addRoomReverb(wet: 0.08, fb: 0.45, damp: 0.5)
    b.fadeEnds(inMs: 0.5, outMs: 18)
    b.normalize(peakDB: -4.2)
    try save("tap", b)
}

// =====================================================================
// 2. deal.wav — Crisp playing card flick & slide on blue felt (~0.24s)
// =====================================================================
do {
    var b = Buffer2(0.25)
    addCardSlide(&b, at: 0.004, dur: 0.145, rng: &rng, fStart: 2200, fEnd: 980, q: 1.35, amp: 1.0, snap: true, pan: -0.08)
    // subtle tail flutter
    addCardSlide(&b, at: 0.045, dur: 0.115, rng: &rng, fStart: 2900, fEnd: 1450, q: 2.0, amp: 0.28, snap: false, pan: 0.08)
    // tiny soft settle
    addFeltThump(&b, at: 0.125, f0: 155, f1: 86, decay: 0.018, amp: 0.26)
    b.filter(hp: 95, lp: 5200)
    b.addRoomReverb(wet: 0.09, fb: 0.46, damp: 0.48)
    b.fadeEnds(inMs: 0.8, outMs: 32)
    b.normalize(peakDB: -2.0)
    try save("deal", b)
}

// =====================================================================
// 3. look.wav — Gentle corner-peek linen card bend (~0.36s)
// =====================================================================
do {
    var b = Buffer2(0.38)
    // Soft upward corner flex (two subtle delicate paper crinkles)
    addCardSlide(&b, at: 0.01, dur: 0.15, rng: &rng, fStart: 1100, fEnd: 2600, q: 1.85, amp: 0.78, snap: false, pan: -0.10)
    addCardSlide(&b, at: 0.12, dur: 0.13, rng: &rng, fStart: 2400, fEnd: 1500, q: 2.1, amp: 0.44, snap: false, pan: 0.10)
    // Tiny linen crisp tick as the edge lifts
    let bp = Biquad(); bp.setBandpass(sr: SR, freq: 2950, q: 1.9)
    let st = Int(0.068 * SR)
    for i in 0..<Int(0.025 * SR) {
        let t = Double(i) / SR
        b.add(st + i, bp.tick(rng.white()) * exp(-t / 0.0040) * 0.32, pan: 0.05)
    }
    // Delicate warm whispered harmonic sheen (barely felt — classy "aha!" cue)
    let hint = try renderDLS(program: 11, notes: [
        NoteEv(note: 78, vel: 42, start: 0.09, dur: 0.22), // F#5 soft whisper
    ], dur: 0.38)
    b.mixIn(hint, gain: 0.14)
    b.filter(hp: 160, lp: 5000)
    b.addRoomReverb(wet: 0.14, fb: 0.54, damp: 0.48)
    b.fadeEnds(inMs: 1.5, outMs: 55)
    b.normalize(peakDB: -2.2)
    try save("look", b)
}

// =====================================================================
// 4. fold.wav — Smoothly tossing folded cards face-down onto felt (~0.36s)
// =====================================================================
do {
    var b = Buffer2(0.38)
    // Quick fan-close snap
    addCardSlide(&b, at: 0.006, dur: 0.08, rng: &rng, fStart: 2200, fEnd: 1300, q: 1.5, amp: 0.58, snap: true, pan: -0.05)
    // Smooth descending toss across cloth
    addCardSlide(&b, at: 0.045, dur: 0.22, rng: &rng, fStart: 1950, fEnd: 620, q: 1.35, amp: 1.0, snap: false, pan: 0.06)
    // Muted soft landing thud on table
    addFeltThump(&b, at: 0.165, f0: 148, f1: 70, decay: 0.030, amp: 0.50, pan: 0.02)
    addCardSlide(&b, at: 0.17, dur: 0.075, rng: &rng, fStart: 1300, fEnd: 740, q: 1.45, amp: 0.30, snap: false, pan: 0.04)
    b.filter(hp: 70, lp: 4500)
    b.addRoomReverb(wet: 0.11, fb: 0.48, damp: 0.50)
    b.fadeEnds(inMs: 1.0, outMs: 55)
    b.normalize(peakDB: -2.4)
    try save("fold", b)
}

// =====================================================================
// 5. call.wav — Two real clay/ceramic casino chips clinking cleanly (~0.28s)
// =====================================================================
do {
    var b = Buffer2(0.30)
    addClayChip(&b, at: 0.006, rng: &rng, amp: 1.0, pitchMul: 0.99, pan: -0.06, heavy: false)
    addClayChip(&b, at: 0.050, rng: &rng, amp: 0.62, pitchMul: 1.07, pan:  0.10, heavy: false)
    addFeltThump(&b, at: 0.006, f0: 190, f1: 95, decay: 0.020, amp: 0.34)
    b.filter(hp: 85, lp: 8500, peak: (3200, 1.3, -1.2))
    b.addRoomReverb(wet: 0.12, fb: 0.48, damp: 0.46)
    b.fadeEnds(inMs: 0.6, outMs: 42)
    b.normalize(peakDB: -1.6)
    try save("call", b)
}

// =====================================================================
// 6. raise.wav — Confident heavy stack of 5 clay chips pushed onto pot (~0.48s)
// =====================================================================
do {
    var b = Buffer2(0.50)
    // Velvet push slide on felt
    addCardSlide(&b, at: 0.0, dur: 0.115, rng: &rng, fStart: 950, fEnd: 1750, q: 1.15, amp: 0.34, snap: false)
    // Staggered confident chip stack clatter
    let hits: [(Double, Double, Double, Double, Bool)] = [
        (0.022, 0.92, 0.93, -0.18, true),
        (0.068, 0.85, 1.01,  0.12, true),
        (0.112, 0.78, 1.08, -0.06, false),
        (0.158, 0.96, 0.96,  0.16, true),
        (0.228, 0.52, 1.14, -0.10, false),
        (0.278, 0.34, 1.19,  0.08, false)
    ]
    for (t, a, p, pan, h) in hits {
        addClayChip(&b, at: t, rng: &rng, amp: a, pitchMul: p, pan: pan, heavy: h)
    }
    addFeltThump(&b, at: 0.022, f0: 155, f1: 76, decay: 0.032, amp: 0.44)
    // Subtle warm rising confident harmonic glint (super understated)
    let lift = try renderDLS(program: 11, notes: [
        NoteEv(note: 69, vel: 48, start: 0.03, dur: 0.25), // A4
        NoteEv(note: 74, vel: 55, start: 0.12, dur: 0.30), // D5
    ], dur: 0.50)
    b.mixIn(lift, gain: 0.18)
    b.filter(hp: 75, lp: 8800, peak: (3400, 1.3, -1.4))
    b.addRoomReverb(wet: 0.14, fb: 0.54, damp: 0.45)
    b.fadeEnds(inMs: 0.8, outMs: 65)
    b.normalize(peakDB: -1.5)
    try save("raise", b)
}

// =====================================================================
// 7. pot.wav — Sweeping a rich pile of clay chips toward the winner (~0.75s)
// =====================================================================
do {
    var b = Buffer2(0.76)
    // Smooth wide felt sweep
    addCardSlide(&b, at: 0.01, dur: 0.38, rng: &rng, fStart: 1200, fEnd: 2400, q: 1.1, amp: 0.30, snap: false, pan: -0.25)
    // Cascading clay-chip waterfall
    let count = 13
    for k in 0..<count {
        let u = Double(k) / Double(count - 1)
        let t = 0.02 + u * 0.44 + rng.white() * 0.012
        let amp = (0.42 + 0.52 * sin(.pi * u)) * (0.85 + rng.next() * 0.30)
        let pitch = 0.90 + u * 0.28 + rng.white() * 0.04
        let pan = -0.35 + u * 0.70 + rng.white() * 0.12
        addClayChip(&b, at: max(0.0, t), rng: &rng, amp: amp, pitchMul: pitch, pan: pan, heavy: k < 3)
    }
    // Cozy warm marimba/vibe resolve touch (gentle, classy even for losers)
    let bed = try renderDLS(program: 11, notes: [
        NoteEv(note: 62, vel: 45, start: 0.12, dur: 0.48),
        NoteEv(note: 69, vel: 48, start: 0.22, dur: 0.45),
    ], dur: 0.76)
    b.mixIn(bed, gain: 0.20)
    b.filter(hp: 80, lp: 8600, peak: (3500, 1.3, -1.6))
    b.addRoomReverb(wet: 0.18, fb: 0.58, damp: 0.45)
    b.fadeEnds(inMs: 1.5, outMs: 120)
    b.normalize(peakDB: -1.8)
    try save("pot", b)
}

// =====================================================================
// 8. turn.wav — Warm polite inviting "Your Turn" cue in D Major (~0.62s)
// =====================================================================
do {
    var b = Buffer2(0.66)
    // Lush rising fifth on vibraphone (A4 -> E5) + soft woody kalimba kiss
    let vibe = try renderDLS(program: 11, notes: [
        NoteEv(note: 69, vel: 72, start: 0.00, dur: 0.42), // A4
        NoteEv(note: 76, vel: 82, start: 0.11, dur: 0.46), // E5
    ], dur: 0.66)
    let kali = try renderDLS(program: 108, notes: [
        NoteEv(note: 69, vel: 68, start: 0.00, dur: 0.24),
        NoteEv(note: 76, vel: 74, start: 0.11, dur: 0.30),
    ], dur: 0.66)
    b.mixIn(vibe, gain: 0.85, pan: -0.06)
    b.mixIn(kali, gain: 0.50, pan:  0.08)
    b.filter(hp: 180, lp: 6200, peak: (2800, 1.1, -1.5))
    b.addRoomReverb(wet: 0.28, fb: 0.66, damp: 0.40)
    b.fadeEnds(inMs: 1.5, outMs: 120)
    b.normalize(peakDB: -2.0)
    try save("turn", b)
}

// =====================================================================
// 9. clock.wav — Refined pocket-watch double tick-tock + warm alert glint (~0.58s)
// =====================================================================
do {
    var b = Buffer2(0.60)
    // Crisp wooden/brass mechanical escapement ticks
    addClockTick(&b, at: 0.005, pitch: 1180, amp: 0.95, rng: &rng, pan: -0.10)
    addClockTick(&b, at: 0.185, pitch: 940,  amp: 0.82, rng: &rng, pan:  0.10)
    addClockTick(&b, at: 0.365, pitch: 1240, amp: 0.68, rng: &rng, pan: -0.06)
    // Warm subtle celesta double chime accent (clear urgency, zero harsh beep!)
    let cel = try renderDLS(program: 8, notes: [
        NoteEv(note: 78, vel: 58, start: 0.005, dur: 0.24), // F#5
        NoteEv(note: 74, vel: 52, start: 0.185, dur: 0.32), // D5
    ], dur: 0.60)
    b.mixIn(cel, gain: 0.36)
    b.filter(hp: 200, lp: 7600, peak: (3000, 1.4, -1.8))
    b.addRoomReverb(wet: 0.16, fb: 0.56, damp: 0.42)
    b.fadeEnds(inMs: 0.8, outMs: 95)
    b.normalize(peakDB: -2.2)
    try save("clock", b)
}

// =====================================================================
// 10. challenge.wav — Dramatic classy 1v1 showdown initiation (比牌) (~0.82s)
// =====================================================================
do {
    var b = Buffer2(0.84)
    // Subtle quick suspense breath swoosh
    addCardSlide(&b, at: 0.0, dur: 0.14, rng: &rng, fStart: 620, fEnd: 1950, q: 1.35, amp: 0.24, snap: false)
    // Firm chip-push snap
    addClayChip(&b, at: 0.085, rng: &rng, amp: 0.90, pitchMul: 0.94, pan: -0.10, heavy: true)
    addClayChip(&b, at: 0.125, rng: &rng, amp: 0.72, pitchMul: 1.03, pan:  0.10, heavy: false)
    // Dramatic low timpani swell hit
    let timp = try renderDLS(program: 47, notes: [
        NoteEv(note: 47, vel: 92, start: 0.08, dur: 0.68), // B2
    ], dur: 0.84)
    // Warm tense Rhodes dyad (Bm7/F#SUS tension — sophisticated, never cartoonish!)
    let rh = try renderDLS(program: 4, notes: [
        NoteEv(note: 59, vel: 68, start: 0.08, dur: 0.65), // B3
        NoteEv(note: 64, vel: 66, start: 0.10, dur: 0.63), // E4 (suspended tension!)
        NoteEv(note: 66, vel: 72, start: 0.12, dur: 0.61), // F#4
        NoteEv(note: 69, vel: 70, start: 0.14, dur: 0.59), // A4
    ], dur: 0.84)
    let kt = try renderDLS(program: 107, notes: [
        NoteEv(note: 66, vel: 64, start: 0.10, dur: 0.55), // F#4 taut pluck
        NoteEv(note: 71, vel: 68, start: 0.15, dur: 0.55), // B4
    ], dur: 0.84)
    b.mixIn(timp, gain: 0.95)
    b.mixIn(rh, gain: 0.72)
    b.mixIn(kt, gain: 0.36, pan: 0.18)
    b.filter(hp: 48, lp: 6800)
    b.addRoomReverb(wet: 0.28, fb: 0.68, damp: 0.40)
    b.fadeEnds(inMs: 1.5, outMs: 160)
    b.normalize(peakDB: -1.5, softClip: 1.15)
    try save("challenge", b)
}

// =====================================================================
// 11. duel.wav — Crisp dual-card showdown flip & decisive impact (~0.66s)
// =====================================================================
do {
    var b = Buffer2(0.68)
    // Two decisive playing-card snap flips revealing both hands
    addCardSlide(&b, at: 0.005, dur: 0.105, rng: &rng, fStart: 2400, fEnd: 1050, q: 1.4, amp: 0.92, snap: true, pan: -0.22)
    addCardSlide(&b, at: 0.095, dur: 0.105, rng: &rng, fStart: 2600, fEnd: 1150, q: 1.4, amp: 0.98, snap: true, pan:  0.22)
    // Punchy tight timpani impact when second card hits
    let timp = try renderDLS(program: 47, notes: [
        NoteEv(note: 38, vel: 104, start: 0.10, dur: 0.50), // D2 punch!
    ], dur: 0.68)
    addFeltThump(&b, at: 0.10, f0: 140, f1: 58, decay: 0.065, amp: 0.52)
    // Subtle crisp metallic card-edge glint chord (koto + vibe)
    let kt = try renderDLS(program: 107, notes: [
        NoteEv(note: 74, vel: 68, start: 0.10, dur: 0.42), // D5
        NoteEv(note: 81, vel: 62, start: 0.125, dur: 0.42), // A5
    ], dur: 0.68)
    b.mixIn(timp, gain: 1.12)
    b.mixIn(kt, gain: 0.36, pan: -0.05)
    b.filter(hp: 45, lp: 5600)
    b.addRoomReverb(wet: 0.24, fb: 0.64, damp: 0.40)
    b.fadeEnds(inMs: 0.8, outMs: 140)
    b.normalize(peakDB: -1.6, softClip: 1.15)
    try save("duel", b)
}

// =====================================================================
// 12. win.wav — Lush joyful victory flourish in D Major (~1.95s)
// =====================================================================
do {
    var b = Buffer2(1.98)
    // Joyful sparkling clay-chip cascade bed
    for k in 0..<10 {
        let u = Double(k) / 9.0
        addClayChip(&b, at: 0.02 + u * 0.42, rng: &rng, amp: 0.28 + 0.18 * (1.0 - u), pitchMul: 0.94 + u * 0.25, pan: -0.35 + u * 0.70, heavy: k == 0)
    }
    // Ascending D major pentatonic guzheng/koto sweep
    let kotoNotes: [(UInt8, Double, UInt8)] = [
        (62, 0.00, 66), (64, 0.045, 70), (66, 0.09, 74), (69, 0.135, 78),
        (71, 0.18, 78), (74, 0.225, 84), (78, 0.275, 86), (81, 0.33, 88), (86, 0.39, 86)
    ]
    let kt = try renderDLS(program: 107, notes: kotoNotes.map { NoteEv(note: $0.0, vel: $0.2, start: $0.1, dur: 1.35) }, dur: 1.98)

    // Warm lush Dmaj9 resolve chord on Rhodes
    let rh = try renderDLS(program: 4, notes: [
        NoteEv(note: 50, vel: 72, start: 0.26, dur: 1.50), // D3
        NoteEv(note: 57, vel: 68, start: 0.28, dur: 1.48), // A3
        NoteEv(note: 61, vel: 70, start: 0.30, dur: 1.46), // C#4
        NoteEv(note: 64, vel: 74, start: 0.32, dur: 1.44), // E4
        NoteEv(note: 66, vel: 76, start: 0.34, dur: 1.42), // F#4
    ], dur: 1.98)

    // Glowing Vibraphone + Celesta crown shimmer
    let vb = try renderDLS(program: 11, notes: [
        NoteEv(note: 74, vel: 76, start: 0.26, dur: 1.35), // D5
        NoteEv(note: 78, vel: 80, start: 0.34, dur: 1.35), // F#5
        NoteEv(note: 81, vel: 84, start: 0.42, dur: 1.35), // A5
        NoteEv(note: 85, vel: 72, start: 0.50, dur: 1.25), // C#6 gentle lush maj7!
    ], dur: 1.98)
    let cel = try renderDLS(program: 8, notes: [
        NoteEv(note: 86, vel: 66, start: 0.42, dur: 1.20), // D6 bell sparkle
        NoteEv(note: 88, vel: 58, start: 0.54, dur: 1.15), // E6 maj9 kiss!
    ], dur: 1.98)

    // Warm celebratory bass/timpani bloom
    let bs = try renderDLS(program: 32, notes: [
        NoteEv(note: 38, vel: 86, start: 0.25, dur: 1.35)
    ], dur: 1.98)

    b.mixIn(kt,  gain: 0.46, pan: -0.18)
    b.mixIn(rh,  gain: 0.78, pan: -0.05)
    b.mixIn(vb,  gain: 0.76, pan:  0.14)
    b.mixIn(cel, gain: 0.44, pan:  0.22)
    b.mixIn(bs,  gain: 0.65)
    b.filter(hp: 45, lp: 8500, peak: (2800, 1.0, -1.5))
    b.addRoomReverb(wet: 0.30, fb: 0.72, damp: 0.38)
    b.fadeEnds(inMs: 1.5, outMs: 320)
    b.normalize(peakDB: -1.5, softClip: 1.1)
    try save("win", b)
}

// =====================================================================
// 13. bonus.wav — Lucky sparkling "喜钱!" pentatonic chime flourish (~1.42s)
// =====================================================================
do {
    var b = Buffer2(1.45)
    // Bright shimmering celesta + koto high pentatonic flourish
    let run: [(UInt8, Double, UInt8)] = [
        (69, 0.00, 68), (71, 0.05, 72), (74, 0.10, 76), (76, 0.15, 78),
        (78, 0.20, 82), (81, 0.26, 86), (86, 0.33, 88)
    ]
    let cel = try renderDLS(program: 8, notes: run.map { NoteEv(note: $0.0, vel: $0.2, start: $0.1, dur: 0.95) } + [
        NoteEv(note: 88, vel: 68, start: 0.43, dur: 0.85),
        NoteEv(note: 90, vel: 72, start: 0.51, dur: 0.82),
    ], dur: 1.45)
    let kt = try renderDLS(program: 107, notes: run.map { NoteEv(note: $0.0 - 12, vel: $0.2 - 6, start: $0.1, dur: 0.80) }, dur: 1.45)
    let vb = try renderDLS(program: 11, notes: [
        NoteEv(note: 78, vel: 64, start: 0.33, dur: 0.98),
        NoteEv(note: 81, vel: 66, start: 0.38, dur: 0.95),
        NoteEv(note: 86, vel: 70, start: 0.46, dur: 0.90),
    ], dur: 1.45)

    // Tiny delicate lucky gold/ceramic sparkle clinks
    for k in 0..<7 {
        let u = Double(k) / 6.0
        addClayChip(&b, at: 0.04 + u * 0.46, rng: &rng, amp: 0.22 + 0.12 * sin(.pi * u), pitchMul: 1.25 + u * 0.35, pan: -0.3 + u * 0.6, heavy: false)
    }

    b.mixIn(cel, gain: 0.68, pan:  0.16)
    b.mixIn(kt,  gain: 0.44, pan: -0.20)
    b.mixIn(vb,  gain: 0.52, pan:  0.04)
    b.filter(hp: 240, lp: 9200, peak: (4800, 1.2, -1.8))
    b.addRoomReverb(wet: 0.32, fb: 0.72, damp: 0.36)
    b.fadeEnds(inMs: 1.5, outMs: 260)
    b.normalize(peakDB: -1.6, softClip: 1.08)
    try save("bonus", b)
}

print("All 13 SFX rendered successfully!")
