import * as THREE from 'three';
import { Tracker, Players } from './tracking.js?v=1';
import { Stage, Avatar, Wall, SUITS } from './stage.js?v=1';
import { skeleton, pickPose, difficulty, fit, PASS, PERFECT, POSES, mirror, traceBody } from './poses.js?v=1';
import { Audio } from './audio.js?v=1';

const $ = id => document.getElementById(id);
const QS = new URLSearchParams(location.search), SIM = QS.has('sim'), LOWFX = QS.has('lowfx');
const MOBILE = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Mac/.test(navigator.platform));
const MODEL = QS.get('model') || 'lite';
const H = 3.6, WALL_W = { solo: 6.4, duo: 8.8 }, LANES = { solo: [0], duo: [-2.2, 2.2] };
const LIVES = 3, JUDGE_FROM = -0.6, JUDGE_AT = 0.15, SPAWN_Z = -44;

const settings = { music: true, dev: false };
try { Object.assign(settings, JSON.parse(localStorage.getItem('wallrush.settings') || '{}')); } catch (e) {}
const save = () => { try { localStorage.setItem('wallrush.settings', JSON.stringify(settings)); } catch (e) {} };

// ---------- renderer ----------
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(LOWFX ? 0.5 : MOBILE ? 1 : Math.min(devicePixelRatio || 1, 1.75));
renderer.shadowMap.enabled = !LOWFX; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.1;
$('stage').appendChild(renderer.domElement);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 200);
const stage = new Stage(scene, MOBILE || LOWFX);
const audio = new Audio(); audio.musicOn = settings.music;
const avatars = SUITS.map(c => new Avatar(scene, c));
avatars.forEach(a => { a.group.visible = false; a.onSplash = p => { stage.fx.splash(p); audio.splash(); }; });
const camGoal = { pos: new THREE.Vector3(0, 2.3, 7.4), look: new THREE.Vector3(0, 1.45, -4) };
function resize() {
  renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / innerHeight;
  camera.fov = camera.aspect < 1.3 ? 62 : 50; camera.updateProjectionMatrix();
}
addEventListener('resize', resize); resize();
camera.position.copy(camGoal.pos); camera.lookAt(camGoal.look);

// ---------- game state ----------
let mode = 'solo', state = 'menu', stateT = 0, holdT = 0, lostT = 0, lastCount = 0, pauseReason = '';
const players = new Players();
let G = null;             // current game
const now = () => performance.now() / 1000;
const lanes = () => LANES[mode];

function newGame() {
  G = {
    n: 0, wall: null, next: 0.6, old: [],
    p: lanes().map((x, i) => ({ i, x, score: 0, lives: LIVES, combo: 0, best: 0, perfects: 0, cleared: 0, out: false, maxFrac: 0, frac: 0 }))
  };
  audio.setTempo(0); renderHud();
}
function spawnWall() {
  const pose = pickPose(G.n), d = difficulty(G.n);
  G.wall = new Wall(scene, { W: WALL_W[mode], H, lanes: lanes().map(x => ({ x, joints: pose.joints })), margin: d.margin, colorIdx: G.n });
  G.wall.pose = pose; G.wall.speed = -SPAWN_Z / d.time; G.wall.judged = false;
  G.p.forEach(p => { p.maxFrac = 0; });
  drawPreview(pose.joints);
  $('wallName').textContent = `Wall ${G.n + 1} · ${pose.name}`;
  if (G.n === 0) flash('Match the hole in the wall!', '#fff', 2.2);
}

function judge() {
  const W = G.wall; W.judged = true; let anyPerfect = false, anyMiss = false;
  G.p.forEach((p, i) => {
    if (p.out) return;
    const f = p.maxFrac;
    if (f >= PASS) {
      p.combo++; p.cleared++; p.best = Math.max(p.best, p.combo);
      const mult = Math.min(3, 1 + Math.floor((p.combo - 1) / 3) * 0.5), perfect = f >= PERFECT;
      const pts = Math.round((perfect ? 300 : 150) * mult + G.n * 10);
      p.score += pts; if (perfect) { p.perfects++; anyPerfect = true; }
      label(i, perfect ? 'PERFECT!' : 'GOOD', `+${pts}${mult > 1 ? ` ×${mult}` : ''}`, perfect ? '#ffd23f' : '#7dff9a');
      if (perfect) stage.fx.confetti(p.x);
    } else {
      anyMiss = true; p.combo = 0; p.lives--;
      avatars[i].hitByWall();
      label(i, 'SPLASH!', `${Math.round(f * 100)}% fit`, '#5ad1ff');
      if (p.lives <= 0) { p.out = true; setTimeout(() => label(i, 'OUT', '', '#ff5a5a'), 1500); }
    }
  });
  if (anyMiss) { audio.thud(); audio.buzzer(); } else audio.whoosh();
  if (anyPerfect) { audio.perfect(); audio.cheer(1.3); stage.cheer = 1; } else if (!anyMiss) { audio.good(); audio.cheer(0.7); stage.cheer = 0.6; }
  G.n++; audio.setTempo(G.n); G.next = 1.1; renderHud();
  if (G.p.every(p => p.out)) setTimeout(gameOver, 1900);
}

function tickGame(dt) {
  const W = G.wall;
  if (!W) { G.next -= dt; if (G.next <= 0 && !G.p.every(p => p.out)) spawnWall(); }
  else {
    W.z += W.speed * dt; W.group.position.z = W.z;
    if (!W.judged) {
      const live = W.z > -24;
      G.p.forEach((p, i) => {
        const j = joints(i); if (!j || p.out) { avatars[i].mark(null); return; }
        const r = fit(j, W.holes[i], 0); p.frac = r.frac;
        if (W.z >= JUDGE_FROM) p.maxFrac = Math.max(p.maxFrac, r.frac);
        avatars[i].mark(live ? r.parts : null);
      });
      const left = -W.z / W.speed;
      if (left < 3 && Math.floor(left * 4) !== W.lastTick) { W.lastTick = Math.floor(left * 4); audio.rumble(0.05 + (1 - left / 3) * 0.3); }
      if (W.z >= JUDGE_AT) { judge(); G.old.push(W); G.wall = null; avatars.forEach(a => a.mark(null)); }
    }
  }
  for (let k = G.old.length - 1; k >= 0; k--) { // passed walls slide on a bit and sink into the pool
    const w = G.old[k]; w.z += w.speed * dt * 0.5; w.group.position.z = Math.min(w.z, 0.7); w.sink += dt;
    w.group.position.y = -w.sink * w.sink * 18; // drops through a slot in the stage right after it passes you
    if (w.group.position.y < -5) { w.dispose(); G.old.splice(k, 1); }
  }
}

function joints(i) { return SIM ? sim.j[i] : players.list[i].joints; }

// ---------- HUD ----------
function renderHud() {
  const cards = [$('p1'), $('p2')];
  cards.forEach((c, i) => {
    const p = G?.p[i]; c.classList.toggle('hide', !p);
    if (!p) return;
    c.querySelector('.sc').textContent = p.score.toLocaleString();
    c.querySelector('.lv').innerHTML = Array.from({ length: LIVES }, (_, k) => `<i class="${k < p.lives ? 'on' : ''}"></i>`).join('');
    c.querySelector('.cb').textContent = p.combo >= 2 ? `${p.combo} in a row` : '';
    c.classList.toggle('out', p.out);
  });
}
function label(i, big, small, color) {
  const el = $(i === 0 ? 'j1' : 'j2'); if (mode === 'solo') { el.style.left = '50%'; }
  el.innerHTML = `${big}<small>${small}</small>`; el.style.color = color;
  el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop');
}
function flash(text, color, secs = 1.4) {
  const el = $('flash'); el.textContent = text; el.style.color = color; el.classList.remove('hide');
  clearTimeout(flash.t); flash.t = setTimeout(() => el.classList.add('hide'), secs * 1000);
}
function drawPreview(j) {
  const c = $('match'), g = c.getContext('2d'), S = c.height / H * 0.92;
  g.clearRect(0, 0, c.width, c.height);
  g.fillStyle = g.strokeStyle = '#ffd23f';
  traceBody(g, j, 0.05, p => ({ x: c.width / 2 + p.x * S, y: c.height - 6 - p.y * S }), S);
}

// ---------- tracking ----------
const video = $('vid');
let tracker = null, lastVideoT = -1, trackFrames = 0, trackFps = 0, frames = 0, rfps = 0, fpsT = now();
const sim = { j: [null, null], up: false, present: true };
function setSimPose(i, s) { sim.j[i] = s && skeleton(s); }
function trackingTick(ms) {
  if (SIM) return;
  if (!tracker || video.readyState < 2 || video.currentTime === lastVideoT) return;
  lastVideoT = video.currentTime;
  let f; try { f = tracker.detect(video, ms); } catch (e) { console.warn(e); return; }
  players.update(f); trackFrames++;
  if (settings.dev) drawCam($('devcv'));
  if (!$('setup').classList.contains('hide')) drawCam($('prev'));
}
const BONES = [[11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24], [23, 25], [25, 27], [24, 26], [26, 28], [0, 11], [0, 12]];
function drawCam(cv) {
  const g = cv.getContext('2d'), W = cv.width, Hh = cv.height;
  g.save(); g.translate(W, 0); g.scale(-1, 1);
  if (video.videoWidth) g.drawImage(video, 0, 0, W, Hh); else { g.fillStyle = '#111'; g.fillRect(0, 0, W, Hh); }
  g.restore();
  if (mode === 'duo') { g.strokeStyle = 'rgba(255,255,255,.5)'; g.setLineDash([6, 6]); g.beginPath(); g.moveTo(W / 2, 0); g.lineTo(W / 2, Hh); g.stroke(); g.setLineDash([]); }
  players.active.forEach((p, i) => {
    const lm = p.raw; if (!lm) return;
    g.strokeStyle = i ? '#ff7a5c' : '#5aa8ff'; g.lineWidth = 3;
    for (const [a, b] of BONES) { if (lm[a].v < .3 || lm[b].v < .3) continue; g.beginPath(); g.moveTo(lm[a].nx * W, lm[a].y * Hh); g.lineTo(lm[b].nx * W, lm[b].y * Hh); g.stroke(); }
    g.fillStyle = p.framing.ok ? '#4dff8f' : '#ffd23f'; g.font = 'bold 14px Rubik';
    g.fillText(mode === 'duo' ? `P${i + 1}` : '', lm[0].nx * W - 8, lm[0].y * Hh - 14);
  });
}

// ---------- flow ----------
const ui = {
  setup(on) { $('setup').classList.toggle('hide', !on); },
  instr(big, small = '') { $('instr').textContent = big; $('sub').innerHTML = small; },
  bar(p) { $('sbar').firstElementChild.style.width = `${Math.max(0, Math.min(1, p)) * 100}%`; },
  prompt(big, small = '', p = null) {
    $('prompt').classList.toggle('hide', big == null); if (big == null) return;
    $('pBig').textContent = big; $('pSmall').textContent = small;
    $('pbar').classList.toggle('hide', p == null); if (p != null) $('pbar').firstElementChild.style.width = `${Math.max(0, Math.min(1, p)) * 100}%`;
  }
};
function setState(s, info) {
  state = s; stateT = now(); holdT = 0;
  ui.setup(['perm', 'loading', 'framing', 'calib'].includes(s)); ui.bar(0);
  if (!['ready', 'countdown', 'paused'].includes(s)) ui.prompt(null);
  $('menu').classList.toggle('hide', s !== 'menu'); $('over').classList.toggle('hide', s !== 'over');
  $('hud').classList.toggle('hide', !['ready', 'countdown', 'play', 'paused', 'over'].includes(s));
  document.body.classList.toggle('playing', s === 'play');
  if (s === 'paused') pauseReason = info;
  syncTools();
}
const who = i => mode === 'duo' ? `Player ${i + 1} (${i ? 'right' : 'left'}): ` : '';
function allPresent() { return SIM ? sim.present : players.active.every(p => p.present); }
function allFramed() { return SIM ? sim.present : players.active.every(p => p.framing.ok); }
function allHandsUp() { return SIM ? sim.up : players.active.every(p => p.handsUp()); }

function flow(dt) {
  const t = now(), act = players.active;
  switch (state) {
    case 'framing': {
      const bad = act.map((p, i) => [p, i]).filter(([p]) => !p.framing.ok);
      if (bad.length) { const [p, i] = bad[0]; ui.instr(who(i) + p.framing.msg, 'Phone in landscape about waist high, roughly 10 ft back. Head to feet must be in the picture.'); holdT = 0; }
      else { ui.instr(mode === 'duo' ? 'Both players in view — hold still' : 'Looking good — hold still', ''); holdT += dt; if (holdT > 1) setState('calib'); }
      ui.bar(holdT); break;
    }
    case 'calib': {
      if (!allFramed()) { setState('framing'); break; }
      ui.instr(mode === 'duo' ? 'Both stand tall, arms at your sides' : 'Stand tall, arms at your sides', 'This measures your height so your contestant matches you.');
      if (act.every(p => p.armsDown())) { holdT += dt; if (holdT > 1.4) { act.forEach(p => p.captureStand()); audio.beep(1000, 0.1); startReady(); } } else holdT = 0;
      ui.bar(holdT / 1.4); break;
    }
    case 'ready':
      if (allHandsUp()) holdT += dt; else holdT = 0;
      ui.prompt(mode === 'duo' ? 'Both raise your hands to start' : 'Raise both hands to start', holdT > 0 ? 'Hold…' : 'Twist into the shape of the hole before the wall reaches you', holdT / 0.9);
      if (holdT > 0.9) startCountdown('Get ready');
      break;
    case 'countdown': {
      const left = 3 - (t - stateT), n = Math.ceil(left);
      if (n !== lastCount && n > 0) { lastCount = n; audio.beep(n === 1 ? 990 : 660); }
      ui.prompt(String(Math.max(1, n)), countdownNote);
      if (left <= 0) { ui.prompt(null); setState('play'); audio.beep(1320, 0.25); }
      break;
    }
    case 'play':
      if (!allPresent()) { lostT += dt; if (lostT > 0.8) { setState('paused', mode === 'duo' ? 'Lost a player — both step back into view' : 'Can’t see you — step back into view'); } } else lostT = 0;
      break;
    case 'paused':
      if (allPresent() && allFramed()) holdT += dt; else holdT = 0;
      ui.prompt('Paused', holdT > 0 ? 'Hold still…' : pauseReason, holdT);
      if (holdT > 1) { if (G?.wall && G.wall.z > -26) G.wall.z = -26; startCountdown('Resuming'); }
      break;
    case 'over':
      if (t - stateT > 2.5 && allHandsUp()) { holdT += dt; $('overHint').textContent = 'Hold…'; if (holdT > 1) playAgain(); }
      else { holdT = 0; $('overHint').textContent = 'Raise both hands to play again'; }
      break;
  }
}
let countdownNote = '';
function startCountdown(note) { countdownNote = note; lastCount = 0; setState('countdown'); }
function startReady() {
  if (!G || state !== 'paused') newGame();
  avatars.forEach((a, i) => { a.group.visible = i < lanes().length; });
  setState('ready');
}

// ---------- start / modes ----------
async function begin(m) {
  mode = m; players.n = m === 'duo' ? 2 : 1;
  camGoal.pos.set(0, m === 'duo' ? 2.9 : 2.3, m === 'duo' ? 9.4 : 7.4);
  audio.start();
  clearWalls(); G = null; renderHud();
  avatars.forEach(a => { a.group.visible = false; });
  if (SIM) { setSimPose(0, {}); setSimPose(1, {}); newGame(); avatars.forEach((a, i) => { a.group.visible = i < lanes().length; }); setState('ready'); return; }
  if (tracker) { await tracker.setNumPoses(players.n); players.list.forEach(p => { p.calib = null; p.joints = null; }); setState('framing'); return; }
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) return showErr('Camera unavailable', 'Open this page over https:// in Safari or Chrome.');
  setState('perm'); ui.instr('Allow camera access', 'Video stays on this device.');
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } }, audio: false }); }
  catch (e) { return showErr('Camera blocked', e.name === 'NotAllowedError' ? 'Camera permission was denied. Allow the camera for this site in your browser settings, then try again.' : `The camera couldn’t start (${e.message}).`); }
  video.srcObject = stream; await video.play().catch(() => {});
  setState('loading'); ui.instr('Loading body tracker…', 'First load takes a few seconds.');
  try { tracker = new Tracker(); await tracker.init(players.n, MODEL, m2 => ui.instr(m2, 'First load takes a few seconds.')); }
  catch (e) { return showErr('Tracker failed to load', `Check your connection and reload. (${e.message})`); }
  setState('framing');
}
function clearWalls() { if (!G) return; G.wall?.dispose(); G.old.forEach(w => w.dispose()); G.wall = null; G.old = []; }
function playAgain() { clearWalls(); newGame(); avatars.forEach(a => { a.knock = null; a.group.position.set(0, 0, 0); a.group.rotation.set(0, 0, 0); }); setState('ready'); }
function nextPlayer() { clearWalls(); G = null; if (SIM) { playAgain(); return; } players.list.forEach(p => { p.calib = null; p.joints = null; p.reset(); }); avatars.forEach(a => a.group.visible = false); setState('framing'); }
function toMenu() { clearWalls(); G = null; avatars.forEach(a => a.group.visible = false); setState('menu'); renderBoard(); }
function showErr(t, p) { $('errT').textContent = t; $('errP').textContent = p; $('err').classList.remove('hide'); setState('menu'); }

// ---------- game over + local leaderboard ----------
function board() { try { return JSON.parse(localStorage.getItem('wallrush.board') || '[]'); } catch (e) { return []; } }
function renderBoard() {
  const b = board();
  $('board').innerHTML = b.length ? b.slice(0, 5).map((r, i) => `<li><span>${i + 1}. ${esc(r.name)}</span><b>${r.score.toLocaleString()}</b></li>`).join('') : '<li class="empty">No scores yet — be the first</li>';
}
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function gameOver() {
  if (state !== 'play' && state !== 'paused') return;
  const P = G.p;
  let html;
  if (mode === 'solo') {
    const p = P[0], b = board(), rank = b.filter(r => r.score > p.score).length + 1;
    html = `<div class="big">${p.score.toLocaleString()}</div><p>${p.cleared} walls cleared · ${p.perfects} perfect · best streak ${p.best}</p>` +
      (rank <= 10 && p.score > 0 ? `<p class="rank">#${rank} on this device</p><label class="nm">Name <input id="nameIn" maxlength="14" value="${esc(localStorage.getItem('wallrush.last') || 'Player')}"></label><button id="saveName">Save score</button>` : '');
  } else {
    const [a, b] = P, win = a.score === b.score ? 'It’s a tie!' : `Player ${a.score > b.score ? 1 : 2} wins!`;
    html = `<div class="big">${win}</div><div class="duo"><div class="c1"><b>P1</b>${a.score.toLocaleString()}<small>${a.cleared} walls · ${a.perfects} perfect</small></div><div class="c2"><b>P2</b>${b.score.toLocaleString()}<small>${b.cleared} walls · ${b.perfects} perfect</small></div></div>`;
  }
  $('overBody').innerHTML = html; setState('over'); audio.cheer(1);
  const sv = $('saveName');
  if (sv) sv.onclick = () => {
    const name = ($('nameIn').value || 'Player').trim().slice(0, 14), b = board();
    b.push({ name, score: P[0].score, walls: P[0].cleared, d: Date.now() }); b.sort((x, y) => y.score - x.score);
    try { localStorage.setItem('wallrush.board', JSON.stringify(b.slice(0, 10))); localStorage.setItem('wallrush.last', name); } catch (e) {}
    sv.replaceWith(Object.assign(document.createElement('p'), { textContent: 'Saved!', className: 'rank' })); $('nameIn').parentElement.remove();
  };
}

// ---------- buttons ----------
$('mSolo').onclick = () => begin('solo');
$('mDuo').onclick = () => begin('duo');
$('oAgain').onclick = playAgain; $('oNext').onclick = nextPlayer; $('oMenu').onclick = toMenu;
$('errB').onclick = () => { $('err').classList.add('hide'); };
$('bMusic').onclick = () => { settings.music = audio.musicOn = !settings.music; save(); syncTools(); };
$('bDev').onclick = () => { settings.dev = !settings.dev; save(); syncTools(); };
$('bRecal').onclick = () => { if (state !== 'menu') nextPlayer(); };
$('bMenu').onclick = toMenu;
$('bFull').onclick = () => { const d = document; (d.fullscreenElement ? d.exitFullscreen() : d.documentElement.requestFullscreen?.())?.catch?.(() => {}); };
function syncTools() {
  $('bMusic').textContent = settings.music ? 'Music: on' : 'Music: off';
  $('bDev').textContent = settings.dev ? 'Dev: on' : 'Dev';
  $('dev').classList.toggle('hide', !settings.dev || state === 'menu');
  $('tools').classList.toggle('hide', state === 'menu');
}
let pokeT = 0;
for (const ev of ['pointermove', 'pointerdown']) addEventListener(ev, () => { document.body.classList.add('poke'); clearTimeout(pokeT); pokeT = setTimeout(() => document.body.classList.remove('poke'), 3000); });
addEventListener('keydown', e => {
  const k = e.key.toLowerCase();
  if (k === 'd' && !e.target.closest('input')) { settings.dev = !settings.dev; save(); syncTools(); }
  if (!SIM || e.target.closest('input')) return;
  if (k === ' ') sim.up = true;
  if (k === 'm' && G?.wall) sim.j[0] = sim.j[1] = G.wall.pose.joints;          // match the wall exactly
  if (k === 'x') { setSimPose(0, {}); setSimPose(1, {}); }
  if (k === 'p') sim.present = !sim.present;
  const n = parseInt(k, 10); if (n >= 1 && n <= 9) { setSimPose(0, POSES[n - 1].s); setSimPose(1, POSES[n - 1].s); }
});
addEventListener('keyup', e => { if (SIM && e.key === ' ') sim.up = false; });

// ---------- loop ----------
let lastMs = performance.now(), devT = 0;
function loop(ms) {
  requestAnimationFrame(loop);
  const dt = Math.min(0.05, (ms - lastMs) / 1000); lastMs = ms;
  trackingTick(ms);
  if (state !== 'menu') flow(dt);
  lanes().forEach((x, i) => { const j = joints(i); if (j) avatars[i].set(shiftJ(j, x)); avatars[i].update(dt); });
  if (G && state === 'play') tickGame(dt);
  else if (G) for (const w of G.old) { w.sink += dt; w.group.position.y = -w.sink * w.sink * 18; }
  stage.update(dt);
  camera.position.lerp(camGoal.pos, 1 - Math.exp(-dt * 3)); camera.lookAt(camGoal.look);
  renderer.render(scene, camera);
  frames++; const t = now();
  if (t - fpsT >= 1) { rfps = frames; trackFps = trackFrames; frames = trackFrames = 0; fpsT = t; }
  if (settings.dev && t - devT > 0.15) { devT = t; devText(); }
}
const shiftJ = (j, dx) => { const o = {}; for (const k in j) o[k] = { x: j[k].x + dx, y: j[k].y }; return o; };
function devText() {
  const lines = [`render ${rfps} fps · tracking ${trackFps} fps (${Math.round(tracker?.ms || 0)} ms, ${MODEL} model)${SIM ? ' · SIM' : ''}`, `state ${state} · mode ${mode}`];
  lanes().forEach((x, i) => {
    const p = players.list[i], g = G?.p[i];
    lines.push(`P${i + 1}: ${SIM ? 'sim' : (p.present ? 'seen' : 'NOT SEEN') + ' · ' + p.framing.msg}${p.calib ? ` · scale ${p.calib.k.toFixed(2)}` : ''}`);
    if (g) lines.push(`    fit now ${Math.round(g.frac * 100)}% · best this wall ${Math.round(g.maxFrac * 100)}% (pass ${PASS * 100}%, perfect ${PERFECT * 100}%)`);
  });
  if (G?.wall) lines.push(`wall ${G.n + 1} ${G.wall.pose.name} · ${(-G.wall.z / G.wall.speed).toFixed(1)} s away · margin ${difficulty(G.n).margin.toFixed(2)} m`);
  $('devtxt').textContent = lines.join('\n');
}
renderBoard(); syncTools(); setState('menu');
requestAnimationFrame(loop);
window.__game = { sim, setSimPose, POSES, get G() { return G; }, get state() { return state; }, begin, setState, renderer, playAgain };
