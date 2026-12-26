// Everything about time. Three clocks have to agree: the video, the microphone and the speaker.
// All of them are measured against performance.now(), in seconds.
export const perf = () => performance.now() / 1000;
const wait = ms => new Promise(r => setTimeout(r, ms));
const median = a => { const b = [...a].sort((x, y) => x - y); return b[b.length >> 1]; };
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

export const PRE = 0.25, POST = 0.45;   // a take keeps this much before and after its line
export const LEAD = 3.4;                // seconds of run-up before the cue (three beeps)

// ---------- video clock: which video time is on screen right now ----------
export class VideoClock {
  constructor(video) { this.v = video; this.s = []; this.on = false; }
  start() { this.s = []; this.on = true; this.arm(); }
  stop() { this.on = false; }
  arm() {
    if (!this.on) return;
    if (this.v.requestVideoFrameCallback) {
      this.v.requestVideoFrameCallback((now, m) => {
        if (!this.on) return;
        let shown = m.expectedDisplayTime; if (!(Math.abs(shown - now) < 250)) shown = now;
        if (!this.v.paused) this.s.push([shown / 1000, m.mediaTime]);
        this.arm();
      });
    } else requestAnimationFrame(() => { if (!this.on) return; if (!this.v.paused) this.s.push([perf(), this.v.currentTime]); this.arm(); });
  }
  get ready() { return this.s.length > 2 && this.s.at(-1)[1] > this.s[0][1]; }
  // performance time at which video time 0 was (or would have been) on screen
  offset(from = -1, to = 1e9) {
    let s = this.s.filter(x => x[1] >= from && x[1] <= to); if (s.length < 5) s = this.s;
    return median(s.map(x => x[0] - x[1]));
  }
  recent() { return median(this.s.slice(-7).map(x => x[0] - x[1])); }
  now() { return perf() - this.recent(); }
}

export function seek(video, t) {
  return new Promise(res => {
    if (Math.abs(video.currentTime - t) < 0.002 && video.readyState >= 2 && !video.seeking) return res();
    let done = false; const fin = () => { if (!done) { done = true; video.removeEventListener('seeked', fin); res(); } };
    video.addEventListener('seeked', fin); video.currentTime = t; setTimeout(fin, 1500);
  });
}

// iPhones route sound differently while the mic is open. Tell Safari which one we want.
const session = type => { try { if (navigator.audioSession) navigator.audioSession.type = type; } catch (e) { } };

// ---------- speaker ----------
let out = null;
export async function speaker() {
  session('playback');
  if (out && out.state !== 'closed') {
    try { await Promise.race([out.resume(), wait(400)]); } catch (e) { }
    if (out.state === 'running') { const a = out.currentTime; await wait(30); if (out.currentTime > a) return out; await wait(120); if (out.currentTime > a) return out; }
    try { out.close(); } catch (e) { }
  }
  out = new (window.AudioContext || window.webkitAudioContext)();
  try { await Promise.race([out.resume(), wait(600)]); } catch (e) { }
  return out;
}
// Call inside a tap, before any waiting, so the phone allows sound later.
export function unlock() { if (!out || out.state === 'closed') out = new (window.AudioContext || window.webkitAudioContext)(); out.resume?.().catch(() => { }); }

// audio-clock time whose sound reaches your ears at performance time p
function heardAt(ctx, p) {
  let lat = ctx.outputLatency || ctx.baseLatency || 0.02;
  try {
    const o = ctx.getOutputTimestamp(), l = (ctx.currentTime - o.contextTime) - (perf() - o.performanceTime / 1000);
    if (o.performanceTime > 0 && l > -0.01 && l < 0.5) lat = Math.max(0, l);
  } catch (e) { }
  return ctx.currentTime + (p - perf()) - lat;
}

// ---------- playback: picture + everyone's voices + the old sound between lines ----------
export class DubPlayer {
  constructor(video) { this.v = video; this.run = 0; this.src = []; this.playing = false; }
  mergeGates(g) {
    const s = g.map(x => [...x]).sort((a, b) => a[0] - b[0]), o = [];
    for (const x of s) { const l = o.at(-1); if (l && x[0] - l[1] < 0.18) l[1] = Math.max(l[1], x[1]); else o.push(x); }
    return o;
  }
  // takes: [{at, buffer}], gates: [[a,b]] stretches where the old sound is off, old: AudioBuffer or null
  async play({ from = 0, to = Infinity, takes = [], gates = [], old = null, silentOld = false, nudge = 0, onTick, onEnd }) {
    this.stop(); const run = ++this.run, v = this.v; this.playing = true;
    const ctx = await speaker(); if (run !== this.run) return;
    const useBuf = !!old || silentOld; gates = this.mergeGates(gates);
    v.playbackRate = 1; v.muted = useBuf || gates.some(g => from >= g[0] && from < g[1]);
    await seek(v, from); if (run !== this.run) return;
    const clock = this.clock = new VideoClock(v); clock.start();
    try { await v.play(); } catch (e) { if (run === this.run) { this.stop(); onEnd?.(e); } return; }
    let base = null, bad = 0, lastV = from, stuck = 0;
    const master = this.master = ctx.createGain(), comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -10; comp.ratio.value = 4; comp.attack.value = 0.004; comp.release.value = 0.16;
    master.connect(comp).connect(ctx.destination);
    const cut = () => { for (const s of this.src) { try { s.g.gain.cancelScheduledValues(0); s.g.gain.setTargetAtTime(0, ctx.currentTime, 0.008); s.n.stop(ctx.currentTime + 0.05); } catch (e) { } } this.src = []; };
    const schedule = () => {
      cut(); base = heardAt(ctx, clock.recent()); const t0 = ctx.currentTime + 0.015;
      this.log?.push({ base, t0, v: clock.now() });
      for (const k of takes) {
        const a = base + k.at + nudge, end = a + k.buffer.duration; if (end < t0) continue;
        const n = ctx.createBufferSource(), g = ctx.createGain(); n.buffer = k.buffer; n.connect(g).connect(master);
        if (a >= t0) n.start(a); else { n.start(t0, t0 - a); g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(1, t0 + 0.01); }
        this.src.push({ n, g });
      }
      if (old && !silentOld) {
        const n = ctx.createBufferSource(), g = ctx.createGain(), at = t0 - base; n.buffer = old; n.connect(g).connect(master);
        const LV = 0.85, inside = gates.find(x => at >= x[0] - 0.05 && at < x[1]);
        g.gain.setValueAtTime(inside ? 0 : LV, t0);
        for (const [a, b] of gates) {
          if (base + b <= t0) continue;
          if (base + a - 0.05 > t0) { g.gain.setValueAtTime(LV, base + a - 0.05); g.gain.linearRampToValueAtTime(0, base + a); }
          g.gain.setValueAtTime(0, Math.max(t0, base + b)); g.gain.linearRampToValueAtTime(LV, Math.max(t0, base + b) + 0.09);
        }
        if (at < old.duration) n.start(t0, Math.max(0, at)); this.src.push({ n, g });
      }
    };
    this.cut = cut;
    const tick = () => {
      if (run !== this.run) return;
      if (clock.ready) {
        const t = v.ended ? lastV + 0.016 : clock.now(); lastV = Math.min(t, (v.duration || t) + 0.6);
        if (base === null) schedule();
        else {
          const err = heardAt(ctx, clock.recent()) - base; bad = Math.abs(err) > 0.045 ? bad + 1 : 0;
          if (bad > 14 && !v.ended) { bad = 0; schedule(); }
        }
        const last = clock.s.at(-1)[0]; stuck = perf() - last > 0.35 && !v.ended;   // the video froze: hush until it moves again
        if (stuck && this.src.length) { cut(); base = null; clock.s = []; }
        if (!useBuf) { const m = gates.some(g => t >= g[0] && t < g[1]); if (v.muted !== m) v.muted = m; }
        onTick?.(Math.max(from, Math.min(lastV, v.duration || lastV)));
        const tail = takes.reduce((m, k) => Math.max(m, k.at + k.buffer.duration + nudge), 0);
        if (lastV >= to || (v.ended && lastV >= Math.min(tail, (v.duration || 0) + 0.5))) { this.stop(); onEnd?.(); return; }
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }
  stop() {
    this.run++; this.cut?.(); this.cut = null; this.clock?.stop(); this.playing = false;
    if (!this.v.paused) this.v.pause();
  }
}

// ---------- microphone ----------
export async function openMic() {
  session('play-and-record');
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
  } catch (e) { session('playback'); throw e; }
  const ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' });
  await Promise.race([ctx.resume(), wait(800)]).catch(() => { });
  await ctx.audioWorklet.addModule(new URL('./mic-worklet.js', import.meta.url));
  const src = ctx.createMediaStreamSource(stream), tap = new AudioWorkletNode(ctx, 'tap', { numberOfOutputs: 1 }), mute = ctx.createGain();
  mute.gain.value = 0; src.connect(tap).connect(mute).connect(ctx.destination);
  const mic = { ctx, level: 0, chunks: [], k: -Infinity, rec: false, got: 0 };
  tap.port.onmessage = ({ data }) => {
    mic.got++;
    let s = 0; for (const x of data.pcm) s += x * x; mic.level = Math.sqrt(s / data.pcm.length);
    // The freshest chunk we ever see tells us how the audio clock lines up with the page clock.
    mic.k = Math.max(mic.k, data.end - perf());
    if (mic.rec) mic.chunks.push(data);
  };
  const lat = stream.getAudioTracks()[0]?.getSettings?.().latency;
  mic.inLat = clamp(Number.isFinite(lat) && lat > 0 ? lat : 0.02, 0, 0.12);
  mic.beep = (f = 1000, when = 0) => { const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime + when; o.frequency.value = f; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.32, t + 0.006); g.gain.setValueAtTime(0.32, t + 0.07); g.gain.linearRampToValueAtTime(0, t + 0.09); o.connect(g).connect(ctx.destination); o.start(t); o.stop(t + 0.1); };
  mic.close = () => { stream.getTracks().forEach(t => t.stop()); try { src.disconnect(); tap.port.onmessage = null; ctx.close(); } catch (e) { } session('playback'); };
  for (let i = 0; i < 40 && !mic.got; i++) await wait(25);
  return mic;
}

// Roll one line: run-up, three beeps, record. Returns { pcm, sr, at } where `at` is the video time of the first sample.
export async function rollTake({ video, line, mic, onFrame, cancelled }) {
  video.pause(); video.muted = true; video.playbackRate = 1;
  const from = Math.max(0, line.start - LEAD), hold = Math.max(0, LEAD - line.start), stopAt = line.end + POST + 0.12;
  await seek(video, from); if (cancelled()) return null;
  mic.chunks = []; mic.rec = true;
  const clock = new VideoClock(video), t0 = perf() + 0.05; let asked = false, failed = null, shown = from - hold, last = t0, beeped = 4;
  const ok = await new Promise(res => {
    const tick = () => {
      if (cancelled()) return res(false);
      if (failed) return res(false);
      const p = perf(); if (p < t0) return requestAnimationFrame(tick);
      if (!asked && p >= t0 + hold - 0.05) { asked = true; clock.start(); video.play().catch(e => { failed = e; }); }
      const dt = p - last; last = p;
      if (clock.ready) { const err = clock.now() - (shown + dt); shown += dt + clamp(err, -0.4 * dt, 0.4 * dt); if (Math.abs(err) > 0.6) shown = clock.now(); }
      else if (!asked || shown < from + 0.05) shown = Math.min(from - hold + (p - t0), from + 0.05);
      const left = line.start - shown;
      for (const n of [3, 2, 1]) if (left <= n && beeped > n) { beeped = n; if (left > n - 0.5) mic.beep(); }
      onFrame({ t: shown, left, level: mic.level });
      if (shown >= stopAt && clock.ready) return res(true);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  if (!ok) { mic.rec = false; video.pause(); clock.stop(); if (failed) throw failed; return null; }
  await wait(140); mic.rec = false; clock.stop(); video.pause();
  if (!mic.chunks.length) throw Object.assign(new Error('no samples'), { name: 'NoSound' });
  const off = clock.offset(line.start - 0.4, line.end + 0.4), sr = mic.ctx.sampleRate;
  return cutTake(mic, off, line, sr);
}

function cutTake(mic, off, line, sr) {
  const first = mic.chunks[0].end - mic.chunks[0].pcm.length / sr, total = mic.chunks.length * 1024, all = new Float32Array(total);
  mic.chunks.forEach((c, i) => all.set(c.pcm, i * 1024));
  const idx = v => Math.round((v + off + mic.k + mic.inLat - first) * sr);       // video time -> sample
  const a = idx(line.start - PRE), b = idx(line.end + POST), pcm = new Float32Array(Math.max(1, b - a));
  for (let i = Math.max(0, -a); i < pcm.length && a + i < total; i++) pcm[i] = all[a + i];
  return { pcm, sr, at: line.start - PRE };
}

// Clean up a take: remove rumble, hush the gaps, bring every voice to the same loudness.
export function polish(pcm, sr) {
  const n = pcm.length, x = new Float32Array(n), c = Math.exp(-2 * Math.PI * 80 / sr); let px = 0, py = 0;
  for (let i = 0; i < n; i++) { py = c * (py + pcm[i] - px); px = pcm[i]; x[i] = py; }
  const F = Math.round(sr * 0.02), m = Math.ceil(n / F), r = new Float32Array(m);
  for (let j = 0; j < m; j++) { let s = 0, k = 0; for (let i = j * F; i < Math.min(n, (j + 1) * F); i++) { s += x[i] * x[i]; k++; } r[j] = Math.sqrt(s / Math.max(1, k)); }
  const so = [...r].sort((a, b) => a - b), floor = so[Math.floor(m * 0.1)], top = so[Math.floor(m * 0.97)] || 0, th = Math.max(floor * 2.2, top * 0.1);
  if (top < 0.0022) return { pcm: x, silent: true };
  let s = 0, k = 0; const v = r.map(q => q > th ? 1 : 0); for (let j = 0; j < m; j++) if (v[j]) { s += r[j] * r[j]; k++; }
  const gain = Math.min(24, 0.15 / Math.sqrt(s / Math.max(1, k))), near = 8; let g = 0.12;
  for (let j = 0; j < m; j++) {
    let open = false; for (let q = Math.max(0, j - near); q <= Math.min(m - 1, j + 3); q++) if (v[q]) { open = true; break; }
    const tgt = open ? 1 : 0.12, step = (tgt - g) / F;
    for (let i = j * F; i < Math.min(n, (j + 1) * F); i++) { g += step; const y = x[i] * gain * g, a = Math.abs(y); x[i] = a < 0.6 ? y : Math.sign(y) * (0.6 + 0.36 * Math.tanh((a - 0.6) / 0.36)); }
  }
  const fd = Math.round(sr * 0.012); for (let i = 0; i < fd && i < n; i++) { x[i] *= i / fd; x[n - 1 - i] *= i / fd; }
  return { pcm: x, silent: false };
}

export function toBuffer(pcm, sr) { const c = out || new (window.OfflineAudioContext || window.webkitOfflineAudioContext)(1, 1, 44100), b = c.createBuffer(1, pcm.length, sr); b.getChannelData(0).set(pcm); return b; }
export async function decodeOld(arrayBuffer) {
  try { const c = new (window.OfflineAudioContext || window.webkitOfflineAudioContext)(2, 1, 44100); return await c.decodeAudioData(arrayBuffer.slice(0)); } catch (e) { return null; }
}
