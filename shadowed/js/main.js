// Shadowed: the camera finds your body, and the projector throws back a shadow of it that has a mind of its own.
import { Tracker } from './track.js?v=1';
import { Actor } from './actor.js?v=1';
import { Demo } from './demo.js?v=1';
import { TRICKS, ORDER, Director, totalTime, cueList, PUPPET_IN } from './tricks.js?v=1';
import { drawFigure, clamp } from './figure.js?v=1';
import * as snd from './sound.js?v=1';

const $ = id => document.getElementById(id);
const Q = new URLSearchParams(location.search);
const TEST = Q.has('test'), DEBUG = Q.has('debug');
const KEY = 'shadowed.v1';
const DEF = { mode: 'rebel', mischief: 'normal', light: 'white', bright: 1, dark: 1, soft: 3, people: 1, facing: 'environment',
  sound: true, preview: false, flip: { environment: false, user: true }, ox: 0, oy: 0, s: 1 };
const QUALITY = Q.get('model') === 'full' ? 'full' : 'lite';
const S = load();
function load() {
  try { const o = JSON.parse(localStorage.getItem(KEY) || '{}'); return { ...DEF, ...o, flip: { ...DEF.flip, ...(o.flip || {}) } }; }
  catch (e) { return { ...DEF, flip: { ...DEF.flip } }; }
}
function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {} }

let seed = +(Q.get('seed') || 0);
const rand = seed ? () => (seed = (seed * 16807) % 2147483647) / 2147483647 : Math.random;

const cv = $('cv'), cx = cv.getContext('2d');
const Lc = document.createElement('canvas'), L = Lc.getContext('2d');   // the shadow, drawn small (soft edges for free)
const Fc = document.createElement('canvas'), FL = Fc.getContext('2d');  // scratch layer for the puppet body
const tracker = new Tracker($('vid'));
const director = new Director(rand);
let actors = [], nextId = 1, demo = null, running = false, loadMsg = '';
let vt = 0, lastT = 0, startT = 0, lastSeenAny = -99, everSeen = false, rejectSince = -1;
let feetHidden = 0, feetHintAt = -99, feetHintUntil = -1, moving = false, panelHideAt = 0, frames = 0, fpsT = 0, fps = 0;
const clock = () => (TEST ? vt : performance.now() / 1000);

// ---------- camera frame -> screen ----------
const V = {
  W: 1, H: 1, fw: 1, fh: 1, cx: 0, cy: 0, sx: 1, fwid: 16, fhei: 9,
  setFrame(w, h) { this.fwid = w; this.fhei = h; },
  update() {
    const W = cv.width, H = cv.height, a = this.fwid / this.fhei;
    let fw, fh; if (W / H > a) { fh = H; fw = H * a; } else { fw = W; fh = W / a; }
    this.W = W; this.H = H; this.fw = fw * S.s; this.fh = fh * S.s;
    this.cx = W / 2 + S.ox * W; this.cy = H / 2 + S.oy * H; this.sx = S.flip[S.facing] ? -1 : 1;
  },
  map: (u, v) => ({ x: V.cx + V.sx * (u - 0.5) * V.fw, y: V.cy + (v - 0.5) * V.fh }),
  unmapX: x => (x - V.cx) / (V.sx * V.fw) + 0.5,
  unmapY: y => (y - V.cy) / V.fh + 0.5,
  xform(sw, sh) { return [this.sx * this.fw / sw, 0, 0, this.fh / sh, this.cx - this.sx * this.fw / 2, this.cy - this.fh / 2]; },
};

function resize() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.max(2, Math.round(innerWidth * dpr)), h = Math.max(2, Math.round(innerHeight * dpr));
  if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
  const lw = Math.max(2, Math.round(w / S.soft)), lh = Math.max(2, Math.round(h / S.soft));
  if (Lc.width !== lw || Lc.height !== lh) { Lc.width = Fc.width = lw; Lc.height = Fc.height = lh; }
}

// ---------- who's who ----------
function hipC(lm, asp) {
  const g = i => (lm[i] && lm[i].v > 0.3 ? lm[i] : null);
  const a = g(23), b = g(24), s1 = g(11), s2 = g(12);
  const p = a && b ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } : s1 && s2 ? { x: (s1.x + s2.x) / 2, y: (s1.y + s2.y) / 2 } : g(0);
  return p ? { x: p.x * asp, y: p.y } : null;
}
const visScore = lm => [0, 11, 12, 23, 24, 25, 26, 27, 28].reduce((s, i) => s + (lm[i]?.v || 0), 0);
// a flat, dark, person-shaped patch is probably a shadow on the wall (maybe this one), not a person
function shadowLike(p, fr) {
  if (!p.mask || !p.mw) return false;
  const img = fr.pixels(); if (!img) return false;
  const d = img.data, w = fr.w, h = fr.h, mw = p.mw, mh = p.mh;
  let n = 0, s = 0, s2 = 0;
  for (let y = 0; y < mh; y += 3) for (let x = 0; x < mw; x += 3) {
    if (p.mask[y * mw + x] < 0.6) continue;
    const k = ((Math.floor(y * h / mh) * w) + Math.floor(x * w / mw)) * 4, l = 0.3 * d[k] + 0.59 * d[k + 1] + 0.11 * d[k + 2];
    s += l; s2 += l * l; n++;
  }
  if (n < 30) return false;
  const m = s / n, sd = Math.sqrt(Math.max(0, s2 / n - m * m));
  return sd < 9 && m < 60;
}
function ingest(fr, t) {
  V.setFrame(fr.w, fr.h);
  const asp = fr.w / fr.h;
  const cands = fr.people.map(p => ({ ...p, c: hipC(p.lm, asp), vis: visScore(p.lm), used: false })).filter(p => p.c);
  for (const a of actors.slice().sort((p, q) => q.seen - p.seen)) {
    let best = null, bd = 0.3;
    for (const c of cands) if (!c.used) { const d = Math.hypot(c.c.x - a.c.x, c.c.y - a.c.y); if (d < bd) { bd = d; best = c; } }
    if (best) { best.used = true; a.c = best.c; a.ingest(best, t); }
  }
  const free = cands.filter(c => !c.used && c.vis > 3).sort((p, q) => q.vis - p.vis);
  for (const c of free) {
    if (actors.length >= S.people) break;
    // only trust a lone shadow-like shape after a few seconds of seeing nothing else
    if (shadowLike(c, fr) && !(rejectSince >= 0 && t - rejectSince > 4 && !actors.length)) { if (rejectSince < 0) rejectSince = t; continue; }
    rejectSince = -1;
    const a = new Actor(nextId++); a.c = c.c; a.ingest(c, t); actors.push(a);
  }
  if (actors.some(a => a.present(t))) { lastSeenAny = t; everSeen = true; }
}
function retire(t) {
  actors = actors.filter(a => a.reb || a.alpha > 0 || t - a.seen < 1.2);
  if (actors.length > S.people) { actors.sort((p, q) => q.seen - p.seen); actors = actors.filter((a, i) => i < S.people || a.reb); }
}

// ---------- tricks ----------
function canDo(a, name, t) {
  const tr = TRICKS[name];
  if (!a.present(t)) return false;
  if (tr.kind === 'puppet') return !!a.fig && a.fig.T > 12;
  if (tr.needHist) return a.histSpan(t) >= tr.needHist;
  return a.w > 0;
}
function startTrick(a, name, t) {
  const tr = TRICKS[name], F = a.fig || a.lastFig;
  const R = { name, t0: t, ci: 0, c: {}, T: F ? F.T : 0.15 * V.H, R: F ? { x: F.P.M.x, y: F.P.M.y } : V.map(0.5, 0.6) };
  R.dur = typeof tr.dur === 'function' ? tr.dur(rand) : tr.dur;
  if (tr.setup) R.c = tr.setup(R, V.W, V.H);
  R.end = t + totalTime(name, R.dur);
  R.cues = cueList(name, R); R.off = tr.kind === 'puppet' ? PUPPET_IN : 0;
  if (name === 'freeze') a.freeze();
  a.reb = R;
  if (DEBUG) toast(tr.label, 1.5);
}
function trigger(name) {
  const t = clock();
  if (!running) return false;
  if (actors.some(a => a.reb)) { toast('Let it finish this one first'); return false; }
  const a = actors.filter(x => canDo(x, name, t)).sort((p, q) => q.seen - p.seen)[0];
  if (!a) {
    toast(TRICKS[name].kind === 'puppet' ? 'It needs to see you from head to hips first' : TRICKS[name].needHist ? 'Give it a second to watch you first' : 'Step into view first');
    return false;
  }
  startTrick(a, name, t); director.next(S.mischief); bumpPanel();
  return true;
}
function direct(t, dt) {
  const busy = actors.find(a => a.reb);
  if (busy) {
    const R = busy.reb, s = t - R.t0 - R.off;
    while (R.ci < R.cues.length && R.cues[R.ci][0] <= s) { snd.play(R.cues[R.ci][1]); R.ci++; }
    if (t >= R.end) busy.reb = null;
    return;
  }
  if (S.mode !== 'rebel') return;
  const cand = actors.filter(a => a.present(t) && a.fig);
  if (!cand.length) return;
  const bored = cand.every(a => a.stillFor > 3);
  const name = director.tick(dt, S.mischief, bored, n => cand.some(a => canDo(a, n, t)));
  if (name) { const ok = cand.filter(a => canDo(a, name, t)); startTrick(ok[Math.floor(rand() * ok.length)], name, t); }
}

// ---------- drawing ----------
let spot = null;
function paintWall(t, dt) {
  const W = cv.width, H = cv.height, b = S.bright;
  cx.setTransform(1, 0, 0, 1, 0, 0); cx.globalAlpha = 1; cx.globalCompositeOperation = 'source-over';
  if (S.light === 'warm') {
    const fl = 1 - 0.035 * (0.5 + 0.5 * Math.sin(t * 7.3) * Math.sin(t * 2.1 + 1)) - 0.015 * Math.sin(t * 13.7);
    const k = b * fl; cx.fillStyle = `rgb(${Math.round(255 * k)},${Math.round(222 * k)},${Math.round(170 * k)})`; cx.fillRect(0, 0, W, H);
  } else if (S.light === 'spot') {
    cx.fillStyle = '#000'; cx.fillRect(0, 0, W, H);
    const a = actors.find(x => x.fig);
    const tg = a ? { x: a.fig.P.M.x, y: a.fig.P.M.y - 0.15 * a.fig.T, r: a.fig.T * 3.1 } : { x: W / 2, y: H * 0.55, r: Math.min(W, H) * 0.42 };
    const k = spot ? 1 - Math.exp(-dt * 3) : 1;
    spot = spot ? { x: spot.x + (tg.x - spot.x) * k, y: spot.y + (tg.y - spot.y) * k, r: spot.r + (tg.r - spot.r) * k } : tg;
    const v = Math.round(255 * b), g = cx.createRadialGradient(spot.x, spot.y, spot.r * 0.1, spot.x, spot.y, spot.r);
    g.addColorStop(0, `rgb(${v},${Math.round(v * 0.97)},${Math.round(v * 0.9)})`);
    g.addColorStop(0.7, `rgba(${v},${Math.round(v * 0.95)},${Math.round(v * 0.85)},0.95)`);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    cx.fillStyle = g; cx.fillRect(0, 0, W, H);
  } else {
    const v = Math.round(255 * b); cx.fillStyle = `rgb(${v},${v},${v})`; cx.fillRect(0, 0, W, H);
  }
}
function render(t, dt) {
  V.update();
  paintWall(t, dt);
  const q = cv.width / Lc.width;
  if (demo && actors[0]?.fig) { // preview only: a pale "you" so you can see when the shadow stops copying
    FL.setTransform(1, 0, 0, 1, 0, 0); FL.globalCompositeOperation = 'source-over'; FL.clearRect(0, 0, Fc.width, Fc.height);
    FL.setTransform(1 / q, 0, 0, 1 / q, 0, 0); FL.fillStyle = FL.strokeStyle = '#fff'; drawFigure(FL, actors[0].fig, actors[0].bulk);
    FL.setTransform(1, 0, 0, 1, 0, 0); FL.globalCompositeOperation = 'source-in'; FL.fillStyle = '#4a5590'; FL.fillRect(0, 0, Fc.width, Fc.height);
    FL.globalCompositeOperation = 'source-over';
    cx.globalAlpha = 0.28; cx.drawImage(Fc, 0, 0, cv.width, cv.height); cx.globalAlpha = 1;
  }
  L.setTransform(1, 0, 0, 1, 0, 0); L.globalAlpha = 1; L.globalCompositeOperation = 'source-over'; L.clearRect(0, 0, Lc.width, Lc.height);
  L.globalCompositeOperation = 'lighter';
  for (const a of actors) a.render(L, FL, V, t, q);
  L.setTransform(1, 0, 0, 1, 0, 0); L.globalAlpha = 1; L.globalCompositeOperation = 'source-in'; L.fillStyle = '#000'; L.fillRect(0, 0, Lc.width, Lc.height);
  L.globalCompositeOperation = 'source-over';
  cx.imageSmoothingEnabled = true; cx.imageSmoothingQuality = 'high';
  cx.globalAlpha = S.dark; cx.drawImage(Lc, 0, 0, cv.width, cv.height); cx.globalAlpha = 1;
  if (wantPreview(t)) drawPreview(t);
}
function wantPreview(t) { return running && (S.preview || (!demo && (!everSeen || t - lastSeenAny > 2.5))); }
function drawPreview() {
  const src = demo ? demo.c : tracker.ic; if (!src || src.width < 3) return;
  const W = cv.width, H = cv.height, dpr = W / innerWidth;
  const pw = Math.min(W * 0.34, 460 * dpr), ph = pw * src.height / src.width, x0 = 12 * dpr, y0 = H - ph - 64 * dpr;
  cx.save();
  cx.fillStyle = 'rgba(10,8,22,.9)'; cx.fillRect(x0 - 4 * dpr, y0 - 26 * dpr, pw + 8 * dpr, ph + 30 * dpr);
  cx.fillStyle = '#f6efe2'; cx.font = `700 ${13 * dpr}px "DM Sans",sans-serif`; cx.textBaseline = 'middle';
  cx.fillText(demo ? 'PRETEND CAMERA' : 'WHAT THE CAMERA SEES', x0 + 2 * dpr, y0 - 13 * dpr);
  cx.beginPath(); cx.rect(x0, y0, pw, ph); cx.clip();
  const flip = V.sx < 0; // show it the same way round as the shadow
  cx.setTransform(flip ? -1 : 1, 0, 0, 1, flip ? x0 * 2 + pw : 0, 0);
  if (demo) { cx.fillStyle = '#222'; cx.fillRect(x0, y0, pw, ph); }
  cx.drawImage(src, x0, y0, pw, ph);
  for (const a of actors) {
    if (!a.present(clock())) continue;
    cx.globalAlpha = 0.4; cx.drawImage(a.mc, x0, y0, pw, ph); cx.globalAlpha = 1;
    const lm = a.lm; if (!lm) continue;
    cx.strokeStyle = '#43e4ff'; cx.lineWidth = 2.5 * dpr; cx.lineCap = 'round';
    for (const [i, j] of [[11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24], [23, 25], [25, 27], [24, 26], [26, 28]]) {
      if (!lm[i] || !lm[j] || lm[i].v < 0.3 || lm[j].v < 0.3) continue;
      cx.beginPath(); cx.moveTo(x0 + lm[i].x * pw, y0 + lm[i].y * ph); cx.lineTo(x0 + lm[j].x * pw, y0 + lm[j].y * ph); cx.stroke();
    }
  }
  cx.restore();
}

// ---------- loop ----------
function step() {
  const t = clock(), dt = clamp(t - lastT, 0, 0.1); lastT = t;
  resize(); V.update();
  let fr = null;
  if (demo) fr = demo.frame(t);
  else if (tracker.pose) fr = tracker.grab(performance.now());
  if (fr) { ingest(fr, t); V.update(); }
  for (const a of actors) a.tick(t, dt, V);
  retire(t);
  direct(t, dt);
  render(t, dt);
  ui(t, dt);
}
function loop() { if (!running) return; step(); requestAnimationFrame(loop); }

// ---------- screens + controls ----------
function setHint(msg) { const h = $('hint'); if (msg) { if (h.textContent !== msg) h.textContent = msg; h.classList.remove('hide'); } else h.classList.add('hide'); }
function ui(t, dt) {
  frames++; if (performance.now() - fpsT > 1000) { fps = frames * 1000 / (performance.now() - fpsT); frames = 0; fpsT = performance.now(); }
  let msg = '';
  if (!demo) {
    if (!tracker.pose) msg = loadMsg || 'Loading…';
    else if (t - lastSeenAny > 2.5) msg = everSeen ? "Can't see you. Step back into the camera's view." : 'Looking for you… stand where the camera can see you from head to feet.';
    else {
      const a = actors.find(x => x.present(t)), lm = a?.lm;
      const feet = lm && ((lm[27]?.v || 0) > 0.4 || (lm[28]?.v || 0) > 0.4);
      feetHidden = a && !feet ? feetHidden + dt : 0;
      if (feetHidden > 3 && t - feetHintAt > 25) { feetHintAt = t; feetHintUntil = t + 4.5; }
      if (t < feetHintUntil) msg = 'Step back or aim the camera lower so it can see your feet.';
    }
  }
  setHint(moving ? '' : msg);
  if (!$('panel').classList.contains('hide') && !moving && clock() > panelHideAt) closePanel();
  if (DEBUG) {
    const lines = [`fps ${fps.toFixed(0)}  track ${tracker.fps.toFixed(0)} fps ${tracker.ms.toFixed(0)} ms ${tracker.delegate}`, `next trick in ${director.timer.toFixed(1)} s`];
    for (const a of actors) lines.push(`#${a.id} ${a.present(t) ? 'here' : 'gone'} move ${a.energy.toFixed(2)} still ${a.stillFor.toFixed(1)} bulk ${a.bulk.toFixed(2)}${a.reb ? ' ' + a.reb.name : ''}`);
    $('debugBox').textContent = lines.join('\n');
  }
}

let toastT = 0;
function toast(msg, secs = 2.2) {
  const el = $('toast'); el.textContent = msg; el.classList.add('on');
  clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove('on'), secs * 1000);
}
function status(msg) { $('status').textContent = msg || ''; loadMsg = msg || ''; }

function syncUI() {
  document.querySelectorAll('.seg[data-k]').forEach(seg => {
    const k = seg.dataset.k;
    seg.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(String(S[k]) === b.dataset.v)));
  });
  document.querySelectorAll('.pick button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.mode === S.mode)));
  $('camSeg').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === S.facing)));
  $('rowMis').classList.toggle('hide', S.mode !== 'rebel');
  $('bFlip').setAttribute('aria-pressed', String(!!S.flip[S.facing]));
  $('bSnd').setAttribute('aria-pressed', String(!!S.sound));
  $('bPrev').setAttribute('aria-pressed', String(!!S.preview));
  $('bCam').classList.toggle('hide', !!demo);
  $('rBright').value = S.bright; $('rDark').value = S.dark; $('rSoft').value = S.soft;
}
function openPanel() { $('panel').classList.remove('hide'); syncUI(); bumpPanel(); }
function closePanel() { $('panel').classList.add('hide'); }
function bumpPanel() { panelHideAt = clock() + 14; }
function togglePanel() { $('panel').classList.contains('hide') ? openPanel() : closePanel(); }

function setMode(m) {
  if (S.mode === m) return;
  S.mode = m; save(); syncUI();
  director.reset(5);
  if (running) toast(m === 'rebel' ? 'Rebel: it copies you… for now' : 'Copycat: it copies every move', 2);
}
function setMoving(on) {
  moving = on; document.body.classList.toggle('moving', on); $('moveBar').classList.toggle('hide', !on);
  if (on) closePanel(); else save();
}

// tricks buttons
$('tricks').innerHTML = ORDER.map((n, i) => `<button data-trick="${n}" title="Key ${i < 9 ? i + 1 : i === 9 ? 0 : '-'}">${TRICKS[n].label}</button>`).join('');
$('tricks').addEventListener('click', e => { const b = e.target.closest('button[data-trick]'); if (b) trigger(b.dataset.trick); });

document.querySelectorAll('#panel .seg[data-k]').forEach(seg => seg.addEventListener('click', async e => {
  const b = e.target.closest('button[data-v]'); if (!b) return;
  const k = seg.dataset.k, v = k === 'people' ? +b.dataset.v : b.dataset.v;
  bumpPanel();
  if (k === 'mode') return setMode(v);
  S[k] = v; save(); syncUI();
  if (k === 'people') { try { await tracker.setMaxPoses(S.people + 1); } catch (err) {} }
}));
document.querySelectorAll('.pick button').forEach(b => b.addEventListener('click', () => setMode(b.dataset.mode)));
$('camSeg').addEventListener('click', e => { const b = e.target.closest('button[data-v]'); if (!b) return; S.facing = b.dataset.v; save(); syncUI(); });
for (const [id, k] of [['rBright', 'bright'], ['rDark', 'dark'], ['rSoft', 'soft']]) $(id).addEventListener('input', e => { S[k] = +e.target.value; save(); bumpPanel(); });
$('panel').addEventListener('pointerdown', bumpPanel);
$('panel').addEventListener('scroll', bumpPanel, { passive: true });
$('bClose').onclick = closePanel;
$('bMove').onclick = () => setMoving(true);
$('bDone').onclick = () => setMoving(false);
$('bSmall').onclick = () => { S.s = clamp(S.s / 1.08, 0.25, 5); save(); };
$('bBig').onclick = () => { S.s = clamp(S.s * 1.08, 0.25, 5); save(); };
$('bFlip').onclick = () => { S.flip[S.facing] = !S.flip[S.facing]; save(); syncUI(); bumpPanel(); };
$('bReset').onclick = () => { S.ox = 0; S.oy = 0; S.s = 1; S.flip[S.facing] = DEF.flip[S.facing]; save(); syncUI(); toast('Shadow position reset'); bumpPanel(); };
$('bPrev').onclick = () => { S.preview = !S.preview; save(); syncUI(); bumpPanel(); };
$('bSnd').onclick = () => { S.sound = !S.sound; snd.unlock(); snd.setOn(S.sound); save(); syncUI(); bumpPanel(); };
$('bCam').onclick = async () => {
  bumpPanel();
  const next = S.facing === 'user' ? 'environment' : 'user';
  try { await tracker.startCamera(next); S.facing = next; save(); actors = []; syncUI(); toast(next === 'user' ? 'Front camera' : 'Back camera'); }
  catch (e) { toast("Couldn't switch camera"); }
};
const canFull = !!(document.fullscreenEnabled || document.webkitFullscreenEnabled);
if (!canFull) $('bFull').classList.add('hide');
$('bFull').onclick = () => {
  const el = document.documentElement;
  if (document.fullscreenElement || document.webkitFullscreenElement) (document.exitFullscreen || document.webkitExitFullscreen).call(document);
  else (el.requestFullscreen || el.webkitRequestFullscreen)?.call(el);
};
$('bMenu').onclick = () => stop();
$('errB').onclick = () => { $('err').classList.add('hide'); stop(); };

// tap the wall for controls; in Move & size, drag and pinch the shadow
const ptrs = new Map(); let tap = null;
cv.addEventListener('pointerdown', e => {
  if (!running) return;
  try { cv.setPointerCapture(e.pointerId); } catch (err) {}
  ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
  tap = ptrs.size === 1 ? { x: e.clientX, y: e.clientY, t: performance.now() } : null;
});
cv.addEventListener('pointermove', e => {
  const p = ptrs.get(e.pointerId); if (!p) return;
  if (tap && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) > 12) tap = null;
  if (!moving) { p.x = e.clientX; p.y = e.clientY; return; }
  const pts = [...ptrs.values()];
  if (pts.length === 1) { S.ox += (e.clientX - p.x) / innerWidth; S.oy += (e.clientY - p.y) / innerHeight; }
  else if (pts.length >= 2) {
    const [a, b] = pts, before = { cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) };
    const na = a === p ? { x: e.clientX, y: e.clientY } : a, nb = b === p ? { x: e.clientX, y: e.clientY } : b;
    const after = { cx: (na.x + nb.x) / 2, cy: (na.y + nb.y) / 2, d: Math.hypot(na.x - nb.x, na.y - nb.y) };
    S.ox += (after.cx - before.cx) / innerWidth; S.oy += (after.cy - before.cy) / innerHeight;
    if (before.d > 10) S.s = clamp(S.s * after.d / before.d, 0.25, 5);
  }
  p.x = e.clientX; p.y = e.clientY;
});
const up = e => {
  if (!ptrs.has(e.pointerId)) return;
  ptrs.delete(e.pointerId);
  if (tap && !moving && performance.now() - tap.t < 600) togglePanel();
  tap = null; if (moving && !ptrs.size) save();
};
cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
cv.addEventListener('wheel', e => { if (!moving) return; e.preventDefault(); S.s = clamp(S.s * Math.exp(-e.deltaY * 0.0015), 0.25, 5); save(); }, { passive: false });

addEventListener('keydown', e => {
  if (!running || e.target.tagName === 'INPUT' || e.metaKey || e.ctrlKey) return;
  const k = e.key;
  if (k === ' ' || k === 'm' || k === 'M') { e.preventDefault(); togglePanel(); }
  else if (k === 'Escape') { if (moving) setMoving(false); else closePanel(); }
  else if (/^[0-9]$/.test(k)) trigger(ORDER[(+k + 9) % 10]);
  else if (k === '-') trigger(ORDER[10]);
  else if (k === 'f' || k === 'F') $('bFlip').click();
  else if (k === 'r' || k === 'R') setMode(S.mode === 'rebel' ? 'copy' : 'rebel');
  else if (k === 'p' || k === 'P') $('bPrev').click();
  else if (k === '[' || k === ']') { S.s = clamp(S.s * (k === ']' ? 1.05 : 1 / 1.05), 0.25, 5); save(); }
  else if (k.startsWith('Arrow')) { e.preventDefault(); const d = e.shiftKey ? 0.05 : 0.01; if (k === 'ArrowLeft') S.ox -= d; if (k === 'ArrowRight') S.ox += d; if (k === 'ArrowUp') S.oy -= d; if (k === 'ArrowDown') S.oy += d; save(); }
});

let wakeLock = null;
async function wake() { try { wakeLock = await navigator.wakeLock?.request('screen'); } catch (e) {} }
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && running) wake(); });

function showErr(title, text) { $('errT').textContent = title; $('errP').textContent = text; $('err').classList.remove('hide'); }
function camError(e) {
  const n = e && e.name;
  if (n === 'NotAllowedError' || n === 'SecurityError') return showErr('Camera blocked', 'Allow camera access for this site, then try again. On iPhone: Settings > Apps > Safari > Camera > Allow (or tap "aA" in the address bar > Website Settings).');
  if (n === 'Insecure') return showErr('Needs a secure page', 'Open this page from voice-key.github.io (https) so the camera can be used.');
  if (n === 'NotFoundError' || n === 'OverconstrainedError') return showErr('No camera found', "This device didn't give us a camera. Try the other camera, or another device.");
  if (n === 'NotReadableError') return showErr('Camera is busy', 'Another app is using the camera. Close it and try again.');
  showErr("Couldn't start", 'Something went wrong starting the camera or the body tracker. Check your internet connection and try again.');
}

function begin(isDemo) {
  $('intro').classList.add('hide'); $('err').classList.add('hide');
  running = true; actors = []; demo = isDemo ? new Demo() : null; spot = null;
  startT = clock(); lastT = startT; lastSeenAny = -99; everSeen = false; feetHidden = 0; rejectSince = -1;
  director.reset(S.mode === 'rebel' ? 6 : 8);
  syncUI(); wake();
  toast(isDemo ? 'Preview: the pale shape is "you". Tap for controls.' : 'Tap the screen any time for controls', 3.5);
  if (DEBUG) $('debugBox').classList.remove('hide');
  if (!TEST) requestAnimationFrame(loop);
}
async function startCam() {
  snd.unlock(); snd.setOn(S.sound);
  $('go').disabled = true; status('Starting the camera…');
  try { await tracker.startCamera(S.facing); }
  catch (e) { $('go').disabled = false; status(''); camError(e); return; }
  $('go').disabled = false;
  begin(false);
  if (!tracker.pose) {
    try { await tracker.init(QUALITY, S.people + 1, status); status(''); }
    catch (e) { console.error(e); if (running) camError({ name: 'Model' }); return; }
  } else { try { await tracker.setMaxPoses(S.people + 1); } catch (e) {} }
}
function startDemo() { snd.unlock(); snd.setOn(S.sound); begin(true); }
function stop() {
  running = false; setMoving(false); closePanel(); tracker.stop(); demo = null; actors = [];
  try { wakeLock?.release(); } catch (e) {}
  $('hint').classList.add('hide'); $('intro').classList.remove('hide'); syncUI();
  cx.setTransform(1, 0, 0, 1, 0, 0); cx.fillStyle = '#000'; cx.fillRect(0, 0, cv.width, cv.height);
}
$('go').onclick = startCam;
$('demo').onclick = startDemo;
syncUI();

window.__shadowed = {
  S, V, director, TRICKS, ORDER, trigger, startCam, startDemo, stop, clock, tracker,
  get actors() { return actors; }, get running() { return running; },
  step(ms = 1000 / 30) { vt += ms / 1000; step(); },
  set(o) { Object.assign(S, o); syncUI(); },
};
if (Q.has('demo')) startDemo();
else if (Q.has('autostart')) startCam();
