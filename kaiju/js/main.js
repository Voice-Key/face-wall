import * as THREE from 'three';
import { Tracker, Body } from './tracking.js?v=4';
import { Arms, SHOULDER, L1, L2, solveIK } from './arms.js?v=4';
import { City } from './city.js?v=4';
import { FX, Sound } from './fx.js?v=4';

const $ = id => document.getElementById(id);
const V = THREE.Vector3;
const QS = new URLSearchParams(location.search), SIM = QS.has('sim'), LOWFX = QS.has('lowfx');

// ---- control thresholds (see NOTES.md) ----
export const TUNE = {
  RATTLE: 18,      // fist speed (units/s) that touches a wall without breaking it
  BREAK: 50,       // speed that breaks a section
  HEAVY: 115,      // speed for a heavy hit (bigger radius, camera jolt)
  SMASH_MIN: 35,   // downward speed that counts as a smash
  FIST_R: 4.2,     // fist collision radius
  REACH_GRAB: 5.5, // how close an open hand must be to grab
  PULL_BACK: 0.12, // arm-extension drop that re-arms a punch on the same contact
  REARM_EXT: 0.7,  // or bring the arm in below this extension
  STILL_SPEED: 10, STILL_T: 0.15, // or: hold still this long to re-arm for a different target
  LOST_PAUSE: 0.6, // seconds without the body before the round pauses
  AIM_UP_DEG: 9    // tilts copied arm directions up so a straight punch at the screen lands near the crosshair
};
const AIM_Q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), TUNE.AIM_UP_DEG * Math.PI / 180);
const AIM_CAL = new THREE.Quaternion(); // learned in calibration: maps "arms pointed at the screen" to straight ahead (fixes low / off-centre cameras)
const WALK = { SPEED: 5, HOLD: 0.75, ACC: 5 };                                  // marching: units/s, seconds a step keeps you moving
const TURN = { ON_DEG: 15, ON_T: 0.12, OFF_DEG: 7, OFF_T: 0.18, ANIM: 0.24 };   // head-turn gesture
const MOBILE = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Mac/.test(navigator.platform));

const settings = { reducedShake: false, dev: false, turns: true };
try { Object.assign(settings, JSON.parse(localStorage.getItem('kaiju.settings') || '{}')); } catch (e) {}
const save = () => { try { localStorage.setItem('kaiju.settings', JSON.stringify(settings)); } catch (e) {} };

// ---- renderer / scene ----
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(LOWFX ? 0.5 : MOBILE ? 1 : Math.min(devicePixelRatio || 1, 1.75));
renderer.shadowMap.enabled = !LOWFX; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
$('stage').appendChild(renderer.domElement);
const scene = new THREE.Scene();
const rig = new THREE.Object3D(); rig.position.set(0, 30, 0); rig.rotation.set(-0.28, 0, 0, 'YXZ');
scene.add(rig);
const camera = new THREE.PerspectiveCamera(66, 1, 0.5, 900); rig.add(camera);
const fx = new FX(scene), sound = new Sound();
const city = new City(scene, fx, sound, onScore);
city.camPos = rig.position; city.jolt = jolt;
const arms = new Arms(camera);
if (MOBILE) scene.traverse(o => { if (o.isDirectionalLight) o.shadow.mapSize.set(1024, 1024); });
rig.updateMatrixWorld(true);
function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false); camera.aspect = w / h;
  camera.fov = w / h < 1.2 ? 78 : 66; camera.updateProjectionMatrix();
}
addEventListener('resize', resize); resize();

// ---- hands (game side) ----
function mkHand(id, side) {
  return {
    id, side, tracked: false, xr: side * 0.6, yr: -2.4, r: 0.1, shape: 'open', curls: [0.2, 0.2, 0.2, 0.2, 0.2], roll: 0,
    target: new V(), render: new V(side * 14, -40, -10),
    E: new V(), W: new V(), rE: new V(), rW: new V(), fdir: new V(0, 0, -1), world: new V(), prevWorld: new V(), vel: new V(), speed: 0, peak: 0,
    lastT: 0, armed: false, armedBy: 'pull', hitR: 0, lastHitPt: null, stillT: 0, suppressUntil: 0,
    grab: null, hl: null, lastOpenT: -9, openNear: null, openT: 0, velHist: []
  };
}
const HANDS = { L: mkHand('L', -1), R: mkHand('R', 1) };
const NEUTRAL = id => { const S = SHOULDER[id], E = S.clone().add(new V(0, -L1, 0)); return { E, W: E.clone().addScaledVector(new V(0, -0.3, -1).normalize(), L2) }; };
for (const h of Object.values(HANDS)) { const n = NEUTRAL(h.id); h.E.copy(n.E); h.W.copy(n.W); h.rE.copy(n.E); h.rW.copy(n.W); solvePalm(h); h.render.copy(h.target); }
function solvePalm(h) {
  h.fdir.copy(h.W).sub(h.E).normalize();
  h.target.copy(h.W).addScaledVector(h.fdir, 3.1);
  h.r = SHOULDER[h.id].distanceTo(h.W) / (L1 + L2); // arm extension 0..1
}

let state = 'menu', stateT = 0, holdT = 0, needDown = false, lostT = 0, pauseReason = '', score = 0, lastCount = 0;
const now = () => performance.now() / 1000;

function applyInput(id, inp, t) {
  const h = HANDS[id], S = SHOULDER[id];
  if (inp && inp.tracked) {
    h.tracked = true; h.shape = inp.shape; h.curls = inp.curls.slice(); h.roll = inp.roll || 0;
    if (inp.u3) { // camera: copy the player's own upper-arm and forearm directions
      h.E.copy(S).addScaledVector(new V(inp.u3.x, inp.u3.y, inp.u3.z).applyQuaternion(AIM_CAL).applyQuaternion(AIM_Q), L1);
      h.W.copy(h.E).addScaledVector(new V(inp.f3.x, inp.f3.y, inp.f3.z).applyQuaternion(AIM_CAL).applyQuaternion(AIM_Q), L2);
    } else { // mouse / test input: knows where the hand goes, solve the elbow
      h.xr = inp.xr; h.yr = inp.yr;
      const px = inp.xr * 15, py = -2 + inp.yr * 13, dir = new V(px, py, -14).normalize();
      const ik = solveIK(S, dir.multiplyScalar(18 + inp.r * 35), h.side); h.E.copy(ik.E); h.W.copy(ik.W);
    }
  } else {
    h.tracked = false;
    const n = NEUTRAL(id); h.E.lerp(n.E, 0.12); h.W.lerp(n.W, 0.12);
    h.curls = h.curls.map(c => c + (0.25 - c) * 0.1);
    h.armed = false; h.suppressUntil = t + 0.25;
  }
  solvePalm(h);
  h.world.copy(h.target); rig.localToWorld(h.world);
  const dt = t - h.lastT;
  if (dt > 0 && dt < 0.25) h.vel.copy(h.world).sub(h.prevWorld).divideScalar(dt); else h.vel.set(0, 0, 0);
  h.speed = h.vel.length(); h.peak = Math.max(h.speed, h.peak * 0.96);
  h.velHist.push(h.vel.clone()); if (h.velHist.length > 5) h.velHist.shift();
  if (dt > 0 && dt < 0.25) gestures(h, t, dt);
  h.prevWorld.copy(h.world); h.lastT = t;
}

function gestures(h, t, dt) {
  if (state !== 'play') return;
  if (turnT < 1) { h.armed = false; h.suppressUntil = t + 0.15; h.velHist = []; return; }
  const other = HANDS[h.id === 'L' ? 'R' : 'L'];
  if (h.grab) {
    if (h.shape === 'open' || h.shape === 'point') h.openT += dt; else h.openT = 0;
    if (h.openT > 0.08 || !h.tracked) release(h);
    return;
  }
  // grab: open hand near a prop, then close it
  const near = h.tracked ? city.nearestProp(h.world, TUNE.REACH_GRAB, other.grab) : null;
  if (h.shape === 'open' || h.shape === 'other') { h.lastOpenT = t; h.openNear = near; }
  const hl = h.tracked && h.shape !== 'fist' ? near : null;
  if (hl !== h.hl) { h.hl?.highlight(false); hl?.highlight(true); h.hl = hl; }
  if (h.shape === 'fist' && h.openNear && h.openNear.state !== 'held' && t - h.lastOpenT < 0.35 && h.speed < 60 &&
      h.openNear.pos.distanceTo(h.world) - h.openNear.radius < TUNE.REACH_GRAB + 1) { grab(h, h.openNear); return; }

  // attacks
  if (!h.tracked || t < h.suppressUntil) { h.armed = false; return; }
  if (!h.armed) {
    h.stillT = h.speed < TUNE.STILL_SPEED ? h.stillT + dt : 0;
    if (h.r < h.hitR - TUNE.PULL_BACK || h.r < TUNE.REARM_EXT) { h.armed = true; h.armedBy = 'pull'; }
    else if (h.stillT > TUNE.STILL_T) { h.armed = true; h.armedBy = 'still'; }
  }
  if (!h.armed || h.speed < TUNE.RATTLE) return;
  // smash = the hand itself swinging downward (not just reaching forward along a downward aim)
  const aim = h.target.clone().normalize().transformDirection(rig.matrixWorld);
  const tang = h.vel.clone().addScaledVector(aim, -h.vel.dot(aim));
  const down = -tang.y;
  const smash = down > TUNE.SMASH_MIN && down > 0.6 * h.speed && h.shape !== 'point';
  const punch = h.shape === 'fist' || h.shape === 'other'; // a loosely closed hand still punches; open = slap (no hit), point = walk later
  if (!smash && !punch) return;
  // pulling a fist back out of a wall never counts: the swing must go outward or sideways
  const radial = h.vel.dot(aim);
  if (!smash && radial < -0.35 * h.speed) return;
  const hit = city.sweep(h.prevWorld, h.world, TUNE.FIST_R);
  if (!hit) return;
  if (h.armedBy === 'still' && h.lastHitPt && hit.point.distanceTo(h.lastHitPt) < 6) return; // same contact needs a pullback
  const s = smash ? Math.max(down, h.speed * 0.8) : h.speed;
  const power = s > TUNE.HEAVY ? 2 : s > TUNE.BREAK ? 1 : 0;
  city.hit(hit, power, h.vel.clone().normalize(), smash ? 'smash' : 'punch', h.vel, `${h.id}${Math.round(t * 1000)}`);
  if (power === 2) jolt(1.0); else if (power === 1) jolt(0.45);
  if (power >= 1) walkUntil = 0; // a strong punch plants the kaiju
  h.armed = false; h.hitR = h.r; h.lastHitPt = hit.point.clone(); h.stillT = 0;
  lastAction = { hand: h.id, kind: smash ? 'smash' : 'punch', power, speed: Math.round(s), r: +h.r.toFixed(2), by: h.armedBy };
  hitLog.push(lastAction); if (hitLog.length > 50) hitLog.shift();
}
let lastAction = null; const hitLog = [];

function grab(h, p) {
  p.state = 'held'; p.heldBy = h.id; h.grab = p; h.openT = 0; p.highlight(false); h.hl = null; sound.grab();
}
function release(h, gentle) {
  const p = h.grab; if (!p) return;
  const v = new V(); h.velHist.forEach(x => v.add(x)); v.divideScalar(Math.max(1, h.velHist.length));
  const thrown = !gentle && v.length() > 25;
  p.launch(thrown ? v.multiplyScalar(1.1) : v.multiplyScalar(0.25), `throw${Math.round(now() * 1000)}`);
  p.heldBy = null; h.grab = null; h.openT = 0;
  if (thrown) sound.whoosh(city.pan(p.pos));
}
function clearGestures() {
  const t = now();
  turnArmed = false; turnHoldT = 0; centerT = 0; walkUntil = 0;
  for (const h of Object.values(HANDS)) {
    if (h.grab) release(h, true);
    h.armed = false; h.stillT = 0; h.suppressUntil = t + 0.35; h.openT = 0; h.lastOpenT = -9; h.openNear = null;
    h.hl?.highlight(false); h.hl = null; h.prevWorld.copy(h.world); h.velHist = []; h.peak = 0;
  }
}

// ---- score, popups, shake ----
let shake = 0;
function jolt(a) { shake = Math.max(shake, a * (settings.reducedShake ? 0.25 : 1)); }
const pops = [];
function onScore(points, pos, label) {
  score += points; const s = $('score'); s.textContent = score.toLocaleString();
  s.classList.add('bump'); setTimeout(() => s.classList.remove('bump'), 120);
  const el = document.createElement('div'); el.className = 'pop';
  el.innerHTML = `+${points}<small>${label || ''}</small>`; $('pops').appendChild(el);
  pops.push({ el, pos: pos.clone(), t0: now() });
}

// ---- tracking sources ----
const video = $('vid');
let tracker = null, body = new Body(), lastVideoT = -1, trackFrames = 0, trackFps = 0, fpsT = now();
const sim = { // mouse/keyboard stand-in (add ?sim to the URL) and test hook
  L: { tracked: true, xr: -0.7, yr: 0.4, r: 0.15, shape: 'open', curls: [0, 0, 0, 0, 0], roll: 0 },
  R: { tracked: true, xr: 0.5, yr: 0.3, r: 0.15, shape: 'fist', curls: [1, 1, 1, 1, 1], roll: 0 },
  present: true, bothUp: false, march: { steps: 0 }, yaw: 0
};
let lastSimT = 0;
function trackingTick(ms) {
  if (SIM) {
    if (ms - lastSimT >= 33) { lastSimT = ms; for (const id of ['L', 'R']) applyInput(id, sim[id], ms / 1000); trackFrames++; }
    return;
  }
  if (!tracker || video.readyState < 2 || video.currentTime === lastVideoT) return;
  lastVideoT = video.currentTime;
  let frame; try { frame = tracker.detect(video, ms); } catch (e) { console.warn(e); return; }
  body.update(frame); trackFrames++;
  for (const id of ['L', 'R']) applyInput(id, body.hands[id], ms / 1000);
  if (settings.dev) drawPreview($('devcv'));
  if (!$('setup').classList.contains('hide')) drawPreview($('prev'));
}

const BONES = [[11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24], [7, 0], [0, 8]];
const HB = [[0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11], [11, 12], [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [0, 17], [17, 18], [18, 19], [19, 20]];
function drawPreview(cv) {
  const g = cv.getContext('2d'), W = cv.width, H = cv.height;
  g.save(); g.translate(W, 0); g.scale(-1, 1);
  if (video.videoWidth) g.drawImage(video, 0, 0, W, H); else { g.fillStyle = '#111'; g.fillRect(0, 0, W, H); }
  g.restore();
  const ok = body.st.framing.ok;
  g.setLineDash([8, 6]); g.strokeStyle = ok ? '#4dff8f' : 'rgba(255,255,255,.6)'; g.lineWidth = 2;
  g.strokeRect(W * 0.2, H * 0.08, W * 0.6, H * 0.88); g.setLineDash([]);
  const f = body.raw; if (!f) return;
  if (f.pose) {
    const lm = f.pose.lm; g.strokeStyle = '#ffd23f'; g.lineWidth = 3;
    for (const [a, b] of BONES) { if (lm[a].v < .4 || lm[b].v < .4) continue; g.beginPath(); g.moveTo(lm[a].x * W, lm[a].y * H); g.lineTo(lm[b].x * W, lm[b].y * H); g.stroke(); }
  }
  for (const id of ['L', 'R']) {
    const s = body.hands[id]; if (!s.tracked) continue;
    const cx = (body.st.sc.x + s.xr * body.st.sw) / body.st.aspect, cy = body.st.sc.y - s.yr * body.st.sw;
    g.fillStyle = id === 'L' ? '#ff7a3d' : '#3dd5ff'; g.beginPath(); g.arc(cx * W, cy * H, 9, 0, 7); g.fill();
    g.font = 'bold 13px Rubik'; g.fillText(`${id} ${s.shape}${s.mode === 'straight' ? ' (no elbow)' : ''}`, cx * W + 12, cy * H + 4);
  }
  g.strokeStyle = '#fff'; g.lineWidth = 1.5;
  for (const h of f.hands) for (const [a, b] of HB) { g.beginPath(); g.moveTo(h.lm[a].x * W, h.lm[a].y * H); g.lineTo(h.lm[b].x * W, h.lm[b].y * H); g.stroke(); }
}

// ---- setup flow / lobby states ----
const ui = {
  setup(on) { $('setup').classList.toggle('hide', !on); },
  instr(big, small = '') { $('instr').textContent = big; $('sub').textContent = small; },
  sbar(p) { $('sRing').firstElementChild.style.width = `${Math.max(0, Math.min(1, p)) * 100}%`; },
  prompt(big, small = '', p = null) {
    $('prompt').classList.toggle('hide', big == null);
    if (big == null) return;
    $('pBig').textContent = big; $('pSmall').textContent = small;
    $('pRing').classList.toggle('hide', p == null); if (p != null) $('pRing').firstElementChild.style.width = `${Math.max(0, Math.min(1, p)) * 100}%`;
  }
};
function setState(s, info) {
  state = s; stateT = now(); holdT = 0;
  const setupStates = ['perm', 'loading', 'framing', 'calibRelax', 'calibAim'];
  ui.setup(setupStates.includes(s)); ui.sbar(0);
  if (!['ready', 'countdown', 'paused'].includes(s)) ui.prompt(null);
  $('menu').classList.toggle('hide', s !== 'menu');
  $('crosshair').classList.toggle('hide', s !== 'play');
  $('tools').classList.toggle('hide', s === 'menu'); $('score').classList.toggle('hide', s === 'menu');
  document.body.classList.toggle('playing', s === 'play');
  if (s === 'perm') ui.instr('Allow camera access', 'Your browser will ask to use the camera. Video stays on this device.');
  if (s === 'paused') pauseReason = info || 'Tracking lost';
  syncTools();
}
const bothUp = () => SIM ? sim.bothUp : body.handsRaised(0.55);

function flow(dt) {
  const B = SIM ? { present: sim.present, framing: { ok: sim.present, msg: '' } } : body.st;
  const t = now();
  switch (state) {
    case 'framing':
      ui.instr(B.framing.msg, 'Stand where you’ll play. We need your head, shoulders and both hands in view.');
      if (B.framing.ok) { holdT += dt; if (holdT > 1.0) setState('calibRelax'); } else holdT = 0;
      ui.sbar(holdT / 1.0); break;
    case 'calibRelax':
      if (!B.framing.ok) { ui.instr(B.framing.msg, 'Step 1 of 2'); holdT = 0; ui.sbar(0); break; }
      ui.instr('Face the screen, arms relaxed', 'Step 1 of 2 · Let your hands hang straight at your sides and look at the screen you’ll play on.' +
        (body.march?.knees ? '' : ' (Step back until your knees are in view if you want to march.)'));
      if (body.armsRelaxed()) { holdT += dt; if (holdT > 1.2) { body.captureRelax(); AIM_CAL.identity(); aimAvg = null; sound.beep(880, 0.08); setState('calibAim'); } } else holdT = 0;
      ui.sbar(holdT / 1.2); break;
    case 'calibAim': {
      const d = body.armsForward();
      ui.instr('Point both arms straight at the screen', 'Step 2 of 2 · Arms out in front like you’re pushing the TV away. Hold still.');
      if (d) {
        const v = new V(d.x, d.y, d.z);
        if (aimAvg && aimAvg.angleTo(v) > 0.25) { aimAvg = null; holdT = 0; }
        aimAvg = aimAvg ? aimAvg.lerp(v, 0.15).normalize() : v.clone();
        holdT += dt;
        if (holdT > 1.0) {
          AIM_CAL.setFromUnitVectors(aimAvg, new V(0, 0, -1));
          aimDeg = Math.round(THREE.MathUtils.radToDeg(aimAvg.angleTo(new V(0, 0, -1))));
          body.captureRaise(); sound.beep(1100, 0.1); needDown = true; setState('ready');
        }
      } else holdT = Math.max(0, holdT - dt * 2);
      ui.sbar(holdT / 1.0); break;
    }
    case 'ready':
      if (needDown) { ui.prompt('Lower your hands', 'then raise both hands to start'); if (!(SIM ? sim.bothUp : body.handsRaised(0.2))) needDown = false; }
      else {
        if (bothUp()) holdT += dt; else holdT = 0;
        ui.prompt('Raise both hands to start', holdT > 0 ? 'Hold…' : 'Your arms are the kaiju’s arms. Punch the glass tower!', holdT / 0.9);
        if (holdT > 0.9) { countdownNote = 'Get ready'; startCountdown(); }
      }
      break;
    case 'countdown': {
      const left = 3 - (t - stateT), n = Math.ceil(left);
      if (n !== lastCount && n > 0) { lastCount = n; sound.beep(n === 1 ? 990 : 660, 0.12); }
      ui.prompt(String(Math.max(1, n)), countdownNote);
      if (left <= 0) { clearGestures(); ui.prompt(null); setState('play'); sound.beep(1320, 0.25); }
      break;
    }
    case 'play':
      if (!B.present) { lostT += dt; if (lostT > TUNE.LOST_PAUSE) { setState('paused', 'Can’t see you — step back in front of the camera'); } } else lostT = 0;
      break;
    case 'paused':
      if (B.present && B.framing.ok) holdT += dt; else holdT = 0;
      ui.prompt('Paused', holdT > 0 ? 'Hold still…' : pauseReason, holdT / 1.0);
      if (holdT > 1.0) { countdownNote = 'Resuming'; startCountdown(); }
      break;
  }
}
let countdownNote = 'Get ready', aimAvg = null, aimDeg = 0;

// ---- marching (walk forward) and head turns (90° view turns) ----
let walkUntil = 0, walkSpeed = 0, lastSteps = 0, stepPhase = 0;
let heading = 0, headingFrom = 0, headingTo = 0, turnT = 1, turnArmed = true, turnHoldT = 0, centerT = 0;
function locomotion(dt) {
  const t = now(), playing = state === 'play';
  const M = SIM ? sim.march : body.march;
  if (M && M.steps !== lastSteps) { lastSteps = M.steps; if (playing) { walkUntil = t + WALK.HOLD; stomp(); } }
  const want = playing && t < walkUntil ? WALK.SPEED : 0;
  walkSpeed += (want - walkSpeed) * Math.min(1, dt * WALK.ACC);
  if (walkSpeed < 0.02) walkSpeed = 0;
  if (walkSpeed > 0) {
    const fwd = new V(-Math.sin(heading), 0, -Math.cos(heading));
    const next = rig.position.clone().addScaledVector(fwd, walkSpeed * dt);
    const ahead = next.clone().addScaledVector(fwd, 9); // keep the kaiju's face a building-width back from walls
    if (city.blocked(next.x, next.z, 6.5) || city.blocked(ahead.x, ahead.z, 3)) { walkSpeed = 0; walkUntil = 0; blockedT = t; }
    else { rig.position.x = next.x; rig.position.z = next.z; }
    city.crushUnderfoot(rig.position, 6);
  }
  if (playing && settings.turns) {
    const yaw = SIM ? sim.yaw : body.st.yawC, ok = SIM || body.st.headOK;
    if (turnArmed && ok && Math.abs(yaw) > TURN.ON_DEG) {
      turnHoldT += dt;
      if (turnHoldT > TURN.ON_T) { startTurn(yaw < 0 ? 1 : -1); turnArmed = false; turnHoldT = 0; centerT = 0; }
    } else turnHoldT = 0;
    if (!turnArmed) { if (ok && Math.abs(yaw) < TURN.OFF_DEG && turnT >= 1) { centerT += dt; if (centerT > TURN.OFF_T) turnArmed = true; } else centerT = 0; }
  }
  if (turnT < 1) {
    turnT = Math.min(1, turnT + dt / TURN.ANIM);
    const e = turnT < 0.5 ? 2 * turnT * turnT : 1 - Math.pow(-2 * turnT + 2, 2) / 2;
    heading = headingFrom + (headingTo - headingFrom) * e;
  }
  rig.rotation.y = heading;
  stepPhase += walkSpeed * dt * 1.4;
  rig.position.y = 30 + Math.abs(Math.sin(stepPhase)) * 0.45 * (walkSpeed / WALK.SPEED) * (settings.reducedShake ? 0.3 : 1);
  rig.updateMatrixWorld(true);
}
let blockedT = -9;
function startTurn(dir) { headingFrom = heading; headingTo = Math.round((heading + dir * Math.PI / 2) / (Math.PI / 2)) * (Math.PI / 2); turnT = 0; sound.whoosh(0); }
function stomp() {
  sound.thud(0, 0.45); jolt(0.12);
  const fwd = new V(-Math.sin(heading), 0, -Math.cos(heading));
  fx.dustAt(rig.position.clone().addScaledVector(fwd, 6).setY(1), 2, 4);
}
function startCountdown() { lastCount = 0; clearGestures(); setState('countdown'); }

async function startDevice() {
  sound.start();
  if (SIM) { setState('ready'); needDown = false; return; }
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) return showErr('Camera unavailable', 'Open this page over https:// in Chrome, Edge or Safari.');
  setState('perm');
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30 } }, audio: false }); }
  catch (e) {
    return showErr('Camera blocked', e.name === 'NotAllowedError'
      ? 'Camera permission was denied. Click the camera icon in the address bar, allow the camera for this site, then try again.'
      : e.name === 'NotFoundError' ? 'No camera was found on this device.' : `The camera couldn’t start (${e.message}). Close other apps using it and try again.`);
  }
  video.srcObject = stream; await video.play().catch(() => {});
  setState('loading'); ui.instr('Loading trackers…', 'First load takes a few seconds.');
  try { tracker = new Tracker(); await tracker.init(m => ui.instr(m, 'First load takes a few seconds.')); }
  catch (e) { return showErr('Tracker failed to load', `Check your internet connection and reload. (${e.message})`); }
  setState('framing');
}
function showErr(t, p) { $('errT').textContent = t; $('errP').textContent = p; $('err').classList.remove('hide'); setState('menu'); }
$('errB').onclick = () => { $('err').classList.add('hide'); startDevice(); };

// ---- buttons / keys ----
$('mDevice').onclick = startDevice;
$('oShake').checked = settings.reducedShake; $('oDev').checked = settings.dev;
$('oShake').onchange = e => { settings.reducedShake = e.target.checked; save(); syncTools(); };
$('oDev').onchange = e => { settings.dev = e.target.checked; save(); syncTools(); };
$('bShake').onclick = () => { settings.reducedShake = !settings.reducedShake; save(); syncTools(); };
$('bDev').onclick = () => { settings.dev = !settings.dev; save(); syncTools(); };
$('bReset').onclick = resetCity;
$('bRecal').onclick = recalibrate;
$('bTurns').onclick = () => { settings.turns = !settings.turns; save(); syncTools(); };
$('bFull').onclick = () => { const d = document; (d.fullscreenElement ? d.exitFullscreen() : d.documentElement.requestFullscreen?.())?.catch?.(() => {}); };
function syncTools() {
  $('bShake').textContent = settings.reducedShake ? 'Shake: low' : 'Shake';
  $('bDev').textContent = settings.dev ? 'Dev: on' : 'Dev';
  $('bTurns').textContent = settings.turns ? 'Head turns: on' : 'Head turns: off';
  $('dev').classList.toggle('hide', !settings.dev || state === 'menu');
  $('oShake').checked = settings.reducedShake; $('oDev').checked = settings.dev;
}
function resetCity() { rig.position.set(0, 30, 0); heading = headingTo = headingFrom = 0; turnT = 1; walkSpeed = 0; walkUntil = 0; for (const h of Object.values(HANDS)) if (h.grab) release(h, true); city.reset(); score = 0; $('score').textContent = '0'; pops.forEach(p => p.el.remove()); pops.length = 0; }
function recalibrate() { if (state === 'menu') return; clearGestures(); if (SIM) { setState('ready'); return; } body.calib = null; body.resetFilters(); AIM_CAL.identity(); setState('framing'); }
addEventListener('keydown', e => {
  if (e.repeat) return;
  const k = e.key.toLowerCase();
  if (k === 'd') { settings.dev = !settings.dev; save(); syncTools(); }
  if (k === 'b') resetCity();
  if (k === 'c') recalibrate();
  if (SIM) {
    if (k === ' ') sim.bothUp = true;
    if (k === 'f') { const R = sim.R; R.shape = R.shape === 'fist' ? 'open' : 'fist'; R.curls = R.shape === 'fist' ? [1, 1, 1, 1, 1] : [0, 0, 0, 0, 0]; }
    if (k === 'g') { const L = sim.L; L.shape = L.shape === 'fist' ? 'open' : 'fist'; L.curls = L.shape === 'fist' ? [1, 1, 1, 1, 1] : [0, 0, 0, 0, 0]; }
    if (k === 'p') sim.present = !sim.present;
    if (k === 'w') sim.march.steps++;
    if (k === 'q') sim.yaw = -25; if (k === 'e') sim.yaw = 25;
  }
});
let pokeT = 0; // toolbar auto-hides during play; any pointer/touch brings it back for a few seconds
for (const ev of ['pointermove', 'pointerdown']) addEventListener(ev, () => { document.body.classList.add('poke'); clearTimeout(pokeT); pokeT = setTimeout(() => document.body.classList.remove('poke'), 3000); });
addEventListener('keyup', e => { if (SIM && e.key === ' ') sim.bothUp = false; if (SIM && 'qe'.includes(e.key.toLowerCase())) sim.yaw = 0; });
if (SIM) {
  addEventListener('mousemove', e => { sim.R.xr = (e.clientX / innerWidth - 0.5) * 3.2; sim.R.yr = (0.5 - e.clientY / innerHeight) * 3.4 + 0.2; });
  addEventListener('mousedown', e => { if (e.target.closest('button')) return; simPunch = true; });
  addEventListener('mouseup', () => { simPunch = false; });
}
let simPunch = false;

// ---- main loop ----
let lastMs = performance.now(), frames = 0, rfps = 0, devT = 0;
function loop(ms) {
  requestAnimationFrame(loop);
  const dt = Math.min(0.05, (ms - lastMs) / 1000); lastMs = ms;
  if (SIM && !window.__kaiju.scripted) sim.R.r += ((simPunch ? 0.98 : 0.15) - sim.R.r) * Math.min(1, dt * (simPunch ? 14 : 8));
  trackingTick(ms);
  if (state !== 'menu') flow(dt);
  locomotion(dt);

  const k = 1 - Math.exp(-dt * 30);
  for (const h of Object.values(HANDS)) {
    h.rE.lerp(h.E, k); h.rW.lerp(h.W, k);
    h.render.copy(h.rW).addScaledVector(h.rW.clone().sub(h.rE).normalize(), 3.1);
  }
  arms.update(HANDS, dt);
  for (const h of Object.values(HANDS)) if (h.grab) {
    const p = h.grab, w = h.render.clone().addScaledVector(h.rW.clone().sub(h.rE).normalize(), 2.5).add(new V(0, -2.2, 0)); rig.localToWorld(w);
    p.pos.lerp(w, 0.6); p.group.rotation.y += (h.side * 0.4 - p.group.rotation.y) * 0.1;
  }
  city.update(dt); fx.update(dt);
  camera.position.set((Math.random() - .5) * shake, (Math.random() - .5) * shake, 0); shake *= Math.exp(-dt * 16); if (shake < 0.01) shake = 0;

  const t = now();
  for (let i = pops.length - 1; i >= 0; i--) {
    const p = pops[i], age = t - p.t0;
    if (age > 1.3) { p.el.remove(); pops.splice(i, 1); continue; }
    const v = p.pos.clone().add(new V(0, age * 6, 0)).project(camera);
    p.el.style.left = `${(v.x * 0.5 + 0.5) * innerWidth}px`; p.el.style.top = `${(-v.y * 0.5 + 0.5) * innerHeight}px`;
    p.el.style.opacity = age < 1 ? 1 : 1 - (age - 1) / 0.3; p.el.style.display = v.z < 1 ? '' : 'none';
  }
  renderer.render(scene, camera);

  frames++;
  if (t - fpsT >= 1) { rfps = frames; trackFps = trackFrames; frames = trackFrames = 0; fpsT = t; }
  if (settings.dev && t - devT > 0.1) { devT = t; devText(); }
}
function devText() {
  const t = now(), B = body.st, f2 = n => (n ?? 0).toFixed(2), f0 = n => Math.round(n ?? 0);
  const line = id => {
    const h = HANDS[id], s = SIM ? sim[id] : body.hands[id];
    return `${id}: ${h.tracked ? (SIM ? 'sim' : s.mode + (s.fromHand ? '+hand' : '')) : 'LOST'} ${h.shape.padEnd(5)} curl ${h.curls.map(c => Math.round(c * 9)).join('')}\n` +
      `   extend ${f2(h.r)}${SIM ? '' : ` · depth up ${f2(s.zu)} fore ${f2(s.zf)} · len ${f2(s.Lu)}/${f2(s.Lf)}`}\n` +
      `   speed ${f0(h.speed)} peak ${f0(h.peak)} ${h.armed ? 'ARMED(' + h.armedBy + ')' : 'not armed'}${h.grab ? ' HOLDING ' + h.grab.kind : h.hl ? ' can grab ' + h.hl.kind : ''}`;
  };
  const alive = city.tower.chunks.filter(c => c.alive && c.attached).length;
  $('devtxt').textContent =
    `render ${rfps} fps · tracking ${trackFps} fps · ${SIM ? 'SIM input' : 'camera'}\nstate ${state}${state === 'paused' ? ' (' + pauseReason + ')' : ''}\n` +
    (SIM ? '' : `body ${B.present ? 'yes' : 'NO'} · ${B.framing.msg}\nhand model ${tracker?.slow ? 'every other frame (slow machine)' : 'every frame'} · ${Math.round(tracker?.ms || 0)} ms\nhead yaw ${f0(B.yawC)}° pitch ${f0(B.pitchC)}° · sw ${f2(B.sw)}${body.calib ? '' : ' · NOT CALIBRATED'}\n`) +
    (SIM ? '' : `aim correction ${aimDeg}° · march ${body.march?.knees ? `knees L ${f2(body.march.lift.L)} R ${f2(body.march.lift.R)} steps ${body.march.steps}` : 'KNEES NOT IN VIEW'}\n`) +
    `walk ${walkSpeed.toFixed(1)} u/s${t - blockedT < 1 ? ' BLOCKED' : ''} · heading ${Math.round(THREE.MathUtils.radToDeg(heading))}° · turn ${settings.turns ? (turnArmed ? 'armed' : 'center head to re-arm') : 'off'}\n` +
    `${line('L')}\n${line('R')}\nthresholds rattle ${TUNE.RATTLE} break ${TUNE.BREAK} heavy ${TUNE.HEAVY}\n` +
    `last hit ${lastAction ? `${lastAction.hand} ${lastAction.kind} p${lastAction.power} @${lastAction.speed}` : '—'}\ntower ${alive}/${city.tower.chunks.length} sections · collapses ${city.tower.collapsed}`;
}
syncTools();
setState('menu');
requestAnimationFrame(loop);
window.__kaiju = { renderer, hitLog, sim, HANDS, city, TUNE, get state() { return state; }, get score() { return score; }, setState, startDevice, scripted: false, clearGestures, rig, get heading() { return heading; },
  feedFrame(frame) { body.update(frame); for (const id of ['L', 'R']) applyInput(id, body.hands[id], frame.t / 1000); }, body };
