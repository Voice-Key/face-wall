// All sound is synthesised live with Web Audio: no audio files.
export class Sfx {
  constructor() { this.ctx = null; this.vol = 0.8; this.voices = []; this.nextBeat = 0; this.tension = 0; }
  init() {
    if (this.ctx) { this.ctx.resume?.(); return; }
    const C = this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    this.master = C.createGain(); this.master.gain.value = this.vol;
    const comp = C.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 4;
    this.master.connect(comp).connect(C.destination);
    this.music = C.createGain(); this.music.gain.value = 0.55; this.music.connect(this.master);
    this.fx = C.createGain(); this.fx.gain.value = 1; this.fx.connect(this.master);
    // reverb from decaying noise
    const len = C.sampleRate * 2.6, ir = C.createBuffer(2, len, C.sampleRate);
    for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2); }
    this.verb = C.createConvolver(); this.verb.buffer = ir;
    this.verbOut = C.createGain(); this.verbOut.gain.value = 0.45; this.verb.connect(this.verbOut).connect(this.master);
    // shared noise buffers
    this.white = this.noiseBuf('white'); this.brown = this.noiseBuf('brown');
  }
  setVolume(v) { this.vol = v; if (this.master) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05); }
  noiseBuf(kind) {
    const C = this.ctx, n = C.sampleRate * 3, b = C.createBuffer(1, n, C.sampleRate), d = b.getChannelData(0);
    let last = 0;
    for (let i = 0; i < n; i++) { const w = Math.random() * 2 - 1; if (kind === 'brown') { last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5; } else d[i] = w; }
    return b;
  }
  src(buf, loop = true) { const s = this.ctx.createBufferSource(); s.buffer = buf; s.loop = loop; return s; }
  env(g, t, a, peak, d) { g.gain.cancelScheduledValues(t); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + d); }

  // ---------- music + ambience ----------
  startAmbience() {
    if (!this.ctx || this.amb) return;
    const C = this.ctx, t = C.currentTime, out = C.createGain(); out.gain.value = 0; out.gain.setTargetAtTime(1, t, 2); out.connect(this.music);
    const lp = C.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 220; lp.connect(out);
    const oscs = [43.65, 43.9, 65.4, 87.1].map((f, i) => { const o = C.createOscillator(); o.type = i < 2 ? 'sawtooth' : 'triangle'; o.frequency.value = f; const g = C.createGain(); g.gain.value = i < 2 ? 0.16 : 0.07; o.connect(g).connect(lp); o.start(); return o; });
    const lfo = C.createOscillator(); lfo.frequency.value = 0.07; const lg = C.createGain(); lg.gain.value = 90; lfo.connect(lg).connect(lp.frequency); lfo.start();
    // wind through the house
    const wind = this.src(this.brown), wf = C.createBiquadFilter(); wf.type = 'bandpass'; wf.frequency.value = 500; wf.Q.value = 0.7;
    const wg = C.createGain(); wg.gain.value = 0.12; wind.connect(wf).connect(wg).connect(out); wind.start();
    const wl = C.createOscillator(); wl.frequency.value = 0.11; const wlg = C.createGain(); wlg.gain.value = 300; wl.connect(wlg).connect(wf.frequency); wl.start();
    // tension: a dissonant high cluster that swells when something is close
    const tg = C.createGain(); tg.gain.value = 0; tg.connect(this.music); tg.connect(this.verb);
    const tos = [1661, 1760, 1864, 932].map(f => { const o = C.createOscillator(); o.type = 'sine'; o.frequency.value = f; const g = C.createGain(); g.gain.value = 0.02; const v = C.createOscillator(); v.frequency.value = 4 + Math.random() * 3; const vg = C.createGain(); vg.gain.value = f * 0.004; v.connect(vg).connect(o.frequency); v.start(); o.connect(g).connect(tg); o.start(); return [o, v]; });
    this.amb = { out, oscs, lfo, wind, wl, tg, tos };
    this.creakT = t + 6;
  }
  stopAmbience() {
    if (!this.amb) return; const a = this.amb, t = this.ctx.currentTime; this.amb = null;
    a.out.gain.setTargetAtTime(0, t, 0.4); a.tg.gain.setTargetAtTime(0, t, 0.2);
    setTimeout(() => { for (const o of [...a.oscs, a.lfo, a.wind, a.wl, ...a.tos.flat()]) try { o.stop(); } catch (e) { } }, 2500);
  }
  setTension(x) {
    if (!this.amb) return; this.tension = x;
    this.amb.tg.gain.setTargetAtTime(Math.min(1, x) * 0.9, this.ctx.currentTime, 0.3);
  }
  musicBox(on) {
    if (!this.ctx) return;
    if (!on) { clearInterval(this.boxT); this.boxT = null; return; }
    if (this.boxT) return;
    // a slow, slightly broken lullaby in A minor
    const mel = [69, 72, 76, 74, 72, 71, 72, 69, 68, 71, 74, 72, 71, 69, 68, 64];
    let i = 0;
    const play = () => {
      const C = this.ctx, t = C.currentTime + 0.05, n = mel[i++ % mel.length];
      const f = 440 * Math.pow(2, (n - 69) / 12) * (1 + (Math.random() - .5) * 0.006);
      for (const [mult, amp] of [[1, 0.16], [2.01, 0.05], [3.98, 0.02]]) {
        const o = C.createOscillator(), g = C.createGain(); o.type = 'sine'; o.frequency.value = f * mult;
        o.connect(g); g.connect(this.music); g.connect(this.verb); this.env(g, t, 0.005, amp, 1.8); o.start(t); o.stop(t + 2);
      }
      if (i % 4 === 1) { const o = this.ctx.createOscillator(), g = this.ctx.createGain(); o.type = 'triangle'; o.frequency.value = f / 4; o.connect(g).connect(this.music); this.env(g, t, 0.02, 0.07, 2.2); o.start(t); o.stop(t + 2.4); }
    };
    play(); this.boxT = setInterval(play, 620);
  }

  // ---------- 3D listener + monster scrape voices ----------
  listener(x, y, z, fx, fz) {
    if (!this.ctx) return; const L = this.ctx.listener, t = this.ctx.currentTime;
    if (L.positionX) { L.positionX.setTargetAtTime(x, t, 0.02); L.positionY.setTargetAtTime(y, t, 0.02); L.positionZ.setTargetAtTime(z, t, 0.02); L.forwardX.setTargetAtTime(fx, t, 0.02); L.forwardY.setTargetAtTime(0, t, 0.02); L.forwardZ.setTargetAtTime(fz, t, 0.02); L.upX.value = 0; L.upY.value = 1; L.upZ.value = 0; }
    else { L.setPosition(x, y, z); L.setOrientation(fx, 0, fz, 0, 1, 0); }
  }
  monsterVoices(n) {
    if (!this.ctx) return;
    for (const v of this.voices) { try { v.s.stop(); v.g.disconnect(); } catch (e) { } }
    this.voices = Array.from({ length: n }, (_, i) => {
      const C = this.ctx, s = this.src(this.brown); s.playbackRate.value = 0.8 + i * 0.07;
      const bp = C.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 380 + i * 40; bp.Q.value = 1.6;
      const grit = C.createWaveShaper(); const k = new Float32Array(256); for (let j = 0; j < 256; j++) { const x = j / 128 - 1; k[j] = Math.tanh(x * 4); } grit.curve = k;
      const g = C.createGain(); g.gain.value = 0;
      const p = C.createPanner(); p.panningModel = 'HRTF'; p.distanceModel = 'inverse'; p.refDistance = 2; p.rolloffFactor = 1.4; p.maxDistance = 40;
      s.connect(bp).connect(grit).connect(g).connect(p); p.connect(this.fx); s.start();
      return { s, g, p, bp, on: 0 };
    });
  }
  voice(i, x, z, moving) {
    const v = this.voices[i]; if (!v) return; const t = this.ctx.currentTime;
    if (v.p.positionX) { v.p.positionX.setTargetAtTime(x, t, 0.03); v.p.positionY.setTargetAtTime(1, t, 0.03); v.p.positionZ.setTargetAtTime(z, t, 0.03); } else v.p.setPosition(x, 1, z);
    const target = moving ? 0.55 + Math.random() * 0.25 : 0;
    if (moving !== v.on) { v.on = moving; v.g.gain.setTargetAtTime(target, t, moving ? 0.015 : 0.06); }
    else if (moving) { v.g.gain.setTargetAtTime(target, t, 0.03); v.bp.frequency.setTargetAtTime(300 + Math.random() * 260, t, 0.05); }
  }
  silenceVoices() { if (!this.ctx) return; for (const v of this.voices) { v.on = 0; v.g.gain.setTargetAtTime(0, this.ctx.currentTime, 0.05); } }

  // ---------- one-shots ----------
  heartbeat(danger, now) { // danger 0..1
    if (!this.ctx || danger < 0.05 || now < this.nextBeat) return;
    const C = this.ctx, t = C.currentTime + 0.01, gap = 1.1 - danger * 0.68;
    this.nextBeat = now + gap * 1000;
    for (const [dt, f, a] of [[0, 62, 0.5], [0.16, 54, 0.32]]) {
      const o = C.createOscillator(), g = C.createGain(); o.type = 'sine'; o.frequency.setValueAtTime(f * 1.6, t + dt); o.frequency.exponentialRampToValueAtTime(f, t + dt + 0.08);
      o.connect(g).connect(this.fx); this.env(g, t + dt, 0.01, a * (0.4 + danger * 0.8), 0.22); o.start(t + dt); o.stop(t + dt + 0.4);
    }
  }
  step(sprint) {
    if (!this.ctx) return; const C = this.ctx, t = C.currentTime, s = this.src(this.white, false), f = C.createBiquadFilter(), g = C.createGain();
    f.type = 'lowpass'; f.frequency.value = 500 + Math.random() * 300; s.connect(f).connect(g).connect(this.fx); g.connect(this.verb);
    this.env(g, t, 0.005, sprint ? 0.32 : 0.2, 0.09); s.start(t, Math.random() * 2); s.stop(t + 0.2);
    if (Math.random() < 0.12) { // creaky board
      const o = C.createOscillator(), og = C.createGain(); o.type = 'sawtooth'; o.frequency.setValueAtTime(140 + Math.random() * 60, t); o.frequency.linearRampToValueAtTime(90 + Math.random() * 40, t + 0.35);
      const of = C.createBiquadFilter(); of.type = 'bandpass'; of.frequency.value = 900; of.Q.value = 8; o.connect(of).connect(og).connect(this.fx); this.env(og, t, 0.05, 0.05, 0.35); o.start(t); o.stop(t + 0.5);
    }
  }
  creak(now) { // random house noises
    if (!this.ctx || !this.amb || this.ctx.currentTime < this.creakT) return;
    this.creakT = this.ctx.currentTime + 6 + Math.random() * 12;
    const C = this.ctx, t = C.currentTime, kind = Math.random();
    const pan = C.createStereoPanner(); pan.pan.value = Math.random() * 2 - 1; pan.connect(this.fx); pan.connect(this.verb);
    if (kind < 0.5) { const o = C.createOscillator(), g = C.createGain(), f = C.createBiquadFilter(); o.type = 'sawtooth'; o.frequency.setValueAtTime(80 + Math.random() * 80, t); o.frequency.linearRampToValueAtTime(60 + Math.random() * 120, t + 1.2); f.type = 'bandpass'; f.frequency.value = 700; f.Q.value = 12; o.connect(f).connect(g).connect(pan); this.env(g, t, 0.3, 0.06, 1); o.start(t); o.stop(t + 1.5); }
    else { for (let k = 0; k < 3; k++) { const s = this.src(this.brown, false), g = C.createGain(), f = C.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 220; s.connect(f).connect(g).connect(pan); this.env(g, t + k * 0.34, 0.005, 0.35, 0.18); s.start(t + k * 0.34, Math.random()); s.stop(t + k * 0.34 + 0.3); } }
  }
  chime() { // took a glass eye
    if (!this.ctx) return; const C = this.ctx, t = C.currentTime;
    [1318, 1975, 2637, 1567].forEach((f, i) => { const o = C.createOscillator(), g = C.createGain(); o.type = 'sine'; o.frequency.value = f; o.connect(g); g.connect(this.fx); g.connect(this.verb); this.env(g, t + i * 0.07, 0.005, 0.12, 1.6); o.start(t + i * 0.07); o.stop(t + 2); });
  }
  gate() {
    if (!this.ctx) return; const C = this.ctx, t = C.currentTime;
    const s = this.src(this.brown, false), f = C.createBiquadFilter(), g = C.createGain(); f.type = 'lowpass'; f.frequency.value = 160; s.connect(f).connect(g); g.connect(this.fx); g.connect(this.verb); this.env(g, t, 0.3, 0.9, 3.2); s.start(t); s.stop(t + 3.6);
    for (let i = 0; i < 14; i++) { const o = C.createOscillator(), gg = C.createGain(); o.type = 'square'; o.frequency.value = 900 + Math.random() * 400; o.connect(gg).connect(this.fx); this.env(gg, t + i * 0.2, 0.002, 0.025, 0.05); o.start(t + i * 0.2); o.stop(t + i * 0.2 + 0.08); }
    [220, 277, 330, 440].forEach((fr, i) => { const o = C.createOscillator(), gg = C.createGain(); o.type = 'triangle'; o.frequency.value = fr; o.connect(gg); gg.connect(this.music); gg.connect(this.verb); this.env(gg, t + 1 + i * 0.25, 0.1, 0.08, 3); o.start(t + 1 + i * 0.25); o.stop(t + 5); });
  }
  scream(x, z) { // a teammate was taken, somewhere in the house
    if (!this.ctx) return; const C = this.ctx, t = C.currentTime;
    const p = C.createPanner(); p.panningModel = 'HRTF'; p.refDistance = 3; p.rolloffFactor = 0.8; if (p.positionX) { p.positionX.value = x; p.positionY.value = 1.6; p.positionZ.value = z; } else p.setPosition(x, 1.6, z);
    p.connect(this.fx); p.connect(this.verb);
    for (const f0 of [520, 760, 1150]) { const o = C.createOscillator(), g = C.createGain(), bp = C.createBiquadFilter(); o.type = 'sawtooth'; o.frequency.setValueAtTime(f0 * 0.7, t); o.frequency.linearRampToValueAtTime(f0, t + 0.2); o.frequency.linearRampToValueAtTime(f0 * 0.55, t + 1.3); bp.type = 'bandpass'; bp.frequency.value = f0 * 1.2; bp.Q.value = 3; o.connect(bp).connect(g).connect(p); this.env(g, t, 0.05, 0.25, 1.2); o.start(t); o.stop(t + 1.5); }
  }
  scare() { // YOU got caught
    if (!this.ctx) return; const C = this.ctx, t = C.currentTime;
    const sh = C.createWaveShaper(); const k = new Float32Array(512); for (let j = 0; j < 512; j++) { const x = j / 256 - 1; k[j] = Math.tanh(x * 9); } sh.curve = k;
    const g = C.createGain(); sh.connect(g).connect(this.fx); g.connect(this.verb); this.env(g, t, 0.01, 0.9, 1.6);
    for (let i = 0; i < 6; i++) { const o = C.createOscillator(); o.type = i % 2 ? 'sawtooth' : 'square'; o.frequency.setValueAtTime(300 + i * 97, t); o.frequency.exponentialRampToValueAtTime(1400 + i * 211, t + 0.25); o.frequency.exponentialRampToValueAtTime(180 + i * 40, t + 1.6); o.connect(sh); o.start(t); o.stop(t + 1.7); }
    const s = this.src(this.white, false), hp = C.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 1800; s.connect(hp).connect(sh); s.start(t); s.stop(t + 1.6);
    const b = C.createOscillator(), bg = C.createGain(); b.frequency.setValueAtTime(90, t); b.frequency.exponentialRampToValueAtTime(30, t + 0.8); b.connect(bg).connect(this.fx); this.env(bg, t, 0.005, 1, 0.9); b.start(t); b.stop(t + 1);
  }
  flicker() {
    if (!this.ctx) return; const C = this.ctx, t = C.currentTime, o = C.createOscillator(), g = C.createGain(); o.type = 'sawtooth'; o.frequency.value = 120;
    const f = C.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 2400; f.Q.value = 2; o.connect(f).connect(g).connect(this.fx);
    g.gain.setValueAtTime(0, t); for (let i = 0; i < 10; i++) g.gain.setValueAtTime(Math.random() < .5 ? 0.06 : 0, t + i * 0.1); g.gain.setValueAtTime(0, t + 1.1);
    o.start(t); o.stop(t + 1.2);
  }
  beep(f = 880, d = 0.25, a = 0.2) { // calibration cues (you can hear them with your eyes shut)
    if (!this.ctx) return; const C = this.ctx, t = C.currentTime, o = C.createOscillator(), g = C.createGain(); o.type = 'sine'; o.frequency.value = f; o.connect(g).connect(this.master); this.env(g, t, 0.01, a, d); o.start(t); o.stop(t + d + 0.1);
  }
  hunt() { // the grace period is over
    if (!this.ctx) return; const C = this.ctx, t = C.currentTime;
    for (const f of [55, 58.3, 82.4]) { const o = C.createOscillator(), g = C.createGain(); o.type = 'sawtooth'; o.frequency.value = f; const lp = C.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.setValueAtTime(100, t); lp.frequency.exponentialRampToValueAtTime(1200, t + 1.5); o.connect(lp).connect(g); g.connect(this.music); g.connect(this.verb); this.env(g, t, 0.6, 0.18, 2.5); o.start(t); o.stop(t + 3.3); }
  }
}
