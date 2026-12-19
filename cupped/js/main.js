// CUPPED: slide a cup over a die; the camera tracks the cup, the physics guesses the die.
import { makeStates, eastFor, PIPS } from './die.js?v=1';
import { simulate, propagate, topProbs, predict, learn, prior, summary, GRID, gFor } from './physics.js?v=1';
import { See, Background, foreground, blobs, dieCandidates, readPips, findCup, trackCup, blockMeans, motion, findByColor, dieModel } from './see.js?v=3';
import { Sfx, Clacks } from './audio.js?v=1';

const Q = new URLSearchParams(location.search), DEBUG = Q.has('debug');
const $ = id => document.getElementById(id);
const cv = $('cv'), cx = cv.getContext('2d'), video = $('vid');
const see = new See(video), sfx = new Sfx(), bg = new Background();
const COL = { cream: '#f8eddb', eye: '#43e4ff', gold: '#ffc43a', cup: '#ff5b4f', ink: '#070820' };

// ---------- saved settings + what it has learned (this device only) ----------
const KEY = 'cupped.v1';
const DEF = { chir: 0, dieMM: 16, exact: 1, mic: 0, dieColor: null, weights: null, rounds: 0, called: 0, ai: 0, you: 0 };
let CFG = (() => { try { return { ...DEF, ...(JSON.parse(localStorage.getItem(KEY)) || {}) }; } catch (e) { return { ...DEF }; } })();
const save = () => { try { localStorage.setItem(KEY, JSON.stringify({ ...CFG, weights: Array.from(W8) })); } catch (e) {} };
let W8 = Array.isArray(CFG.weights) && CFG.weights.length === GRID.length ? Float64Array.from(CFG.weights) : prior();
let S24 = makeStates(CFG.chir || 1);

const LINES = {
  calm: ['Smooth. I like smooth.', 'Easy to follow.', 'Gentle. Thanks.'],
  bump: ['Ooh, that one clacked.', 'Felt that.', 'It tumbled there.'],
  wild: ['Okay, now you’re just shaking it.', 'Chaos. Respect.', 'That’s a lot of bouncing.'],
  aiWin: ['Physics wins.', 'Called it from the bounces.', 'Too easy.', 'Run it back?'],
  aiLucky: ['Okay, that was partly luck.', 'I’ll take it.'],
  youWin: ['Okay, that was clean.', 'You shook it past me.', 'Learning from that one.', 'Rematch.'],
  youWild: ['You shook it too hard to call. Fair.', 'Too chaotic for me that time.'],
};
const pick = a => a[Math.floor(Math.random() * a.length)];

const G = {
  state: 'intro', t: 0, t0: 0, events: [],
  stable: 0, prevY: null, prevB: null, stat: null, bgFrames: 0, cands: [], fg: null,
  target: null, readN: 0, readHold: 0, dieSeen: null, dieSize: 0, sizes: [], read: null, big: 0,
  cup: null, coverPrev: null, coverHold: 0,
  traj: [], trail: [], v: [0, 0], lost: 0, still: 0, speed: 0, peak: 0, xr: null, xrT: 0, start: null, R: 3,
  pred: null, guess: 0, conf: 0, roul: [], landed: 0, liftN: 0, liftHold: 0, liftSeen: null,
  lastToast: -9, confetti: [],
};
let clacks = null;

// ---------- UI helpers ----------
function say(main, sub = '', meter = null) {
  if ($('say').textContent !== main) $('say').textContent = main;
  if ($('sub').textContent !== sub) $('sub').textContent = sub;
  const m = $('meter');
  if (meter == null) m.style.visibility = 'hidden';
  else { m.style.visibility = 'visible'; m.firstElementChild.style.width = (Math.min(1, Math.max(0, meter)) * 100).toFixed(1) + '%'; }
}
function buttons(list, cls = '') {
  const el = $('btns'), key = cls + list.map(b => b.label).join('|');
  if (el.dataset.k === key) return;
  el.dataset.k = key; el.className = cls; el.innerHTML = '';
  for (const b of list) { const x = document.createElement('button'); x.textContent = b.label; if (b.alt) x.className = 'alt'; if (b.id) x.id = b.id; x.onclick = () => { sfx.start(); b.fn(); }; el.appendChild(x); }
}
function extra(html, key) { const el = $('extra'); if (el.dataset.k === key) return; el.dataset.k = key; el.innerHTML = html; }
let toastTimer;
function toast(text, kind = '', force = false) {
  if (!force && G.t - G.lastToast < 1.8) return; G.lastToast = G.t;
  const el = $('toast'); el.textContent = text; el.className = 'on ' + kind;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { el.className = kind; }, 2000); sfx.blip();
}
let bannerTimer;
function banner(big, small, kind) {
  $('bigT').textContent = big; $('bigT').className = kind; $('bigS').textContent = small;
  const b = $('banner'); b.classList.add('on'); $('bigT').style.animation = 'none'; void $('bigT').offsetWidth; $('bigT').style.animation = '';
  clearTimeout(bannerTimer); bannerTimer = setTimeout(() => b.classList.remove('on'), 2800);
}
function setState(s) { G.state = s; G.t0 = G.t; G.events.push({ t: +G.t.toFixed(2), state: s }); $('extra').dataset.k = ''; $('extra').innerHTML = ''; }
function scoreUI() { $('sAi').textContent = CFG.ai; $('sYou').textContent = CFG.you; $('round').textContent = 'ROUND ' + (CFG.rounds + 1); }

// die face as SVG
function faceSVG(n, size = 44, fg = '#070820', bgc = '#f8eddb') {
  const p = PIPS[n].map(([u, v]) => `<circle cx="${50 + u * 26}" cy="${50 + v * 26}" r="10" fill="${fg}"/>`).join('');
  return `<svg viewBox="0 0 100 100" width="${size}" height="${size}" aria-label="${n}"><rect x="4" y="4" width="92" height="92" rx="18" fill="${bgc}"/>${p}</svg>`;
}
// the layout to copy: top face drawn, side faces as numbers
function netHTML(o, unknownSides = false) {
  const s = v => unknownSides ? '?' : v;
  return `<div class="net"><div class="lab">top of<br>phone ↑</div><div>${s(o.n)}</div><div class="lab"></div>
    <div>${s(7 - o.e)}</div><div class="top">${faceSVG(o.t, 46)}</div><div>${s(o.e)}</div>
    <div class="lab"></div><div>${s(7 - o.n)}</div><div class="lab">sides</div></div>`;
}
function oddsHTML(probs, guess) {
  return `<div class="odds" role="img" aria-label="Odds for each number">${probs.map((p, i) => `<div class="col ${i + 1 === guess ? 'pick' : ''}"><span>${Math.round(p * 100)}%</span>
    <div class="bar"><i style="height:${Math.max(4, p * 100).toFixed(1)}%"></i></div>${faceSVG(i + 1, 24, '#070820', i + 1 === guess ? '#ffc43a' : '#f8eddb')}</div>`).join('')}</div>`;
}

// ---------- view: camera frame -> screen ----------
const V = { W: 1, H: 1, dpr: 1, ox: 0, oy: 0, dw: 1, dh: 1 };
let vignette;
function layout() {
  V.dpr = Math.min(2, window.devicePixelRatio || 1); V.W = innerWidth; V.H = innerHeight;
  cv.width = Math.round(V.W * V.dpr); cv.height = Math.round(V.H * V.dpr);
  vignette = cx.createRadialGradient(V.W / 2, V.H / 2, Math.min(V.W, V.H) * 0.35, V.W / 2, V.H / 2, Math.hypot(V.W, V.H) * 0.62);
  vignette.addColorStop(0, 'rgba(7,8,32,0)'); vignette.addColorStop(1, 'rgba(7,8,32,.65)');
}
function fit() {
  const vw = see.vw, vh = see.vh, s = Math.min(Math.max(V.W / vw, V.H / vh), Math.min(V.W / vw, V.H / vh) * 1.3);
  V.dw = vw * s; V.dh = vh * s; V.ox = (V.W - V.dw) / 2;
  // centre the picture in the part of the screen the top bar and the panel leave free
  const top = 60, bottom = $('panel').classList.contains('hide') ? 0 : $('panel').offsetHeight * 0.8;
  const mid = top + (V.H - top - bottom) / 2;
  V.oy = V.dh >= V.H ? Math.min(0, Math.max(V.H - V.dh, mid - V.dh / 2)) : mid - V.dh / 2;
}
const toScr = (x, y) => ({ x: V.ox + x / see.workW * V.dw, y: V.oy + y / see.workH * V.dh });
const lenScr = l => l / see.workW * V.dw;
const fromScr = (X, Y) => ({ x: (X - V.ox) / V.dw * see.workW, y: (Y - V.oy) / V.dh * see.workH });
addEventListener('resize', layout); layout();

// ---------- per camera frame ----------
function onFrame(dt) {
  const img = see.frame(), w = img.width, h = img.height; G.img = img;
  // a phone lying flat can flip between portrait and landscape, which turns the camera
  // picture and makes the saved table useless: start over and say how to stop it
  if (G.scanDims && see.dims !== G.scanDims && ['place', 'cover', 'shuffle', 'reveal'].includes(G.state)) {
    toast('The camera view turned. Rescanning. Tip: turn on rotation lock.', '', true);
    return rescan();
  }
  switch (G.state) {
    case 'scan': return scan(img, dt);
    case 'place': return place(img, w, h, dt);
    case 'cover': return cover(img, w, h, dt);
    case 'shuffle': return shuffle(img, w, h, dt);
    case 'reveal': return lift(img, w, h, dt);
  }
}

function scan(img, dt) {
  // wait for a steady picture (camera grain and exposure flicker don't count), then learn the empty table
  const bm = blockMeans(img); G.mv = motion(G.prevB, bm); G.prevB = bm;
  G.stable = G.mv < 1.2 ? G.stable + dt : 0;
  if (G.stable > 0.6 || G.forceScan) { if (bg.w && (bg.w !== img.width || bg.h !== img.height)) G.bgFrames = 0; bg.add(img); G.bgFrames++; }
  const el = G.t - G.t0;
  if (G.bgFrames) say('Scanning the table…', 'Keep the phone still.', G.bgFrames / 8);
  else if (el > 4 && G.stable < 0.2) say('Your phone is moving', 'Rest it on something steady, like two stacks of books, camera straight down. Or tap Scan now.');
  else say('Point the camera straight down at the table', 'Clear a spot about the size of a sheet of paper. Rotation lock on helps.', G.stable > 0.05 ? G.stable / 0.6 : null);
  buttons(el > 3 && !G.bgFrames ? [{ label: 'Scan now', alt: true, id: 'bScanNow', fn: () => { G.forceScan = true; } }] : []);
  if (G.bgFrames >= 8) { G.scanDims = see.dims; G.forceScan = false; toast('Got the table.', 'eye', true); sfx.lock(); newRound(); }
}

// Per-pixel "hasn't changed lately" counter, used to fold things that stopped moving
// (a cup set aside, the spot a die used to be) into the table picture.
function updateStatic(c) {
  const n = c.Y.length;
  if (!G.stat || G.stat.length !== n) { G.stat = new Uint16Array(n); G.prevY = Float32Array.from(c.Y); return; }
  for (let i = 0; i < n; i++) { G.stat[i] = Math.abs(c.Y[i] - G.prevY[i]) < 7 ? Math.min(1000, G.stat[i] + 1) : 0; G.prevY[i] = c.Y[i]; }
}
function tidyTable(f, B, protect) {
  if (f.shift.dx || f.shift.dy) return; // camera just got bumped: don't learn from this frame
  const n = f.mask.length, ids = B.list.length, sum = new Float32Array(ids + 2), cnt = new Float32Array(ids + 2);
  const idx = new Map(B.list.map((b, k) => [b.id, k]));
  for (let i = 0; i < n; i++) { const L = B.lab[i]; if (!L) continue; const k = idx.get(L); if (k == null) continue; sum[k] += G.stat[i]; cnt[k]++; }
  const pick = new Uint8Array(n), frame = f.w * f.h; let any = false;
  const rule = B.list.map((b, k) => {
    if (protect && Math.hypot(b.cx - protect.x, b.cy - protect.y) < protect.r) return false;
    const st = cnt[k] ? sum[k] / cnt[k] : 0;
    if (b.area > frame * 0.02) return st > 30;     // big thing that stopped moving (cup set aside, a bag)
    const fill = b.area / (b.bw * b.bh), asp = b.bw / b.bh, ds = G.dieSize || 10;
    if (fill > 0.4 && asp > 0.5 && asp < 2 && b.area > ds * ds * 0.3) return false; // anything die-shaped stays: it might be the die
    return st > 45;                                 // crumbs and specks
  });
  for (let i = 0; i < n; i++) {
    const L = B.lab[i];
    if (L) { const k = idx.get(L); if (k != null && rule[k]) { pick[i] = 1; any = true; } }
    else if (G.stat[i] > 15) pick[i] = 1;          // plain table: follow slow lighting changes
  }
  bg.absorb(f.c, pick, 0.25);
  return any;
}
// Where the die might be: by its learned colour (after a tap) and by what's new on the
// table. Each is checked by actually reading pips. Returns the first real die, or, if
// the colour finder sees the die but can't read it, that spot flagged unread.
function findRealDie(B, w, h, near) {
  const bgC = dieCandidates(B.list, { maxArea: w * h * 0.03, near, size: G.dieSize || null });
  const colC = CFG.dieColor && G.img ? findByColor(G.img, CFG.dieColor, near || [w / 2, h / 2], G.dieSize || 0) : [];
  const all = [...colC];
  for (const b of bgC) if (!all.some(a => Math.hypot(a.cx - b.cx, a.cy - b.cy) < Math.max(4, (G.dieSize || 12) * 0.6))) all.push(b);
  G.cands = all.slice(0, 5);
  for (const d of G.cands) {
    const half = Math.max(d.bw, d.bh) * 1.05 + 2, r = readPips(see.crop(d.cx, d.cy, half, 112));
    if (r.ok) return { d, r, half };
  }
  return colC.length ? { d: colC[0], r: null, half: 0, unread: true } : null;
}
// Player taps their die: read it there and learn its colour for every round after.
function pickDie(X, Y) {
  const p = fromScr(X, Y), half = Math.max(20, (G.dieSize || 12) * 1.8), crop = see.crop(p.x, p.y, half, 112), r = readPips(crop);
  if (!r.die) { toast('No die there. Tap right on it.', '', true); return false; }
  const k = 2 * half / 112, x = p.x - half + r.die.cx * k, y = p.y - half + r.die.cy * k;
  CFG.dieColor = dieModel(crop, r); save();
  G.lastDie = [x, y]; G.tapAt = { x, y, t: G.t }; if (!G.dieSize) G.dieSize = r.die.size * k;
  sfx.blip(); toast(CFG.dieColor.sep > 10 ? 'Got it. I’ll find this die by its colour now.' : 'Got it.', 'gold', true);
  return true;
}

function newRound() {
  const t = 1 + Math.floor(Math.random() * 6), sides = [1, 2, 3, 4, 5, 6].filter(v => v !== t && v !== 7 - t), n = sides[Math.floor(Math.random() * 4)];
  G.target = window.__cuppedForce || { t, n, e: eastFor(t, n, CFG.chir || 1) };
  Object.assign(G, { readN: 0, readHold: 0, sizes: [], read: null, dieSeen: null, cands: [], unread: 0, confirmN: 0, undo: null, fixing: false, big: 0, cup: null, coverPrev: null, coverHold: 0, traj: [], trail: [], lost: 0, still: 0, peak: 0, xr: null, pred: null, guess: 0, landed: 0, liftN: 0, liftHold: 0 });
  scoreUI(); setState('place');
}

function place(img, w, h, dt) {
  const fg = foreground(img, bg); G.fg = fg;
  updateStatic(fg.c);
  const B = blobs(fg.mask, w, h, 6);
  const area = B.list.reduce((s, b) => s + b.area, 0);
  // most of the view changed and stayed that way: the camera probably moved
  G.big = area > w * h * 0.45 ? G.big + dt : 0;
  const o = G.target, exact = !!CFG.exact;
  extra(exact ? netHTML(o) : '', 'net' + exact + o.t + o.n);
  const found = findRealDie(B, w, h, G.lastDie);
  const read = found && !found.unread;
  G.read = read ? { ...found.r, d: found.d, half: found.half } : null;
  G.dieSeen = found ? found.d : null; G.unread = found && found.unread ? (G.unread || 0) + dt : 0;
  if (found) G.lastDie = [found.d.cx, found.d.cy];
  if (read) {
    if (found.r.n === G.readN) G.readHold += dt; else { G.readN = found.r.n; G.readHold = 0; G.sizes = []; }
    G.sizes.push(found.r.die.size * 2 * found.half / 112);
  } else G.readHold = 0;
  // a big blob that is still moving = a hand in the way
  const sum = {}, cnt = {};
  for (let i = 0; i < B.lab.length; i += 3) { const L = B.lab[i]; if (L) { sum[L] = (sum[L] || 0) + G.stat[i]; cnt[L] = (cnt[L] || 0) + 1; } }
  const hand = B.list.some(b => b.area > w * h * 0.03 && (sum[b.id] || 0) / (cnt[b.id] || 1) < 15);
  tidyTable(fg, B, found ? { x: found.d.cx, y: found.d.cy, r: Math.max(found.d.bw, found.d.bh) * 1.6 } : null);
  const el = G.t - G.t0, tapHint = 'Or tap your die on the screen.';
  let btns = [];
  if (G.big > 4) { say('The view changed a lot', 'If the camera moved, tap Rescan table.'); btns.push({ label: 'Rescan table', alt: true, id: 'bRescan2', fn: rescan }); }
  else if (!found) say(exact ? `Put the die down: ${o.t} on top, ${o.n} toward the top of the phone` : 'Put the die down on the table', el > 3 ? 'Tap your die on the screen so I know which one it is.' : exact ? 'Copy the layout below and line it up square with the screen.' : 'Any way up. Keep it in view.');
  else if (hand) say('Move your hand away', 'So I can see the die on its own.');
  else if (!read) say('I see your die but can’t read its dots', exact ? 'If it’s placed like the picture, tap “It’s set up right”. Less glare helps.' : 'What’s on top?');
  else if (exact && G.read.n !== o.t) say(`I read a ${G.read.n} on top`, `I need ${o.t} on top, with ${o.n} facing the top of the phone. Misread? Tap “It’s set up right”.`);
  else say(exact ? `${o.t} on top. Nice.` : `A ${G.read.n} on top.`, exact ? `Make sure ${o.n} faces the top of the phone. Hold on…` : 'Hold on…', G.readHold / 0.6);
  if (found && !hand && (el > 4 || G.unread > 1.5 || (read && exact && G.read.n !== o.t && G.readHold > 1.5))) {
    if (exact || read) btns.push({ label: 'It’s set up right', alt: true, id: 'bManual', fn: () => lockDie(true) });
    else btns = btns.concat([1, 2, 3, 4, 5, 6].map(v => ({ label: String(v), id: 'bTop' + v, fn: () => lockDie(true, v) })));
  }
  buttons(btns, !exact && !read && found ? 'faces' : '');
  if (read && !hand && G.readHold >= 0.6 && (!exact || G.read.n === o.t)) lockDie(false);
}
function lockDie(manual, topPick = 0) {
  const d = G.dieSeen || (G.cands && G.cands[0]); if (!d) return; G.dieSeen = d;
  if (topPick) G.read = { n: topPick };
  G.dieSize = G.sizes.length ? G.sizes.slice(-8).reduce((a, b) => a + b, 0) / Math.min(8, G.sizes.length) : Math.sqrt(d.area);
  if (manual && !G.sizes.length) G.dieSize = Math.max(d.bw, d.bh) * 0.92;
  G.dieAt = [d.cx, d.cy];
  // starting odds over the 24 ways the die can sit
  const P = new Float64Array(24), o = G.target;
  if (CFG.exact) {
    const i = S24.find(o); P[i] = 0.88;
    let k = S24.list[i]; for (let s = 0; s < 3; s++) { k = { t: k.t, n: k.e, e: 7 - k.n }; P[S24.find(k)] += 0.04; }
  } else {
    const t = G.read ? G.read.n : G.readN || 1;
    S24.list.forEach((s, i) => { if (s.t === t) P[i] = 0.25; });
  }
  G.start = P; G.startTop = CFG.exact ? o.t : (G.read ? G.read.n : G.readN);
  sfx.lock(); toast(manual ? 'Okay, trusting you.' : 'Got it.', 'gold', true);
  setState('cover');
}

function cover(img, w, h, dt) {
  const fg = foreground(img, bg); G.fg = fg;
  const c = findCup(fg.mask, w, h, G.dieAt, G.dieSize);
  const okCup = c && c.ok && c.r > G.dieSize * 1.8;
  if (okCup && G.coverPrev && Math.hypot(c.x - G.coverPrev.x, c.y - G.coverPrev.y) < 3 && Math.abs(c.r - G.coverPrev.r) < c.r * 0.12) G.coverHold += dt; else G.coverHold = 0;
  G.coverPrev = okCup ? c : null;
  const long = G.t - G.t0 > 8 && !okCup;
  say(okCup ? 'Hold it there…' : 'Cover it with the cup', okCup ? 'Keep your hand on the cup.' : long ? 'I can’t see the cup’s edge. Use a cup that’s a different colour from the table.' : 'Put the cup straight down over the die, centred. Keep your hand on it.', okCup ? G.coverHold / 0.5 : null);
  buttons([]);
  if (G.coverHold >= 0.5) {
    G.cup = { x: c.x, y: c.y, r: c.r }; G.R = c.r / G.dieSize; G.v = [0, 0];
    G.traj = [{ t: see.frameT, x: c.x / G.dieSize, y: c.y / G.dieSize }]; G.trail = [];
    clacks?.reset(); G.clackCount = 0; sfx.quiet = !!clacks?.on;
    setState('shuffle'); toast('Slide away. I’m watching the cup.', 'eye', true);
  }
}

function shuffle(img, w, h, dt) {
  const fg = foreground(img, bg), c = G.cup; G.fg = fg;
  const r = trackCup(fg.mask, w, h, [c.x + G.v[0], c.y + G.v[1]], c.r);
  if (r.cov < 0.25) { G.lost += dt; } else {
    G.lost = 0;
    G.v = [(r.x - c.x) * 0.7 + G.v[0] * 0.3, (r.y - c.y) * 0.7 + G.v[1] * 0.3]; c.x = r.x; c.y = r.y;
    if (see.frameT > G.traj[G.traj.length - 1].t) G.traj.push({ t: see.frameT, x: c.x / G.dieSize, y: c.y / G.dieSize });
    G.trail.push({ t: G.t, x: c.x, y: c.y });
  }
  while (G.trail.length && G.t - G.trail[0].t > 1.2) G.trail.shift();
  // speed over the last 0.4 s, in die widths per second
  const tr = G.traj, now = tr[tr.length - 1].t; let i = tr.length - 1; while (i > 0 && now - tr[i].t < 0.4) i--;
  const a = tr[i], b = tr[tr.length - 1]; G.speed = b.t > a.t ? Math.hypot(b.x - a.x, b.y - a.y) / (b.t - a.t) : 0;
  G.peak = Math.max(G.peak, G.speed);
  const el = G.t - G.t0;
  G.still = el > 2.5 && G.speed < 1.2 && G.lost === 0 ? G.still + dt : 0;
  if (G.speed > 25 && G.t - G.lastToast > 3) toast(pick(G.speed > 45 ? LINES.wild : LINES.bump));
  if (G.lost > 1) say('I lost the cup', 'Keep it on the table and in view.');
  else say(G.still > 0.25 ? 'Let go…' : 'Slide the cup around', G.still > 0.25 ? 'Hold still and I’ll make my call.' : 'Keep it on the table. When you’re done, stop and let go.', G.still > 0.25 ? G.still / 1.3 : null);
  buttons([{ label: 'Guess now', alt: true, id: 'bGuess', fn: think }]);
  // X-ray: where the die probably is right now, and what's on top
  if (S.xray && G.t - G.xrT > 0.25) { G.xrT = G.t; G.xr = xray(); }
  if (G.still >= 1.3) think();
}
// 5-tap binomial smoothing (about 50 ms at 30 fps): takes the edge off tracking jitter
function smooth(tr) {
  if (tr.length < 5) return tr;
  const K = [1, 4, 6, 4, 1];
  return tr.map((p, i) => {
    let sx = 0, sy = 0, sw = 0;
    for (let k = -2; k <= 2; k++) { const q = tr[Math.min(tr.length - 1, Math.max(0, i + k))], w = K[k + 2]; sx += q.x * w; sy += q.y * w; sw += w; }
    return { t: p.t, x: sx / sw, y: sy / sw };
  });
}
function xray() {
  const sm = summary(W8, CFG.dieMM).best, sim = simulate(smooth(G.traj), { R: G.R, yScale: sm.yScale, g: gFor(CFG.dieMM) });
  const tp = topProbs(S24, propagate(S24, G.start, sim.hits, sm));
  const best = tp.indexOf(Math.max(...tp));
  return { off: [sim.end[0], -sim.end[1] / sm.yScale], top: best + 1, p: tp[best], hits: sim.hits.length };
}

function think() {
  if (G.state !== 'shuffle') return;
  const traj = smooth(G.traj);
  let kicks = 0;
  if (clacks?.on) {
    const sm = summary(W8, CFG.dieMM).best, heard = simulate(traj, { R: G.R, yScale: sm.yScale, g: gFor(CFG.dieMM) }).hits.filter(h => h.vn > 8).length;
    kicks = Math.max(0, Math.min(5, (G.clackCount || 0) - heard - 2));
  }
  G.kicks = kicks;
  G.pred = predict(S24, { traj, R: G.R, g: gFor(CFG.dieMM), start: G.start, kicks }, W8);
  const p = G.pred.probs; G.guess = p.indexOf(Math.max(...p)) + 1; G.conf = p[G.guess - 1];
  // flick through faces, slowing down, landing on the guess
  const times = []; let x = 0, k = 0; while (x < 1.45) { times.push(x); x += 0.06 + k * k * 0.0035; k++; }
  let prev = 0; G.roul = times.map((tt, i) => { let f; if (i === times.length - 1) f = G.guess; else { do f = 1 + Math.floor(Math.random() * 6); while (f === prev); } prev = f; return { t: G.t + tt, f }; });
  sfx.quiet = false; sfx.rattle(1.5);
  G.events.push({ t: +G.t.toFixed(2), guess: G.guess, conf: +G.conf.toFixed(3), probs: p.map(v => +v.toFixed(3)), kicks, peak: +G.peak.toFixed(1), R: +G.R.toFixed(2), n: G.traj.length });
  setState('think');
}

function lift(img, w, h, dt) {
  // the die shows up again once the cup is lifted away
  const fg = foreground(img, bg), B = blobs(fg.mask, w, h, 6); G.fg = fg;
  const tapped = G.tapAt && G.t - G.tapAt.t < 6, near = tapped ? [G.tapAt.x, G.tapAt.y] : [G.cup.x, G.cup.y];
  if (!tapped) B.list = B.list.filter(b => Math.hypot(b.cx - G.cup.x, b.cy - G.cup.y) < G.cup.r * 2.2);
  const found = findRealDie(B, w, h, near);
  G.liftSeen = found && !found.unread ? { ...found.r, d: found.d, half: found.half } : null;
  if (G.liftSeen) {
    if (found.r.n === G.liftN) G.liftHold += dt; else { G.liftN = found.r.n; G.liftHold = 0; }
    if (G.liftHold >= 0.6) { if (found.r.unsure) { G.confirmN = found.r.n; setState('confirm'); } else finish(found.r.n, 'seen'); }
  } else G.liftHold = 0;
}

function finish(n, how) {
  if (G.state !== 'reveal' && G.state !== 'confirm') return;
  G.undo = { W8: Float64Array.from(W8), ai: CFG.ai, you: CFG.you, called: CFG.called, rounds: CFG.rounds };
  const right = n === G.guess;
  G.landed = n;
  if (right) { CFG.ai++; CFG.called++; } else CFG.you++;
  CFG.rounds++;
  W8 = learn(W8, G.pred.per, n);
  save(); scoreUI(); $('round').textContent = 'ROUND ' + CFG.rounds;
  const sub = right ? pick(G.conf > 0.6 ? LINES.aiWin : LINES.aiLucky) : pick(G.conf < 0.35 ? LINES.youWild : LINES.youWin);
  banner(right ? 'Called it.' : 'You got me!', sub, right ? 'eye' : 'gold');
  if (right) sfx.aiWin(); else { sfx.youWin(); burst(); }
  G.events.push({ t: +G.t.toFixed(2), result: right ? 'ai' : 'you', landed: n, how });
  setState('result');
}

// ---------- per animation frame ----------
const S = { xray: false };
function logic(dt) {
  switch (G.state) {
    case 'loading': break;
    case 'handed':
      say('Quick question about your die', 'Put it down with 1 on top and 2 facing the top of your phone. Which side is 3 on?');
      extra(netHTML({ t: 1, n: 2, e: 0 }, false).replace(/<div>0<\/div>/, '<div>?</div>').replace(/<div>7<\/div>/, '<div>?</div>'), 'hand');
      buttons([{ label: 'Left', id: 'bLeft', fn: () => setHand(1) }, { label: 'Right', id: 'bRight', fn: () => setHand(-1) }]);
      break;
    case 'think': {
      let cur = 0; for (const r of G.roul) if (G.t >= r.t) cur = r.f;
      if (cur && cur !== G._lastF) { G._lastF = cur; }
      say('Running the physics…', `${G.traj.length} cup positions${clacks?.on ? `, ${G.clackCount} clacks heard` : ''}`);
      extra(cur ? `<div>${faceSVG(cur, 92)}</div>` : '', 'th' + cur);
      buttons([]);
      if (G.t >= G.roul[G.roul.length - 1].t + 0.25) { sfx.reveal(); setState('reveal'); }
      break;
    }
    case 'reveal': {
      const pct = Math.round(G.conf * 100);
      say(`I think it’s a ${G.guess}.`, `${pct}% sure. Lift the cup!`, G.liftHold > 0 ? G.liftHold / 0.6 : null);
      extra(oddsHTML(G.pred.probs, G.guess), 'odds');
      if (G.t - G.t0 > 3 || G.manual) buttons([1, 2, 3, 4, 5, 6].map(n => ({ label: String(n), id: 'bF' + n, fn: () => finish(n, 'told') })), 'faces');
      else buttons([{ label: 'It landed on…', alt: true, id: 'bTell', fn: () => { G.manual = true; } }]);
      break;
    }
    case 'confirm': {
      say(`Is it a ${G.confirmN}?`, 'There’s some glare, so I want to be sure. Tap the number on top.');
      buttons([{ label: `Yes, ${G.confirmN}`, id: 'bYes', fn: () => finish(G.confirmN, 'confirmed') }, ...[1, 2, 3, 4, 5, 6].filter(v => v !== G.confirmN).map(v => ({ label: String(v), alt: true, id: 'bC' + v, fn: () => finish(v, 'told') }))], 'faces');
      break;
    }
    case 'result': {
      if (G.fixing) say('What did it really land on?', 'Tap the number on top. I’ll fix the score and learn from the right one.');
      else say(G.landed === G.guess ? 'The Eye takes this round.' : 'You take this round.', `It landed on ${G.landed}. I said ${G.guess} (${Math.round(G.conf * 100)}% sure).`);
      extra(oddsHTML(G.pred.probs, G.guess), 'odds-r');
      if (G.fixing) buttons([1, 2, 3, 4, 5, 6].map(v => ({ label: String(v), id: 'bFix' + v, fn: () => fixResult(v) })), 'faces');
      else buttons([{ label: 'Next round', id: 'bNext', fn: () => { G.manual = false; G.fixing = false; newRound(); } }, { label: 'Wrong number?', alt: true, id: 'bWrongN', fn: () => { G.fixing = true; } }]);
      break;
    }
  }
}
// "Wrong number?": put the score and learning back, then score it with the right number
function fixResult(n) {
  if (!G.undo) return;
  W8 = G.undo.W8; Object.assign(CFG, { ai: G.undo.ai, you: G.undo.you, called: G.undo.called, rounds: G.undo.rounds });
  G.state = 'reveal'; G.fixing = false; finish(n, 'fixed');
}
function setHand(c) { CFG.chir = c; S24 = makeStates(c); save(); rescan(); }
function rescan() { bg.reset(); Object.assign(G, { bgFrames: 0, stable: 0, prevB: null, stat: null, prevY: null, scanDims: null, forceScan: false, lastDie: null }); setState('scan'); }

// ---------- drawing ----------
function ringAt(p, r, col, w, dash) { cx.save(); cx.strokeStyle = col; cx.lineWidth = w; if (dash) cx.setLineDash(dash); cx.beginPath(); cx.arc(p.x, p.y, r, 0, Math.PI * 2); cx.stroke(); cx.restore(); }
function label(text, x, y, color, size = 20) {
  cx.save(); cx.font = `400 ${size}px Ultra, serif`; cx.textAlign = 'center'; cx.textBaseline = 'middle';
  cx.lineWidth = 6; cx.strokeStyle = COL.ink; cx.strokeText(text, x, y); cx.fillStyle = color; cx.fillText(text, x, y); cx.restore();
}
function draw(t) {
  fit(); cx.setTransform(V.dpr, 0, 0, V.dpr, 0, 0);
  cx.fillStyle = COL.ink; cx.fillRect(0, 0, V.W, V.H);
  if (see.ready) {
    cx.save();
    if (see.mirror) { cx.translate(V.W, 0); cx.scale(-1, 1); cx.drawImage(video, V.W - V.ox - V.dw, V.oy, V.dw, V.dh); }
    else cx.drawImage(video, V.ox, V.oy, V.dw, V.dh);
    cx.restore(); cx.fillStyle = vignette; cx.fillRect(0, 0, V.W, V.H);
  }
  const st = G.state;
  if (DEBUG && G.fg && G.fg.mask) drawMask(G.fg);
  if (DEBUG && st === 'place') for (const c of G.cands || []) ringAt(toScr(c.cx, c.cy), lenScr(Math.max(c.bw, c.bh)) * 0.8, 'rgba(255,255,255,.5)', 1.5, [3, 4]);
  if (G.tapAt && t - G.tapAt.t < 1.2) { const p = toScr(G.tapAt.x, G.tapAt.y), k = (t - G.tapAt.t) / 1.2; ringAt(p, lenScr(G.dieSize || 12) * (0.9 + k * 1.5), `rgba(255,196,58,${1 - k})`, 4); }
  if (st === 'place' && G.dieSeen) {
    const d = G.dieSeen, p = toScr(d.cx, d.cy), r = lenScr(Math.max(d.bw, d.bh)) * 0.85;
    const good = G.read && G.read.pips && (!CFG.exact || G.read.n === G.target.t);
    if (!G.read) label('your die', p.x, p.y - r - 18, COL.eye, 16);
    ringAt(p, r + 6, good ? COL.gold : COL.eye, 3, good ? null : [6, 7]);
    if (G.read && G.read.pips) {
      const k = 2 * G.read.half / 112;
      for (const q of G.read.pips) { const s = toScr(G.read.d.cx - G.read.half + q.x * k, G.read.d.cy - G.read.half + q.y * k); cx.fillStyle = good ? COL.gold : COL.eye; cx.beginPath(); cx.arc(s.x, s.y, 3.5, 0, 7); cx.fill(); }
      label(String(G.read.n), p.x + r + 22, p.y - r - 10, good ? COL.gold : COL.eye, 26);
    }
  }
  if (st === 'cover' && G.coverPrev) { const c = G.coverPrev; ringAt(toScr(c.x, c.y), lenScr(c.r), COL.eye, 4, [8, 8]); }
  if ((st === 'shuffle' || st === 'think' || st === 'reveal') && G.cup) {
    const c = G.cup, p = toScr(c.x, c.y), r = lenScr(c.r);
    if (G.trail.length > 1) {
      cx.save(); cx.lineCap = 'round'; cx.lineJoin = 'round';
      for (let i = 1; i < G.trail.length; i++) { const a = toScr(G.trail[i - 1].x, G.trail[i - 1].y), b = toScr(G.trail[i].x, G.trail[i].y), k = 1 - (t - G.trail[i].t) / 1.2; cx.strokeStyle = `rgba(67,228,255,${0.7 * k})`; cx.lineWidth = 2 + 6 * k; cx.beginPath(); cx.moveTo(a.x, a.y); cx.lineTo(b.x, b.y); cx.stroke(); }
      cx.restore();
    }
    ringAt(p, r, st === 'reveal' ? COL.gold : COL.eye, st === 'reveal' ? 5 + Math.sin(t * 6) * 2 : 4);
    if (S.xray && G.xr && st === 'shuffle') {
      const ds = lenScr(G.dieSize), q = { x: p.x + G.xr.off[0] * ds, y: p.y + G.xr.off[1] * ds };
      cx.save(); cx.globalAlpha = 0.85; cx.fillStyle = 'rgba(255,196,58,.25)'; cx.strokeStyle = COL.gold; cx.lineWidth = 2;
      cx.beginPath(); cx.roundRect ? cx.roundRect(q.x - ds / 2, q.y - ds / 2, ds, ds, ds * 0.18) : cx.rect(q.x - ds / 2, q.y - ds / 2, ds, ds); cx.fill(); cx.stroke(); cx.restore();
      label(`${G.xr.top} · ${Math.round(G.xr.p * 100)}%`, p.x, p.y - r - 18, COL.gold, 18);
    }
  }
  if (st === 'reveal' && G.liftSeen) { const d = G.liftSeen.d, p = toScr(d.cx, d.cy); ringAt(p, lenScr(Math.max(d.bw, d.bh)) * 0.85 + 6, COL.gold, 3); label(String(G.liftSeen.n), p.x, p.y - lenScr(G.dieSize) - 18, COL.gold, 26); }
  if (G.confetti.length) {
    const dt = 1 / 60;
    for (const c of G.confetti) { c.vy += 900 * dt; c.x += c.vx * dt; c.y += c.vy * dt; c.r += c.vr * dt; cx.save(); cx.translate(c.x, c.y); cx.rotate(c.r); cx.fillStyle = c.c; cx.fillRect(-c.s, -c.s * 0.4, c.s * 2, c.s * 0.8); cx.restore(); }
    G.confetti = G.confetti.filter(c => c.y < V.H + 40);
  }
}
// ?debug: tint what the camera counts as "not table"
let maskCv = null;
function drawMask(f) {
  if (!maskCv) maskCv = document.createElement('canvas');
  if (maskCv.width !== f.w || maskCv.height !== f.h) { maskCv.width = f.w; maskCv.height = f.h; }
  const mx = maskCv.getContext('2d'), im = mx.createImageData(f.w, f.h);
  for (let i = 0; i < f.mask.length; i++) if (f.mask[i]) { const k = i * 4; im.data[k] = 67; im.data[k + 1] = 228; im.data[k + 2] = 255; im.data[k + 3] = 90; }
  mx.putImageData(im, 0, 0);
  cx.save(); cx.imageSmoothingEnabled = false; cx.drawImage(maskCv, V.ox, V.oy, V.dw, V.dh); cx.restore();
}
function burst() {
  const cols = [COL.gold, COL.cream, COL.eye, COL.cup];
  for (let i = 0; i < 140; i++) G.confetti.push({ x: V.W / 2 + (Math.random() - 0.5) * V.W * 0.3, y: V.H * 0.4, vx: (Math.random() - 0.5) * 900, vy: -300 - Math.random() * 700, r: Math.random() * 6, vr: (Math.random() - 0.5) * 14, s: 4 + Math.random() * 6, c: cols[i % 4] });
}

// ---------- debug ----------
let dbgT = 0, fpsN = 0, fpsT = 0, fps = 0;
function debug(t) {
  if (!DEBUG || t - dbgT < 0.2) return; dbgT = t;
  const sm = summary(W8, CFG.dieMM);
  $('debugBox').textContent = `${see.vw}x${see.vh} ${see.mirror ? 'mirrored ' : ''}· ${fps.toFixed(0)} fps · state ${G.state} · motion ${(G.mv || 0).toFixed(2)} · noise ${bg.ready ? bg.noise.toFixed(1) : '–'}${G.fg ? ` · shift ${G.fg.shift.dx},${G.fg.shift.dy}` : ''}\n` +
    `die ${G.dieSize.toFixed(1)}px · cup R ${G.R.toFixed(2)} dies · speed ${G.speed.toFixed(1)} peak ${G.peak.toFixed(1)} die/s\n` +
    `read ${G.read ? G.read.n : '–'} lift ${G.liftSeen ? G.liftSeen.n : '–'} · clacks ${clacks?.on ? clacks.count + ' lvl ' + (clacks.level || 0).toFixed(3) : 'off'}\n` +
    `brain: tips ~${sm.tipCm.toFixed(0)} cm/s · toward ${(sm.dir.toward * 100) | 0}% away ${(sm.dir.away * 100) | 0}% any ${(sm.dir.any * 100) | 0}% · rounds ${CFG.rounds}` +
    (G.pred ? `\nodds ${G.pred.probs.map((p, i) => `${i + 1}:${Math.round(p * 100)}`).join(' ')}` : '');
}

// ---------- loop ----------
let last = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const t = now / 1000, dt = Math.min(0.1, Math.max(0, t - last)); last = t; G.t = t;
  if (G.state !== 'intro' && see.ready) {
    if (see.newFrame()) { fpsN++; if (t - fpsT > 1) { fps = fpsN / (t - fpsT); fpsN = 0; fpsT = t; } G._fdt = t - (G._ft || t); G._ft = t; onFrame(Math.min(0.2, G._fdt || 0.033)); }
    // a die can only clack while the cup moves (or just after): ignore other noises
    if (G.state === 'shuffle' && clacks?.on) {
      if (G.speed > 2.5) G.movedAt = t;
      if (clacks.poll(t) && t - (G.movedAt || -9) < 0.4) { G.clackCount = (G.clackCount || 0) + 1; if (G.t - G.lastToast > 2.5 && G.speed > 8) toast(pick(LINES.bump)); }
    }
    logic(dt);
  }
  draw(t); debug(t);
}
requestAnimationFrame(frame);

// ---------- controls ----------
cv.addEventListener('pointerdown', e => {
  sfx.start();
  if (G.state === 'place' || G.state === 'reveal') pickDie(e.clientX, e.clientY);
});
$('bX').onclick = () => { S.xray = !S.xray; $('bX').setAttribute('aria-pressed', S.xray); };
$('bSnd').onclick = () => { sfx.start(); sfx.setOn(!sfx.on); $('bSnd').setAttribute('aria-pressed', sfx.on); };
function syncSheet() {
  document.querySelectorAll('#sheet .seg[data-k]').forEach(seg => seg.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(String(CFG[seg.dataset.k]) === b.dataset.v))));
  const sm = summary(W8, CFG.dieMM), dirs = [['rolls toward the wall it hits', sm.dir.toward], ['rolls away from the wall it hits', sm.dir.away], ['rolls any direction', sm.dir.any]].sort((a, b) => b[1] - a[1]);
  $('dieInfo').textContent = CFG.dieColor ? 'I know your die’s colour and find it by that.' : 'Not yet. Tap your die on the screen during a round.';
  $('brain').textContent = CFG.rounds ? `${CFG.rounds} round${CFG.rounds > 1 ? 's' : ''}, called ${CFG.called}. Best guess so far: your die tips over at about ${sm.tipCm.toFixed(0)} cm/s and ${dirs[0][0]} (${Math.round(dirs[0][1] * 100)}% sure).` : 'Nothing yet. Play a few rounds.';
}
document.querySelectorAll('#sheet .seg[data-k]').forEach(seg => seg.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return; const k = seg.dataset.k, v = +b.dataset.v; CFG[k] = v; save();
  if (k === 'chir') S24 = makeStates(v);
  if (k === 'mic') startCam(see.facing).catch(showErr);
  syncSheet();
}));
$('bSet').onclick = () => { syncSheet(); $('sheet').classList.remove('hide'); };
$('bClose').onclick = () => $('sheet').classList.add('hide');
$('bRescan').onclick = () => { $('sheet').classList.add('hide'); rescan(); };
$('bForgetDie').onclick = () => { CFG.dieColor = null; save(); syncSheet(); toast('Forgot your die. Tap it next time.', '', true); };
$('bForget').onclick = () => { W8 = prior(); Object.assign(CFG, { rounds: 0, called: 0, ai: 0, you: 0 }); save(); scoreUI(); syncSheet(); };
$('bFlip').onclick = () => { $('sheet').classList.add('hide'); startCam(see.facing === 'user' ? 'environment' : 'user').then(rescan).catch(showErr); };
async function startCam(facing) {
  await see.start(facing, !!CFG.mic);
  clacks = see.audio ? new Clacks(sfx, see.audio) : null;
}
function showErr(e) {
  const n = e?.name || '';
  const [t, p] = n === 'NotAllowedError' ? ['Camera blocked', 'Allow camera access for this site in your browser settings, then tap Try again. If you opened this inside another app, open it in Safari or Chrome.']
    : n === 'NotFoundError' || n === 'OverconstrainedError' ? ['No camera found', 'This device has no camera the page can use.']
    : n === 'NotReadableError' ? ['Camera busy', 'Another app is using the camera. Close it, then tap Try again.']
    : n === 'Insecure' ? ['Open the https link', 'Browsers only allow the camera on secure (https) pages.']
    : ['Something went wrong', String(e?.message || e)];
  $('errT').textContent = t; $('errP').textContent = p; $('err').classList.remove('hide'); console.error('CUPPED error', e);
}
$('errB').onclick = () => location.reload();
$('go').onclick = async () => {
  sfx.start(); $('go').disabled = true; $('status').textContent = 'Starting the camera…';
  try {
    await startCam('environment');
    $('intro').classList.add('hide'); $('hud').classList.remove('hide'); $('panel').classList.remove('hide');
    scoreUI(); keepAwake();
    if (!CFG.chir) setState('handed'); else rescan();
  } catch (e) { $('go').disabled = false; $('status').textContent = ''; showErr(e); }
};
let wake = null;
async function keepAwake() { try { wake = await navigator.wakeLock?.request('screen'); } catch (e) { wake = null; } }
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible' || G.state === 'intro') return;
  keepAwake(); if (video.paused && video.srcObject) video.play().catch(() => {});
});
if (DEBUG) $('debugBox').classList.remove('hide');
window.__cupped = { G, CFG, S, see, bg, toScr, get W8() { return W8; }, setState, newRound, rescan, finish, think, summary: () => summary(W8, CFG.dieMM) };
