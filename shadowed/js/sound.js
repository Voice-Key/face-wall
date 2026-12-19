// Little synthesized sound effects for the shadow's tricks (no audio files). Plays through the phone,
// which means through the projector or TV speakers when it's plugged in or mirrored.
let ac = null, out = null, on = true, noise = null;

export function unlock() {
  try {
    if (!ac) {
      const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
      ac = new AC();
      const comp = ac.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 4;
      out = ac.createGain(); out.gain.value = on ? 0.8 : 0; out.connect(comp); comp.connect(ac.destination);
      noise = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
      const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    if (ac.state === 'suspended') ac.resume();
  } catch (e) {}
}
export function setOn(v) { on = !!v; if (out) out.gain.value = on ? 0.8 : 0; }

function env(g, t0, a, peak, dur) {
  g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(peak, t0 + a);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
}
function tone(t0, dur, f0, f1 = f0, { type = 'sine', gain = 0.25, a = 0.005, glide = 'exp', dest = out } = {}) {
  const o = ac.createOscillator(), g = ac.createGain();
  o.type = type; o.frequency.setValueAtTime(f0, t0);
  if (f1 !== f0) glide === 'exp' ? o.frequency.exponentialRampToValueAtTime(f1, t0 + dur) : o.frequency.linearRampToValueAtTime(f1, t0 + dur);
  env(g, t0, a, gain, dur); o.connect(g); g.connect(dest); o.start(t0); o.stop(t0 + dur + 0.05);
  return o;
}
function hiss(t0, dur, { type = 'bandpass', f0 = 1000, f1 = f0, q = 1, gain = 0.2, a = 0.005 } = {}) {
  const s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
  s.buffer = noise; s.loop = true; f.type = type; f.Q.value = q;
  f.frequency.setValueAtTime(f0, t0); if (f1 !== f0) f.frequency.exponentialRampToValueAtTime(f1, t0 + dur);
  env(g, t0, a, gain, dur); s.connect(f); f.connect(g); g.connect(out); s.start(t0, Math.random() * 0.5); s.stop(t0 + dur + 0.05);
}

const SFX = {
  freeze(t) { [1568, 1175, 784, 1976].forEach((f, i) => tone(t + i * 0.06, 0.7, f, f * 0.995, { gain: 0.12 })); hiss(t, 0.5, { type: 'highpass', f0: 5000, gain: 0.05 }); },
  snap(t) { hiss(t, 0.05, { type: 'highpass', f0: 2500, gain: 0.25 }); tone(t, 0.08, 260, 120, { type: 'triangle', gain: 0.2 }); },
  tip(t) { tone(t, 0.035, 1100, 900, { type: 'triangle', gain: 0.05 }); },
  step(t) { tone(t, 0.09, 150, 60, { gain: 0.28 }); hiss(t, 0.05, { type: 'lowpass', f0: 500, gain: 0.08 }); },
  dash(t) { hiss(t, 0.45, { f0: 400, f1: 2600, q: 1.4, gain: 0.22, a: 0.08 }); },
  giggle(t) {
    for (let i = 0; i < 5; i++) {
      const s = t + i * 0.11, f = 980 - i * 45;
      const o = tone(s, 0.075, f * 1.08, f * 0.9, { type: 'triangle', gain: 0.1, a: 0.01 });
      const l = ac.createOscillator(), lg = ac.createGain(); l.frequency.value = 38; lg.gain.value = 40; l.connect(lg); lg.connect(o.frequency); l.start(s); l.stop(s + 0.1);
    }
  },
  wave(t) { tone(t, 0.12, 660, 660, { type: 'triangle', gain: 0.12 }); tone(t + 0.12, 0.2, 880, 880, { type: 'triangle', gain: 0.12 }); },
  yawn(t) {
    const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = 6; f.frequency.setValueAtTime(1400, t); f.frequency.exponentialRampToValueAtTime(450, t + 1.2); f.connect(out);
    tone(t, 1.25, 430, 250, { type: 'sawtooth', gain: 0.09, a: 0.25, dest: f });
  },
  boing(t) {
    const o = tone(t, 0.5, 170, 700, { gain: 0.22 });
    const l = ac.createOscillator(), lg = ac.createGain(); l.frequency.value = 17; lg.gain.setValueAtTime(90, t); lg.gain.exponentialRampToValueAtTime(1, t + 0.5);
    l.connect(lg); lg.connect(o.frequency); l.start(t); l.stop(t + 0.55);
  },
  fall(t) { tone(t, 0.42, 1500, 320, { gain: 0.12, a: 0.03 }); },
  thud(t) { tone(t, 0.28, 95, 38, { gain: 0.55 }); hiss(t, 0.14, { type: 'lowpass', f0: 320, gain: 0.25 }); },
  tada(t) { [523, 659, 784].forEach((f, i) => tone(t + i * 0.09, 0.22, f, f, { type: 'triangle', gain: 0.11 })); [523, 659, 784, 1047].forEach(f => tone(t + 0.3, 0.6, f, f, { type: 'triangle', gain: 0.07 })); },
  slow(t) {
    const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(2400, t); f.frequency.exponentialRampToValueAtTime(300, t + 0.9); f.connect(out);
    tone(t, 0.95, 520, 120, { type: 'sawtooth', gain: 0.1, dest: f });
  },
  fast(t) {
    const o = tone(t, 0.6, 200, 950, { type: 'square', gain: 0.06 });
    const l = ac.createOscillator(), lg = ac.createGain(); l.frequency.value = 22; lg.gain.value = 60; l.connect(lg); lg.connect(o.frequency); l.start(t); l.stop(t + 0.65);
  },
  mirror(t) { [1319, 1760, 2349, 2637, 3136].forEach((f, i) => tone(t + i * 0.045, 0.45, f, f, { gain: 0.06 })); },
  grow(t) {
    const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = 3; f.frequency.setValueAtTime(160, t); f.frequency.exponentialRampToValueAtTime(900, t + 1.6); f.frequency.exponentialRampToValueAtTime(200, t + 3.4); f.connect(out);
    tone(t, 3.4, 55, 46, { type: 'sawtooth', gain: 0.22, a: 0.6, dest: f }); tone(t, 3.4, 82.4, 69, { type: 'sawtooth', gain: 0.14, a: 0.6, dest: f });
  },
  shrink(t) { tone(t, 0.32, 620, 150, { gain: 0.16 }); },
  dance(t) { // 5.6 s groove at 132 bpm: kick, hats, clap, bass
    const b = 60 / 132, bass = [110, 110, 130.8, 110, 98, 110, 164.8, 146.8];
    for (let i = 0; i < 12; i++) {
      const s = t + i * b, fade = i < 1 ? 0.6 : i > 10 ? 0.5 : 1;
      tone(s, 0.16, 150, 45, { gain: 0.45 * fade });
      hiss(s + b / 2, 0.035, { type: 'highpass', f0: 7000, gain: 0.08 * fade });
      if (i % 2 === 1) hiss(s, 0.09, { f0: 1500, q: 0.8, gain: 0.16 * fade });
      for (let j = 0; j < 2; j++) {
        const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 700; f.connect(out);
        tone(s + j * b / 2, b / 2 - 0.02, bass[(i * 2 + j) % 8], bass[(i * 2 + j) % 8], { type: 'square', gain: 0.07 * fade, dest: f });
      }
    }
  },
};

export function play(name) {
  if (!ac || !on || !SFX[name]) return;
  try { SFX[name](ac.currentTime + 0.01); } catch (e) {}
}

// for tests: builds every sound once and reports any that throw
export function selfTest() {
  unlock(); if (!ac) return ['no audio'];
  const errs = [];
  for (const k of Object.keys(SFX)) { try { SFX[k](ac.currentTime + 0.01); } catch (e) { errs.push(k + ': ' + e.message); } }
  return errs;
}
