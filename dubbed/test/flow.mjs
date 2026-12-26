// End-to-end check in headless Chrome: node dubbed/test/flow.mjs  (needs puppeteer-core and Chrome; serve the repo root on :8130)
// A "perfect actor" stands in for the microphone: it plays a short tone exactly when the picture reaches a known moment,
// so we can measure how far off the saved take and the final playback are.
import { createRequire } from 'module'; const puppeteer = createRequire(process.env.PPTR || import.meta.url)('puppeteer-core');
const OUT = process.env.OUT || '/tmp', URL_ = process.env.URL_ || 'http://localhost:8130/dubbed/?test', sleep = ms => new Promise(r => setTimeout(r, ms));
const b = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--mute-audio'] });
const p = await b.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => m.type() === 'error' && errs.push(m.text()));
await p.setViewport({ width: 390, height: 750, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
await p.evaluateOnNewDocument(() => {
  window.actor = [];
  const AC = window.AudioContext; const real = AC.prototype.createDynamicsCompressor;
  AC.prototype.createDynamicsCompressor = function () { const c = real.call(this), sp = this.createScriptProcessor(256, 1, 1), ctx = this; c.connect(sp); sp.connect(ctx.destination); window.heard = []; sp.onaudioprocess = e => { const d = e.inputBuffer.getChannelData(0); window.heard.push([e.playbackTime - 256 / ctx.sampleRate, Float32Array.from(d)]); window.hk = Math.max(window.hk || -1e9, ctx.currentTime - performance.now() / 1000); }; window.hsr = ctx.sampleRate; return c; };
  navigator.mediaDevices.getUserMedia = async () => {
    const c = new AC(), dest = c.createMediaStreamDestination(), n = c.createBufferSource(), nb = c.createBuffer(1, c.sampleRate, c.sampleRate); nb.getChannelData(0).forEach((_, i, a) => { a[i] = (Math.random() - .5) * .001; }); n.buffer = nb; n.loop = true; n.connect(dest); n.start(); await c.resume();
    const v = document.getElementById('video'), d = window.__d, l = d.R.list[d.R.i], done = new Set();
    const f = (now, m) => { if (v.paused && done.size) return; for (const o of [.3, .9]) { const at = l.start + o; if (!done.has(o) && at - m.mediaTime < .25 && at > m.mediaTime) { done.add(o); const T = c.currentTime + (m.expectedDisplayTime - performance.now()) / 1000 + (at - m.mediaTime); const s = c.createOscillator(), g = c.createGain(); s.frequency.value = 900; g.gain.value = .05; s.connect(g).connect(dest); s.start(T); s.stop(T + .12); } } v.requestVideoFrameCallback(f); };
    v.requestVideoFrameCallback(f); return dest.stream;
  };
});
const shot = n => p.screenshot({ path: `${OUT}/${n}.png` });
const click = async s => { await p.waitForSelector(s + ':not([disabled])', { visible: true, timeout: 8000 }); await p.click(s); };
const text = t => p.evaluate(t => { const x = [...document.querySelectorAll('#rollFoot button')].find(b => b.textContent === t); if (!x) return false; x.click(); return true; }, t);
await p.goto(URL_); await sleep(2300); await shot('1-home');
await click('#practice'); await p.waitForFunction(() => !document.getElementById('booth').hidden, { timeout: 15000 }); await sleep(500); await shot('2-booth');
console.log('old sound decoded:', await p.evaluate(() => !!__d.old && __d.old.duration.toFixed(2)), 'clip', await p.evaluate(() => __d.P.dur));
await p.click('.strip'); await sleep(700); await shot('3-idle');
const N = 5; let rec = 0;
for (let i = 0; i < N; i++) {
  if (i === 3) { await p.waitForFunction(() => !document.getElementById('booth').hidden, { timeout: 8000 }); await sleep(300); await shot('6-half'); await p.click('.strip:nth-child(2)'); await sleep(300); }
  const id = await p.evaluate(() => __d.R.list[__d.R.i].id);
  if (!await text('Record')) throw new Error('no record button');
  if (i === 0) { await sleep(2300); await shot('4-count'); await p.waitForFunction(() => document.body.classList.contains('air'), { timeout: 9000 }); await sleep(900); await shot('5-onair'); }
  await p.waitForFunction(() => [...document.querySelectorAll('#rollFoot button')].some(b => b.textContent === 'Keep it') || document.getElementById('rollWarn').textContent, { timeout: 16000 });
  const w = await p.evaluate(() => document.getElementById('rollWarn').textContent); if (w) { console.log('WARN', w); await shot('x-warn'); break; }
  if (i === 0) { await sleep(1500); await shot('5b-review'); }
  await sleep(300); await text('Keep it'); await sleep(250); rec++;
  console.log(id, await p.evaluate(id => { const t = __d.takes[id], l = __d.P.lines.find(l => l.id === id), on = []; let q = 0; for (let i = 0; i < t.pcm.length; i++) { if (Math.abs(t.pcm[i]) > .08) { if (i - q > t.sr * .2 || !q) on.push(t.at + i / t.sr - l.start); q = i; } } return 'take error ms: ' + on.map((x, i) => ((x - [.3, .9][i]) * 1000).toFixed(0)).join(', '); }, id));
}
await sleep(400); await shot('7-done');
// with the old sound kept, the original voices must be gone under every new line but still there in the gaps
await p.evaluate(() => { window.heard = []; const v = __d.video; window.frames_ = []; const f = (n, m) => { frames_.push([m.expectedDisplayTime / 1000, m.mediaTime]); v.requestVideoFrameCallback(f); }; v.requestVideoFrameCallback(f); });
await click('#watch'); await p.waitForFunction(() => document.getElementById('pPlay').textContent === 'Play again', { timeout: 25000 });
console.log(await p.evaluate(() => {
  const s = frames_.map(f => f[0] - f[1]).sort((a, b) => a - b), off = s[s.length >> 1], rms = (a, b) => { let q = 0, n = 0; for (const [t, d] of heard) { const T = t - hk - off; if (T >= a && T < b) { for (const x of d) q += x * x; n += d.length; } } return Math.sqrt(q / Math.max(1, n)); };
  const L = __d.P.lines; return 'old voice under new lines: ' + L.map(l => rms(l.start + .5, l.start + .82).toFixed(4)).join(' ') + ' | gap (toast ding): ' + rms(9.4, 9.8).toFixed(4);
})); await p.click('#back'); await sleep(300);
// final playback: silence the old sound so only takes are heard, then compare sound with picture
await p.evaluate(() => { __d.P.keepOld = false; const v = __d.video; window.frames_ = []; const f = (n, m) => { frames_.push([m.expectedDisplayTime / 1000, m.mediaTime]); v.requestVideoFrameCallback(f); }; v.requestVideoFrameCallback(f); window.heard = []; });
await click('#watch'); await sleep(2500); await shot('8-play');
await p.waitForFunction(() => document.getElementById('pPlay').textContent === 'Play again', { timeout: 25000 });
console.log(await p.evaluate(() => {
  const s = frames_.map(f => f[0] - f[1]).sort((a, b) => a - b), off = s[s.length >> 1], on = []; let last = -9;
  for (const [t, d] of heard) for (let i = 0; i < d.length; i++) if (Math.abs(d[i]) > .08) { const T = t + i / hsr; if (T - last > .2) on.push(T - hk - off); last = T; }
  const want = [...__d.P.lines].sort((a, b) => a.start - b.start).flatMap(l => [l.start + .3, l.start + .9]);
  return 'playback error ms: ' + want.map(w => { const c = on.reduce((m, x) => Math.abs(x - w) < Math.abs(m - w) ? x : m, 1e9); return ((c - w) * 1000).toFixed(0); }).join(', ') + ` | ${on.length} sounds, ${want.length} expected`;
}));
// refresh: everything should still be there
await p.reload(); await sleep(1200); await shot('9-resume'); await click('#resume'); await sleep(1200); console.log('after refresh takes:', await p.evaluate(() => Object.keys(__d.takes).length));
console.log('errors:', errs.length ? errs : 'none'); await b.close();
