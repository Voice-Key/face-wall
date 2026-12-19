// PALMED: hide an item in one hand, shuffle, and the camera guesses which hand.
import { HandTracker, ItemBelief, makeDet, palmItemScore, whichPalm, swapChance, curlClue, TUNE } from './brain.js?v=1';
import { Vision } from './vision.js?v=1';
import { Sfx } from './audio.js?v=1';

const Q = new URLSearchParams(location.search), DEBUG = Q.has('debug');
const $ = id => document.getElementById(id);
const cv = $('cv'), cx = cv.getContext('2d');
const video = $('vid');
const vision = new Vision(video), sfx = new Sfx(), tracker = new HandTracker(), belief = new ItemBelief();
const CONN = [[0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11], [11, 12], [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [17, 18], [18, 19], [19, 20], [0, 17]];
const COL = { cream: '#f8eddb', eye: '#43e4ff', gold: '#ffc43a', ink: '#140308' };

// The camera's voice: a little smug.
const LINES = {
  go: ['Go. Try to fool me.', 'Shuffle away.', 'I’m watching.'],
  touch: ['Hands touched. I saw that.', 'A little handoff? Maybe.', 'Sneaky…', 'Touching hands is suspicious.', 'Mm-hm. Noted.'],
  crossed: ['Crossing over. Cute.', 'Switching sides won’t work.', 'Still watching.', 'I can see both, you know.'],
  lostOne: ['Where’d that hand go?', 'Bring it back.', 'Hiding one? Okay.'],
  bothGone: ['Both hands gone. Bold.', 'Behind the back? Rude.', 'That’s cheating-adjacent.'],
  back: ['There you are.', 'Welcome back.', 'Hmm. Interesting.'],
  sawIt: ['Saw it. Thanks for that.', 'Nice try. I saw it.'],
  empty: ['That one’s empty.', 'Empty palm. Noted.'],
  aiWin: ['Too easy.', 'My eye never left it.', 'Run it back?', 'You’ll have to be faster.'],
  youWin: ['Okay, that was clean.', 'How did you do that?', 'Fine. One more.', 'I demand a rematch.'],
};
const pick = a => a[Math.floor(Math.random() * a.length)];
const mean = a => a.reduce((s, x) => s + x, 0) / a.length;

const S = {
  state: 'intro', round: 1, ai: 0, you: 0, xray: false, t: 0, stateT0: 0,
  lockId: null, lockCand: null, lockHold: 0, openBoth: 0, lockFlash: -9,
  closeHold: 0, cSamp: [], c0: null,
  stillT: 0, c1Samp: [], hid: false,
  thinkUntil: 0, roulette: [], guess: null, conf: 0, revealAt: 0,
  verCand: null, verHold: 0, result: null, actual: null,
  lastToast: -9, confetti: [], events: [],
};

// ---------- UI helpers ----------
function say(main, sub = '', meter = null) {
  if ($('say').textContent !== main) $('say').textContent = main;
  if ($('sub').textContent !== sub) $('sub').textContent = sub;
  const m = $('meter');
  if (meter == null) m.style.visibility = 'hidden';
  else { m.style.visibility = 'visible'; m.firstElementChild.style.width = (Math.min(1, Math.max(0, meter)) * 100).toFixed(1) + '%'; }
}
function buttons(list) {
  const el = $('btns'), key = list.map(b => b.label).join('|');
  if (el.dataset.k === key) return;
  el.dataset.k = key; el.innerHTML = '';
  for (const b of list) { const x = document.createElement('button'); x.textContent = b.label; if (b.alt) x.className = 'alt'; x.id = b.id || ''; x.onclick = () => { sfx.start(); b.fn(); }; el.appendChild(x); }
}
let toastTimer;
function toast(text, kind = '', force = false) {
  if (!force && S.t - S.lastToast < 1.6) return;
  S.lastToast = S.t;
  const el = $('toast'); el.textContent = text; el.className = 'on ' + kind;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { el.className = kind; }, 1900);
  sfx.blip();
}
let bannerTimer;
function banner(big, small, kind) {
  $('bigT').textContent = big; $('bigT').className = kind; $('bigS').textContent = small;
  const b = $('banner'); b.classList.remove('on'); void b.offsetWidth; b.classList.add('on');
  // restart the pop animation
  $('bigT').style.animation = 'none'; void $('bigT').offsetWidth; $('bigT').style.animation = '';
  clearTimeout(bannerTimer); bannerTimer = setTimeout(() => b.classList.remove('on'), 2600);
}
function setState(s) { S.state = s; S.stateT0 = S.t; S.events.push({ t: +S.t.toFixed(2), state: s }); }
function scoreUI() { $('sAi').textContent = S.ai; $('sYou').textContent = S.you; $('round').textContent = 'ROUND ' + S.round; }

// ---------- view transform (camera frame -> screen, "cover" fit, mirrored for selfie cam) ----------
const V = { W: 1, H: 1, dpr: 1, ox: 0, oy: 0, dw: 1, dh: 1 };
let vignette = null;
function layout() {
  V.dpr = Math.min(2, window.devicePixelRatio || 1); V.W = innerWidth; V.H = innerHeight;
  cv.width = Math.round(V.W * V.dpr); cv.height = Math.round(V.H * V.dpr);
  vignette = cx.createRadialGradient(V.W / 2, V.H / 2, Math.min(V.W, V.H) * 0.35, V.W / 2, V.H / 2, Math.hypot(V.W, V.H) * 0.62);
  vignette.addColorStop(0, 'rgba(20,3,8,0)'); vignette.addColorStop(1, 'rgba(20,3,8,.7)');
}
function fit() {
  // fill the screen, but never crop away so much that hands at the edges go off screen
  const vw = video.videoWidth || 1280, vh = video.videoHeight || 720;
  const s = Math.min(Math.max(V.W / vw, V.H / vh), Math.min(V.W / vw, V.H / vh) * 1.3);
  V.dw = vw * s; V.dh = vh * s; V.ox = (V.W - V.dw) / 2; V.oy = (V.H - V.dh) / 2;
}
const toScr = (x, y) => ({ x: V.ox + (vision.mirror ? 1 - x : x) * V.dw, y: V.oy + y * V.dh });
const posScr = p => toScr(p.x / vision.aspect, p.y);
const sizeScr = s => s * V.dh;
function fromScr(X, Y) { let x = (X - V.ox) / V.dw; if (vision.mirror) x = 1 - x; return { x: x * vision.aspect, y: (Y - V.oy) / V.dh }; }
addEventListener('resize', layout); layout();

// ---------- per camera frame ----------
function onFrame(res, t) {
  const asp = vision.aspect;
  const dets = (res.landmarks || []).map((lm, i) => makeDet(lm, res.worldLandmarks?.[i], res.handedness?.[i]?.[0], asp));
  const ev = tracker.update(dets, t);
  const A = tracker.A, B = tracker.B;
  // colour check on open palms
  const want = ['show', 'verify', 'shuffle', 'close', 'result'].includes(S.state) && [A, B].some(h => h.visible && h.det && h.open > TUNE.OPEN * 0.95);
  const sample = want ? vision.sampler() : null;
  for (const h of [A, B]) {
    h.palmNow = null;
    if (sample && h.visible && h.det && h.open > TUNE.OPEN * 0.95) {
      const r = palmItemScore(h.det.lm, sample); h.palmNow = r ? r.score : null;
      if (h.palmNow != null) h.palm = h.palm == null ? h.palmNow : h.palm * 0.5 + h.palmNow * 0.5;
    } else if (h.open < TUNE.OPEN * 0.9) h.palm = null;
  }
  onEvents(ev);
}

function onEvents(ev) {
  const live = S.state === 'close' || S.state === 'shuffle';
  for (const e of ev) {
    S.events.push({ t: +S.t.toFixed(2), ...e });
    if (!live) continue;
    if (e.type === 'touchStart') sfx.tick();
    if (e.type === 'touchEnd') {
      const s = swapChance(e); belief.mix(s, `touch ${e.dur.toFixed(2)}s`);
      if (e.dur > 0.2) { toast(pick(LINES.touch)); sfx.sus(); }
    }
    if (e.type === 'crossed' && S.state === 'shuffle') toast(pick(LINES.crossed));
    if (e.type === 'lost' && !e.near && S.state === 'shuffle') toast(pick(LINES.lostOne));
    if (e.type === 'bothGone') toast(pick(LINES.bothGone), '', true);
    if (e.type === 'bothBack') {
      const s = Math.min(0.45, 0.28 + 0.1 * e.dur); belief.mix(s, `both hidden ${e.dur.toFixed(1)}s`); S.hid = true;
      toast(pick(LINES.back));
    }
  }
}

// An open palm during the shuffle is a free look: is the item on it or not?
function palmEvidence(t) {
  for (const h of tracker.tracks) {
    if (!h.visible || h.palmNow == null || h.open < TUNE.OPEN || tracker.contact) { h.pf = 0; h.pSum = 0; continue; }
    h.pf = (h.pf || 0) + 1; h.pSum = (h.pSum || 0) + h.palmNow;
    if (h.pf >= 6 && t > (h.evCool || 0)) {
      const avg = h.pSum / h.pf; h.pf = 0; h.pSum = 0; h.evCool = t + 1.2;
      if (avg > TUNE.ITEM_HI) { belief.evidence(h.id, 2.5, 'saw item'); toast(pick(LINES.sawIt), 'gold', true); }
      else if (avg < TUNE.ITEM_LO) { belief.evidence(h.id, -1.0, 'bare palm'); toast(pick(LINES.empty)); }
    }
  }
}

// ---------- round flow ----------
function lockOn(id, how) {
  S.lockId = id; belief.set(id === 'A'); sfx.lock(); S.lockFlash = S.t;
  toast(how === 'tap' ? 'Got it. That hand.' : 'Locked on.', 'gold', true);
  S.closeHold = 0; S.cSamp = []; S.c0 = null; S.hid = false;
  setState('close');
}
function startShuffle() { S.stillT = 0; S.c1Samp = []; setState('shuffle'); toast(pick(LINES.go), 'eye', true); }
function startReveal() {
  if (S.state !== 'shuffle') return;
  if (S.c0 != null && S.c1Samp.length >= 5) {
    const llr = curlClue(S.c0, S.lockId === 'A', mean(S.c1Samp));
    if (llr != null) belief.evidence('A', llr, 'fist shape');
  }
  S.guess = belief.guess; S.conf = belief.confidence;
  // roulette: the highlight flicks between hands, slowing down, and lands on the guess
  const times = []; let x = 0, k = 0; while (x < 1.55) { times.push(x); x += 0.07 + k * k * 0.0042; k++; }
  const first = (times.length % 2 === 1) === (S.guess === 'A') ? 'A' : 'B';
  S.roulette = times.map((tt, i) => ({ t: S.t + tt, id: i % 2 === 0 ? first : (first === 'A' ? 'B' : 'A') }));
  S.thinkUntil = S.t + 1.75; sfx.think(1.75); setState('reveal');
}
function finish(aiRight, how) {
  if (S.state !== 'verify') return;
  S.result = aiRight; S.actual = aiRight ? S.guess : (S.guess === 'A' ? 'B' : 'A');
  if (aiRight) S.ai++; else S.you++;
  scoreUI();
  const why = !aiRight && S.hid ? 'You hid both hands. I had to guess.' : pick(aiRight ? LINES.aiWin : LINES.youWin);
  banner(aiRight ? 'Called it.' : 'You got me!', why, aiRight ? 'eye' : 'gold');
  if (aiRight) sfx.aiWin(); else { sfx.youWin(); burst(); }
  S.events.push({ t: +S.t.toFixed(2), result: aiRight ? 'ai' : 'you', how, guess: S.guess, conf: +S.conf.toFixed(3) });
  setState('result');
}
function nextRound() {
  S.round++; scoreUI(); belief.lo = 0; belief.log = [];
  Object.assign(S, { lockId: null, lockCand: null, lockHold: 0, openBoth: 0, guess: null, result: null, actual: null, verCand: null, verHold: 0 });
  setState('show');
}

function logic(dt) {
  const A = tracker.A, B = tracker.B, both = A.visible && B.visible;
  switch (S.state) {
    case 'loading': break;
    case 'show': {
      const openBoth = both && A.open > TUNE.OPEN && B.open > TUNE.OPEN;
      const cand = openBoth ? whichPalm(A.palm, B.palm) : null;
      if (cand && cand === S.lockCand) S.lockHold += dt; else { S.lockCand = cand; S.lockHold = 0; }
      if (openBoth) S.openBoth += dt;
      if (!A.visible && !B.visible) say('Hold up both hands', 'Palms open, facing the camera.');
      else if (!both) say('I need to see both hands', 'Move back a little, or turn your phone sideways.');
      else if (!openBoth) say('Open both hands flat', 'Palms facing the camera.');
      else if (!cand) say('Put the item on ONE palm', S.openBoth > 6 ? 'Can’t spot it? Tap the hand that has it.' : 'Keep both hands open and still for a second.');
      else say('I see something…', 'Hold still.', S.lockHold / TUNE.LOCK_HOLD);
      buttons([]);
      if (S.lockHold >= TUNE.LOCK_HOLD) lockOn(cand, 'seen');
      break;
    }
    case 'close': {
      const fists = both && A.open < TUNE.FIST && B.open < TUNE.FIST;
      if (fists) { S.closeHold += dt; S.cSamp.push(A.open - B.open); }
      say('Got it. Now close both fists.', 'Wrong hand? Tap the one that has the item.', fists ? S.closeHold / 0.45 : null);
      buttons([]);
      if (S.closeHold >= 0.45 || S.t - S.stateT0 > 6) { if (S.cSamp.length >= 4) S.c0 = mean(S.cSamp.slice(-12)); startShuffle(); }
      break;
    }
    case 'shuffle': {
      palmEvidence(S.t);
      const el = S.t - S.stateT0;
      const still = el > 2.5 && both && !tracker.contact && A.still < TUNE.FREEZE_SPEED && B.still < TUNE.FREEZE_SPEED;
      if (still) { S.stillT += dt; S.c1Samp.push(A.open - B.open); }
      else { S.stillT = Math.max(0, S.stillT - dt * 3); if (S.stillT === 0) S.c1Samp = []; }
      say(S.stillT > 0.25 ? 'Freeze…' : 'Shuffle! Cross, swap, hide…', 'When you’re done, freeze with both fists in view.', S.stillT > 0.25 ? S.stillT / TUNE.FREEZE_HOLD : null);
      buttons([{ label: 'Guess now', alt: true, id: 'bGuess', fn: startReveal }]);
      if (S.stillT >= TUNE.FREEZE_HOLD) startReveal();
      break;
    }
    case 'reveal': {
      if (S.t < S.thinkUntil) { say('Hmm…', 'Reading your hands.'); buttons([]); }
      else { S.revealAt = S.t; sfx.reveal(); setState('verify'); }
      break;
    }
    case 'verify': {
      const oA = A.visible && A.open > TUNE.OPEN, oB = B.visible && B.open > TUNE.OPEN;
      let cand = null;
      if (oA && oB) cand = whichPalm(A.palm, B.palm);
      else if (oA && A.palm > TUNE.ITEM_HI) cand = 'A';
      else if (oB && B.palm > TUNE.ITEM_HI) cand = 'B';
      if (cand && cand === S.verCand) S.verHold += dt; else { S.verCand = cand; S.verHold = 0; }
      say('It’s in this one.', `I’m ${Math.round(S.conf * 100)}% sure. Open your hands and show me.`, S.verHold > 0 ? S.verHold / 0.5 : null);
      buttons([{ label: 'You got it', id: 'bRight', fn: () => finish(true, 'told') }, { label: 'Wrong!', alt: true, id: 'bWrong', fn: () => finish(false, 'told') }]);
      if (S.verHold >= 0.5) finish(cand === S.guess, 'seen');
      break;
    }
    case 'result': {
      say(S.result ? 'The Eye takes this round.' : 'You take this round.', `Eye ${S.ai}  ·  You ${S.you}`);
      buttons([{ label: 'Next round', id: 'bNext', fn: nextRound }]);
      break;
    }
  }
}

// ---------- drawing ----------
function handPath(lm) {
  const P = lm.map(p => toScr(p.x, p.y));
  cx.beginPath(); for (const [a, b] of CONN) { cx.moveTo(P[a].x, P[a].y); cx.lineTo(P[b].x, P[b].y); }
  return P;
}
function drawHand(h, color, alpha, glow) {
  const lm = h.det.lm, w = Math.max(2, sizeScr(h.size) * 0.05);
  cx.save(); cx.globalAlpha = alpha; cx.lineCap = 'round'; cx.lineJoin = 'round';
  if (glow) { cx.shadowColor = color; cx.shadowBlur = 18; }
  cx.strokeStyle = 'rgba(20,3,8,.55)'; cx.lineWidth = w + 4; handPath(lm); cx.stroke();
  cx.strokeStyle = color; cx.lineWidth = w; const P = handPath(lm); cx.stroke();
  cx.shadowBlur = 0; cx.fillStyle = color;
  for (const i of [4, 8, 12, 16, 20]) { cx.beginPath(); cx.arc(P[i].x, P[i].y, w * 0.9, 0, 7); cx.fill(); }
  cx.restore();
}
function ring(p, r, color, width, a0 = 0, frac = 1, dash = null) {
  cx.save(); cx.strokeStyle = color; cx.lineWidth = width; cx.lineCap = 'round'; if (dash) cx.setLineDash(dash);
  cx.beginPath(); cx.arc(p.x, p.y, r, a0 - Math.PI / 2, a0 - Math.PI / 2 + frac * Math.PI * 2); cx.stroke(); cx.restore();
}
function label(text, x, y, color, size = 18) {
  cx.save(); cx.font = `400 ${size}px Ultra, serif`; cx.textAlign = 'center'; cx.textBaseline = 'middle';
  cx.lineWidth = 6; cx.strokeStyle = COL.ink; cx.strokeText(text, x, y); cx.fillStyle = color; cx.fillText(text, x, y); cx.restore();
}
const palmScr = h => { const lm = h.det.lm, c = [0, 5, 9, 13, 17].reduce((s, i) => ({ x: s.x + lm[i].x / 5, y: s.y + lm[i].y / 5 }), { x: 0, y: 0 }); return toScr(c.x, c.y); };
const handScr = h => h.det ? palmScr(h) : (h.pos ? posScr(h.pos) : null);

function draw(t) {
  fit();
  cx.setTransform(V.dpr, 0, 0, V.dpr, 0, 0);
  cx.fillStyle = COL.ink; cx.fillRect(0, 0, V.W, V.H);
  if (vision.ready) {
    cx.save();
    if (vision.mirror) { cx.translate(V.W, 0); cx.scale(-1, 1); cx.drawImage(video, V.W - V.ox - V.dw, V.oy, V.dw, V.dh); }
    else cx.drawImage(video, V.ox, V.oy, V.dw, V.dh);
    cx.restore();
    cx.fillStyle = 'rgba(60,6,20,.18)'; cx.fillRect(0, 0, V.W, V.H);
    cx.fillStyle = vignette; cx.fillRect(0, 0, V.W, V.H);
  }
  const st = S.state, A = tracker.A, B = tracker.B;
  const spot = (st === 'verify' || st === 'result') && S.guess;
  for (const h of [A, B]) {
    if (!h.visible || !h.det) continue;
    let color = COL.cream, alpha = 0.75, glow = false;
    if (S.xray && S.lockId && st !== 'show') {
      const p = h.id === 'A' ? belief.pA : 1 - belief.pA; color = p > 0.5 ? COL.gold : COL.eye; glow = p > 0.5; alpha = 0.85;
      const c = palmScr(h); label(`${Math.round(p * 100)}%`, c.x, Math.max(84, c.y - sizeScr(h.size) * 1.2), color, 22);
    }
    if (st === 'close' && h.id === S.lockId && t - S.lockFlash < 1.6) { color = COL.gold; glow = true; }
    drawHand(h, color, spot ? 0.45 : alpha, glow);
    const c = palmScr(h), r = sizeScr(h.size) * 0.55;
    if (st === 'show' && h.open > TUNE.OPEN) {
      ring(c, r, 'rgba(67,228,255,.8)', 3, t * 2.4, 1, [6, 9]);
      if (S.lockCand === h.id) ring(c, r + 8, COL.gold, 6, 0, S.lockHold / TUNE.LOCK_HOLD);
    }
    if (st === 'close' && h.id === S.lockId) {
      const k = Math.min(1, (t - S.lockFlash) / 0.6);
      if (k < 1) ring(c, r * (1 + k * 1.6), `rgba(255,196,58,${1 - k})`, 6);
      if (t - S.lockFlash < 1.6) label('LOCKED', c.x, c.y - sizeScr(h.size) * 1.45, COL.gold, 20);
    }
    if (st === 'shuffle' && S.stillT > 0.25) ring(c, r + 6, COL.eye, 5, 0, S.stillT / TUNE.FREEZE_HOLD);
  }
  // thinking: highlight flicks between hands and lands on the guess
  if (st === 'reveal') {
    let cur = null; for (const r of S.roulette) if (t >= r.t) cur = r;
    if (cur && cur !== S._lastR) { S._lastR = cur; sfx.tick(); }
    const h = cur && (cur.id === 'A' ? A : B), p = h && handScr(h);
    if (p) { const r = sizeScr(h.size) * 1.05; ring(p, r, COL.eye, 7); ring(p, r + 12, 'rgba(67,228,255,.35)', 4); }
    const sx = V.W * (0.5 + 0.48 * Math.sin(t * 5)); cx.fillStyle = 'rgba(67,228,255,.12)'; cx.fillRect(sx - 3, 0, 6, V.H);
  }
  // reveal: spotlight + arrow on the guessed hand (or on where it really was)
  if (spot) {
    const wrong = st === 'result' && !S.result, id = wrong ? S.actual : S.guess, h = id === 'A' ? A : B, p = handScr(h);
    if (p) {
      const r = Math.min(V.H * 0.3, Math.max(48, sizeScr(h.size) * 1.1)), k = Math.min(1, (t - S.revealAt) / 0.35);
      cx.save(); cx.fillStyle = `rgba(16,2,6,${0.62 * k})`; cx.beginPath(); cx.rect(0, 0, V.W, V.H);
      const hole = r * (2.4 - 1.4 * k); cx.moveTo(p.x + hole, p.y); cx.arc(p.x, p.y, hole, 0, Math.PI * 2, true); cx.fill(); cx.restore();
      const col = wrong ? COL.gold : COL.eye;
      ring(p, r, col, 6); ring(p, r + 10 + 4 * Math.sin(t * 6), col + '66', 4);
      const txt = st === 'result' ? (wrong ? 'IT WAS HERE' : '') : 'THIS ONE';
      arrowTo(p, r, col, txt, t);
    }
  }
  // confetti
  if (S.confetti.length) {
    const dt = 1 / 60;
    for (const c of S.confetti) { c.vy += 900 * dt; c.x += c.vx * dt; c.y += c.vy * dt; c.r += c.vr * dt; cx.save(); cx.translate(c.x, c.y); cx.rotate(c.r); cx.fillStyle = c.c; cx.fillRect(-c.s, -c.s * 0.4, c.s * 2, c.s * 0.8); cx.restore(); }
    S.confetti = S.confetti.filter(c => c.y < V.H + 40);
  }
}
// Arrow pointing at a ring of radius r around p: from above if there's room, else from the side.
function arrowTo(p, r, col, txt, t) {
  const bob = Math.sin(t * 7) * 7, fs = Math.max(22, Math.min(38, V.W * 0.045));
  const top = 70 + fs + 46; // keep clear of the top bar
  // the arrow is drawn pointing down (+y) with its tip at 0,0, then rotated into place
  let mode, rot, tip;
  if (p.y - r - 14 > top) { mode = 'above'; rot = 0; tip = { x: p.x, y: p.y - r - 14 + bob }; }
  else if (p.x > V.W / 2) { mode = 'left'; rot = -Math.PI / 2; tip = { x: p.x - r - 14 + bob, y: p.y }; }
  else { mode = 'right'; rot = Math.PI / 2; tip = { x: p.x + r + 14 - bob, y: p.y }; }
  cx.save(); cx.translate(tip.x, tip.y); cx.rotate(rot);
  cx.fillStyle = col; cx.strokeStyle = COL.ink; cx.lineWidth = 5; cx.lineJoin = 'round';
  cx.beginPath(); cx.moveTo(0, 0); cx.lineTo(-24, -26); cx.lineTo(-10, -26); cx.lineTo(-10, -54); cx.lineTo(10, -54); cx.lineTo(10, -26); cx.lineTo(24, -26); cx.closePath();
  cx.stroke(); cx.fill(); cx.restore();
  if (!txt) return;
  cx.save(); cx.font = `400 ${fs}px Ultra, serif`; const tw = cx.measureText(txt).width; cx.restore();
  let lx = tip.x, ly = tip.y;
  if (mode === 'above') ly = tip.y - 54 - fs * 0.75;
  else lx = tip.x + (mode === 'left' ? -1 : 1) * (54 + 12 + tw / 2);
  // if a side label would run off screen, put it above the arrow instead
  if (mode !== 'above' && (lx - tw / 2 < 8 || lx + tw / 2 > V.W - 8)) { lx = tip.x + (mode === 'left' ? -27 : 27); ly = tip.y - 40 - fs * 0.7; }
  lx = Math.max(tw / 2 + 12, Math.min(V.W - tw / 2 - 12, lx));
  label(txt, lx, ly, col, fs);
}
function burst() {
  const cols = [COL.gold, COL.cream, COL.eye, '#ff5a6e'];
  for (let i = 0; i < 140; i++) S.confetti.push({ x: V.W / 2 + (Math.random() - 0.5) * V.W * 0.3, y: V.H * 0.45, vx: (Math.random() - 0.5) * 900, vy: -300 - Math.random() * 700, r: Math.random() * 6, vr: (Math.random() - 0.5) * 14, s: 4 + Math.random() * 6, c: cols[i % 4] });
}

// ---------- debug ----------
let dbgT = 0;
function debug(t) {
  if (!DEBUG || t - dbgT < 0.2) return; dbgT = t;
  const A = tracker.A, B = tracker.B, f = x => x == null ? '–' : x.toFixed(2);
  const hl = h => `${h.id} ${h.visible ? 'seen' : 'gone'} open ${f(h.open)} palm ${f(h.palm)} still ${f(h.still)} pL ${f(tracker.pLeft(h))}`;
  $('debugBox').textContent = `${vision.delegate} ${vision.fps.toFixed(0)} fps · ${vision.ms.toFixed(0)} ms · ${video.videoWidth}x${video.videoHeight}${vision.mirror ? ' mirrored' : ''}\n` +
    `state ${S.state} · item on A ${(belief.pA * 100).toFixed(0)}%${tracker.contact ? ' · TOUCHING' : ''}\n${hl(A)}\n${hl(B)}\n` + belief.log.slice(-6).join('\n');
}

// ---------- loop ----------
let lastNow = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const t = now / 1000, dt = Math.min(0.1, Math.max(0, t - lastNow / 1000)); lastNow = now; S.t = t;
  if (vision.hl && S.state !== 'intro') {
    const res = vision.detect(now);
    if (res) onFrame(res, t);
    logic(dt);
  }
  draw(t); debug(t);
}
requestAnimationFrame(frame);

// ---------- input ----------
cv.addEventListener('pointerdown', e => {
  sfx.start();
  if (S.state !== 'show' && S.state !== 'close') return;
  const h = tracker.nearest(fromScr(e.clientX, e.clientY));
  if (!h) return;
  if (S.state === 'show' && tracker.A.visible && tracker.B.visible) lockOn(h.id, 'tap');
  else if (S.state === 'close' && h.id !== S.lockId) lockOn(h.id, 'tap');
});
$('bX').onclick = () => { S.xray = !S.xray; $('bX').setAttribute('aria-pressed', S.xray); };
$('bSnd').onclick = () => { sfx.start(); sfx.setOn(!sfx.on); $('bSnd').setAttribute('aria-pressed', sfx.on); };
$('bFlip').onclick = async () => {
  try {
    await vision.startCamera(vision.facing === 'user' ? 'environment' : 'user');
    tracker.reset(); if (S.state !== 'show' && S.state !== 'loading') { S.round--; nextRound(); }
  } catch (e) { showErr(e); }
};
function showErr(e) {
  const n = e?.name || '';
  const [t, p] = n === 'NotAllowedError' ? ['Camera blocked', 'Allow camera access for this site in your browser settings, then tap Try again. If you opened this inside another app (Snapchat, Instagram, Discord), open it in Safari or Chrome instead.']
    : n === 'NotFoundError' || n === 'OverconstrainedError' ? ['No camera found', 'This device has no camera the page can use.']
    : n === 'NotReadableError' ? ['Camera busy', 'Another app is using the camera. Close it, then tap Try again.']
    : n === 'Insecure' ? ['Open the https link', 'Browsers only allow the camera on secure (https) pages.']
    : ['Couldn’t load the hand tracker', 'Check your internet connection and tap Try again.'];
  $('errT').textContent = t; $('errP').textContent = p; $('err').classList.remove('hide');
  console.error('PALMED error', e);
}
$('errB').onclick = () => location.reload();
const status = m => { $('status').textContent = m; if (S.state === 'loading') say(m, 'Hang on…'); };
$('go').onclick = async () => {
  sfx.start(); $('go').disabled = true;
  try {
    status('Starting the camera…');
    await vision.startCamera('user');
    $('intro').classList.add('hide'); $('hud').classList.remove('hide'); $('panel').classList.remove('hide');
    setState('loading'); scoreUI();
    keepAwake();
    if (!vision.hl) await vision.init(status);
    setState('show');
  } catch (e) { $('go').disabled = false; status(''); showErr(e); }
};
// keep the screen on while playing, and wake the camera up after switching apps
let wake = null;
async function keepAwake() { try { wake = await navigator.wakeLock?.request('screen'); } catch (e) { wake = null; } }
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible' || S.state === 'intro') return;
  keepAwake();
  if (video.paused && video.srcObject) video.play().catch(() => {});
  if (!vision.stream || vision.stream.getVideoTracks().every(t => t.readyState === 'ended')) vision.startCamera().catch(showErr);
});
if (DEBUG) $('debugBox').classList.remove('hide');
window.__palmed = { S, tracker, belief, vision, TUNE, setState, lockOn, startReveal, nextRound };
