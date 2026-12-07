// Procedural 30s lo-fi finance explainer track -> public/audio/music.wav (44.1kHz, 16-bit stereo)
import fs from "node:fs";
import path from "node:path";
const SR = 44100, DUR = 30, N = SR * DUR;
const L = new Float32Array(N), R = new Float32Array(N);
let seed = 12345;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296) * 2 - 1;
const TARGET_RMS_DB = -18.7; // tuned so ffmpeg ebur128 reads about -16 LUFS
const BPM = 92, BEAT = 60 / BPM, BAR = BEAT * 4;
const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
const TAU = Math.PI * 2;
const clamp01 = (x) => Math.max(0, Math.min(1, x));
const sstep = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
function add(t0, dur, fn, pan = 0) {
  const i0 = Math.max(0, Math.floor(t0 * SR)), i1 = Math.min(N, Math.floor((t0 + dur) * SR));
  const gl = Math.cos((pan + 1) * Math.PI / 4), gr = Math.sin((pan + 1) * Math.PI / 4);
  for (let i = i0; i < i1; i++) { const v = fn((i - i0) / SR, i / SR); L[i] += v * gl; R[i] += v * gr; }
}
// section gain curves
const sec = (t) => ({
  intro: t < 4, bull: t >= 4 && t < 14, crash: t >= 14 && t < 20, calm: t >= 20 && t < 26, fin: t >= 26,
});
// Rhodes-like voice
function rhodes(t0, dur, midi, vel, bright = 1) {
  const f = mtof(midi), tr = 4.8 + (midi % 3) * 0.2;
  add(t0, dur + 0.4, (t) => {
    const env = Math.min(1, t / 0.006) * Math.exp(-t * 1.3) * (t > dur ? Math.exp(-(t - dur) * 12) : 1);
    const bell = Math.exp(-t * 9) * 0.35 * bright;
    let s = Math.sin(TAU * f * t) + 0.28 * Math.sin(TAU * f * 2 * t) * Math.exp(-t * 3) + 0.12 * Math.sin(TAU * f * 3 * t) * Math.exp(-t * 5) + bell * Math.sin(TAU * f * 7.01 * t);
    s *= 1 + 0.18 * Math.sin(TAU * tr * t);
    return s * env * vel * 0.11;
  }, (midi - 60) / 40);
}
const CH = { // chords as midi arrays
  Cmaj9: [48, 59, 62, 64, 67], Am9: [45, 55, 59, 60, 64], Fmaj9: [41, 57, 60, 64, 67], G13: [43, 59, 62, 65, 69],
  Em7: [40, 55, 59, 62, 67], Dm9: [38, 53, 57, 60, 64], Cmaj7: [48, 55, 59, 64, 67],
};
const prog = ["Cmaj9", "Am9", "Fmaj9", "G13"];
function sub(t0, dur, midi, vel) {
  const f = mtof(midi);
  add(t0, dur + 0.1, (t) => {
    const env = Math.min(1, t / 0.012) * Math.exp(-t * 1.6) * (t > dur ? Math.exp(-(t - dur) * 25) : 1);
    return (Math.sin(TAU * f * t) + 0.25 * Math.sin(TAU * f * 2 * t) * Math.exp(-t * 4)) * env * vel * 0.3;
  });
}
function kick(t0, v) {
  add(t0, 0.35, (t) => {
    const f = 46 + 90 * Math.exp(-t * 30); const ph = TAU * (46 * t + 3 * (1 - Math.exp(-t * 30)) ) ;
    return Math.sin(TAU * (46 * t + (90 / 30) * (1 - Math.exp(-t * 30)))) * Math.exp(-t * 11) * v * 0.55;
  });
}
function snare(t0, v) {
  let lp = 0;
  add(t0, 0.3, (t) => {
    const n = rnd(); lp += (n - lp) * 0.45;
    return ((n - lp) * 0.5 * Math.exp(-t * 18) + Math.sin(TAU * 185 * t) * Math.exp(-t * 22) * 0.4) * v * 0.32;
  }, 0.1);
}
function hat(t0, v, open = false) {
  let prev = 0;
  add(t0, open ? 0.2 : 0.07, (t) => {
    const n = rnd(); const hp = n - prev; prev = n;
    return hp * Math.exp(-t * (open ? 18 : 55)) * v * 0.14;
  }, 0.3);
}
function heart(t0, v) { // lub-dub
  for (const [dt, a, f] of [[0, 1, 52], [0.2, 0.7, 60]]) add(t0 + dt, 0.3, (t) => Math.sin(TAU * f * t * (1 - 0.3 * t)) * Math.exp(-t * 16) * Math.min(1, t / 0.004) * a * v * 0.7);
}
function pad(t0, dur, midis, vel, detune, sweep = 0) {
  for (const m of midis) for (const d of [-detune, detune]) {
    let ph = 0;
    add(t0, dur, (t) => {
      const f = mtof(m) * (1 + d * 0.006) * (1 - sweep * t / dur * 0.5);
      ph += TAU * f / SR;
      const env = sstep(0, 0.6, t) * (1 - sstep(dur - 0.8, dur, t));
      return (Math.sin(ph) + 0.4 * Math.sin(2 * ph + 0.5) + 0.15 * Math.sin(3 * ph)) * env * vel * 0.045;
    }, d * 0.7);
  }
}
// ----- arrangement -----
const swing = (k) => Math.floor(k / 2) * 2 * BEAT / 2 + (k % 2) * (BEAT / 2 + BEAT * 0.09); // 8th k with swing
for (let bar = 0; bar * BAR < DUR; bar++) {
  const tb = bar * BAR, s = sec(tb + 0.01);
  const cn = prog[bar % 4], ch = CH[cn];
  const crash = tb >= 14 && tb < 20;
  if (crash) continue;
  const bright = s.bull || s.fin ? 1.2 : 0.8, vel = s.intro ? 0.6 : s.calm ? 0.75 : 1;
  const fin = s.fin;
  // chord comp: pattern of stabs
  const stabs = s.intro || s.calm ? [[0, 2.6], [2.5, 1.3]] : [[0, 1.4], [1.5, 0.9], [2.5, 1.5]];
  for (const [b, d] of stabs) {
    const t = tb + b * BEAT + (b % 1 ? BEAT * 0.09 : 0);
    ch.slice(1).forEach((m, i) => rhodes(t + i * 0.012, d * BEAT, m + (fin && b === 0 ? 0 : 0), vel * (i === 0 ? 0.9 : 1), bright));
  }
  if (fin) ch.slice(2).forEach((m, i) => rhodes(tb + BEAT * 1.5 + i * 0.02, BEAT, m + 12, 0.45, 1.4)); // sparkly top
  // bass
  const root = ch[0] + (ch[0] < 40 ? 12 : 0) - 0;
  if (!s.intro || bar >= 1) {
    sub(tb, BEAT * 1.4, root, vel);
    sub(tb + BEAT * 2.5 + BEAT * 0.09, BEAT * 0.8, root + (bar % 2 ? 7 : 0), vel * 0.8);
    if (s.bull || fin) sub(tb + BEAT * 3.5 + BEAT * 0.09, BEAT * 0.4, root + 12, vel * 0.5);
  }
  // drums
  const drums = !s.intro || bar >= 1;
  const dv = s.calm ? 0.6 : 1;
  if (drums) {
    kick(tb, dv); kick(tb + BEAT * 2.5 + BEAT * 0.09, dv * 0.8);
    if (s.bull || fin) kick(tb + BEAT * 1.5 + BEAT * 0.09, 0.6);
    snare(tb + BEAT, dv * 0.8); snare(tb + BEAT * 3, dv * 0.8);
    for (let k = 0; k < 8; k++) { if (s.calm && k % 2) continue; hat(tb + swing(k) , (k % 2 ? 0.45 : 0.8) * dv * (0.9 + 0.1 * rnd()), k === 7 && bar % 2 === 1); }
  } else { for (let k = 0; k < 8; k += 2) hat(tb + swing(k), 0.35); }
}
// intro bar 0 held pad + final chord
pad(0, 4, [60, 64, 67, 71], 0.5, 0.2);
pad(4, 10, [55, 59, 62, 64], 0.3, 0.2);
// crash 14-20: tense low detuned pad, downward sweep, heartbeat
pad(14, 6.4, [33, 40, 44, 51], 0.55, 1.0, 0.35);
pad(14, 6.4, [45, 52, 56, 63], 0.35, 1.6, 0.25);
add(14, 6, (t) => Math.sin(TAU * (110 * Math.exp(-t * 0.45)) * t) * 0.025 * sstep(0, 0.5, t) * (1 - sstep(5, 6, t)));
for (let t = 14.1; t < 20; t += 60 / 66) heart(t, 0.45 + 0.25 * Math.sin((t - 14) / 6 * Math.PI) );
{ let lp = 0; add(14, 6, (t) => { const n = rnd(); lp += (n - lp) * 0.02; return lp * 2.2 * 0.02 * sstep(0, 1, t); }); } // dark rumble
// riser 13.5-14 + impact
{ let lp = 0; add(13.5, 0.5, (t) => { const k = t / 0.5; const n = rnd(); lp += (n - lp) * (0.05 + 0.5 * k * k); return lp * k * k * 0.3; }); }
add(13.5, 0.5, (t) => Math.sin(TAU * (300 + 1500 * (t / 0.5) ** 2) * t) * 0.06 * (t / 0.5));
add(14, 1.6, (t) => Math.sin(TAU * 40 * t * (1 - 0.15 * t)) * Math.exp(-t * 3.2) * 0.4 + Math.sin(TAU * 70 * t) * Math.exp(-t * 8) * 0.15);
{ let lp = 0; add(14, 1.5, (t) => { const n = rnd(); lp += (n - lp) * Math.max(0.03, 0.5 * Math.exp(-t * 3)); return lp * Math.exp(-t * 3) * 0.5; }); }
// resolve into calm at 20: warm pad swell
pad(19.8, 6.2, [52, 55, 59, 64], 0.35, 0.2);
// final chord 26-30 (held, fading)
[48, 55, 59, 64, 67, 71, 76].forEach((m, i) => rhodes(27.6 + i * 0.03, 2.6, m, i < 3 ? 0.45 : 0.55, 1.5));
[48, 52, 55, 59, 64].forEach((m) => pad(26.8, 3.2, [m], 0.3, 0.2));
sub(27.6, 2.4, 36, 1);
kick(27.6, 0.7); hat(27.6, 1, true);
// vinyl bed
{ let lp = 0; for (let i = 0; i < N; i++) { const n = rnd(); lp += (n - lp) * 0.3; let v = lp * 0.004; if (Math.abs(rnd()) > 0.9994) v += rnd() * 0.05 * (0.4 + Math.abs(rnd())); L[i] += v; R[i] += v * (0.8 + 0.2 * rnd()); } }
// voice-friendly EQ: peaking cut around 320 Hz (-4.5 dB), second dip at 450 Hz, gentle 35 Hz high-pass
function biquad(b, type, f0, Q, gdb) {
  const A = Math.pow(10, gdb / 40), w = TAU * f0 / SR, al = Math.sin(w) / (2 * Q), c = Math.cos(w);
  let b0, b1, b2, a0, a1, a2;
  if (type === "peak") { b0 = 1 + al * A; b1 = -2 * c; b2 = 1 - al * A; a0 = 1 + al / A; a1 = -2 * c; a2 = 1 - al / A; }
  else { b0 = (1 + c) / 2; b1 = -(1 + c); b2 = (1 + c) / 2; a0 = 1 + al; a1 = -2 * c; a2 = 1 - al; }
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < N; i++) { const x0 = b[i]; const y0 = (b0 * x0 + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0; x2 = x1; x1 = x0; y2 = y1; y1 = y0; b[i] = y0; }
}
for (const b of [L, R]) { biquad(b, "hp", 35, 0.7, 0); biquad(b, "peak", 320, 0.9, -4.5); biquad(b, "peak", 460, 1.2, -3); }
// master: soft lowpass warmth, reverb-ish delay, fade, normalize
function echo(buf, dl, fb, mix) { const d = Math.floor(dl * SR); for (let i = d; i < N; i++) buf[i] += buf[i - d] * fb * mix; }
echo(L, 0.29, 0.5, 0.35); echo(R, 0.37, 0.5, 0.35); echo(L, 0.113, 0.4, 0.3); echo(R, 0.137, 0.4, 0.3);
for (const b of [L, R]) { let y = 0; for (let i = 0; i < N; i++) { y += (b[i] - y) * 0.42; b[i] = y; } }
for (let i = 0; i < N; i++) { const t = i / SR; const g = Math.min(1, t / 0.15) * (t > 28.5 ? Math.pow(Math.max(0, (30 - t) / 1.5), 1.5) : 1); L[i] *= g; R[i] *= g; }
let rms = 0, pk = 0; for (let i = 0; i < N; i++) { rms += L[i] * L[i] + R[i] * R[i]; pk = Math.max(pk, Math.abs(L[i]), Math.abs(R[i])); }
rms = Math.sqrt(rms / (2 * N));
let gain = Math.min(1.6 * 0.88 / pk, Math.pow(10, TARGET_RMS_DB / 20) / rms); gain *= 0.84;
// soft clip to protect peaks
const out = Buffer.alloc(N * 4);
for (let i = 0; i < N; i++) { for (const [b, o] of [[L, 0], [R, 2]]) { let v = Math.tanh(b[i] * gain * 1.1) / Math.tanh(1.1); v = Math.max(-0.88, Math.min(0.88, v)); out.writeInt16LE(Math.round(v * 32767), i * 4 + o); } }
const hdr = Buffer.alloc(44); hdr.write("RIFF", 0); hdr.writeUInt32LE(36 + out.length, 4); hdr.write("WAVEfmt ", 8); hdr.writeUInt32LE(16, 16); hdr.writeUInt16LE(1, 20); hdr.writeUInt16LE(2, 22); hdr.writeUInt32LE(SR, 24); hdr.writeUInt32LE(SR * 4, 28); hdr.writeUInt16LE(4, 32); hdr.writeUInt16LE(16, 34); hdr.write("data", 36); hdr.writeUInt32LE(out.length, 40);
const file = path.resolve(import.meta.dirname, "../public/audio/music.wav");
fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, Buffer.concat([hdr, out]));
console.log("wrote", file, "gain", gain.toFixed(2));
