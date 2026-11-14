// Full-body tracking for 1–2 players with MediaPipe Pose, running on the device with the camera.
// Output per player: joints in stage metres (x = screen right, y = up, floor = 0), same layout as poses.js skeletons.
import { BODY } from './poses.js?v=1';

const VER = '0.10.14';
const BASE = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VER}`;
const MODEL = q => `https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_${q}/float16/1/pose_landmarker_${q}.task`;

export class Tracker {
  async init(numPoses, quality, onStatus) {
    onStatus?.('Loading tracking library…');
    const V = await import(`${BASE}/vision_bundle.mjs`);
    const files = await V.FilesetResolver.forVisionTasks(`${BASE}/wasm`);
    onStatus?.('Loading body tracker…');
    const opts = d => ({ baseOptions: { modelAssetPath: MODEL(quality), delegate: d }, runningMode: 'VIDEO', numPoses,
      minPoseDetectionConfidence: 0.5, minPosePresenceConfidence: 0.5, minTrackingConfidence: 0.5 });
    try { this.pose = await V.PoseLandmarker.createFromOptions(files, opts('GPU')); }
    catch (e) { this.pose = await V.PoseLandmarker.createFromOptions(files, opts('CPU')); }
    this.numPoses = numPoses; this.ms = 0;
  }
  async setNumPoses(n) { if (n !== this.numPoses) { await this.pose.setOptions({ numPoses: n }); this.numPoses = n; } }
  detect(video, tMs) {
    const t0 = performance.now();
    const r = this.pose.detectForVideo(video, tMs);
    this.ms = this.ms * 0.9 + (performance.now() - t0) * 0.1;
    const asp = (video.videoWidth || 16) / (video.videoHeight || 9);
    // mirror (player's left = screen left) and square the units (x scaled by aspect)
    return { t: tMs, aspect: asp, people: (r.landmarks || []).map(l => l.map(q => ({ x: (1 - q.x) * asp, y: q.y, v: q.visibility ?? 1, nx: 1 - q.x }))) };
  }
}

class OneEuro {
  constructor(minCut = 1.2, beta = 0.8, dCut = 1) { Object.assign(this, { minCut, beta, dCut }); this.t = null; }
  static a(dt, c) { const tau = 1 / (2 * Math.PI * c); return 1 / (1 + tau / dt); }
  filter(x, t) {
    if (this.t === null) { this.t = t; this.x = x; this.dx = 0; return x; }
    const dt = Math.max(1e-3, t - this.t), dx = (x - this.x) / dt;
    this.dx += OneEuro.a(dt, this.dCut) * (dx - this.dx);
    this.x += OneEuro.a(dt, this.minCut + this.beta * Math.abs(this.dx)) * (x - this.x); this.t = t; return this.x;
  }
}

// MediaPipe landmark ids for each skeleton joint
const IDS = { lS: 11, rS: 12, lE: 13, rE: 14, lW: 15, rW: 16, lH: 23, rH: 24, lK: 25, rK: 26, lA: 27, rA: 28 };
const NEED = [0, 11, 12, 23, 24, 27, 28]; // nose, shoulders, hips, ankles must be seen for full-body framing

export class Player {
  constructor(idx) {
    this.idx = idx; this.calib = null; this.present = false; this.lastSeen = -9;
    this.f = {}; this.joints = null; this.raw = null; this.framing = { ok: false, msg: 'Step in front of the camera' };
    this.buf = [];
  }
  reset() { this.f = {}; }
  filt(key, v, t) { return (this.f[key] ||= new OneEuro(1.3, 0.9)).filter(v, t); }

  update(lm, t, laneHalf) {
    this.raw = lm;
    if (!lm) { this.present = false; this.framing = { ok: false, msg: 'Step in front of the camera' }; return; }
    this.present = lm[11].v > 0.4 && lm[12].v > 0.4 && lm[23].v > 0.3 && lm[24].v > 0.3;
    if (this.present) this.lastSeen = t;
    this.framing = this.checkFraming(lm, laneHalf);
    // smoothed image-space points (square units), keep last value when a joint is unsure
    const P = this.pts ||= {};
    const take = (key, i) => { const q = lm[i]; if (q.v > 0.25 || !P[key]) P[key] = { x: this.filt(key + 'x', q.x, t), y: this.filt(key + 'y', q.y, t) }; };
    for (const k in IDS) take(k, IDS[k]);
    const nose = lm[0], eL = lm[7], eR = lm[8];
    take('head', 0); if (eL.v > 0.4 && eR.v > 0.4) P.head = { x: this.filt('hx', (nose.x + eL.x + eR.x) / 3, t), y: this.filt('hy', (nose.y * 0.4 + (eL.y + eR.y) * 0.3), t) };
    this.buf.push({ ankleY: (lm[27].y + lm[28].y) / 2, headY: P.head.y, hipX: (lm[23].x + lm[24].x) / 2, ok: this.framing.ok });
    if (this.buf.length > 40) this.buf.shift();
    if (this.calib) this.joints = this.toStage(P);
  }

  checkFraming(lm, laneHalf) {
    const nose = lm[0];
    if (nose.v < 0.5) return { ok: false, msg: 'Step in front of the camera' };
    if (lm[27].v < 0.4 || lm[28].v < 0.4) return { ok: false, msg: 'Step back until your feet are in view' };
    if (NEED.some(i => lm[i].v < 0.4)) return { ok: false, msg: 'Make sure your whole body is in view' };
    const top = nose.y, bot = Math.max(lm[27].y, lm[28].y);
    if (top < 0.1) return { ok: false, msg: 'Step back — your head is near the top edge' };
    if (bot > 0.97) return { ok: false, msg: 'Step back — your feet are at the bottom edge' };
    if (bot - top < 0.42) return { ok: false, msg: 'Move a little closer' };
    if (laneHalf) { // laneHalf: [minX, maxX] in normalised x for this player's side of the frame
      const cx = (lm[23].nx + lm[24].nx) / 2;
      if (cx < laneHalf[0]) return { ok: false, msg: 'Move a little to your right' };
      if (cx > laneHalf[1]) return { ok: false, msg: 'Move a little to your left' };
    }
    return { ok: true, msg: 'Looking good — stand tall' };
  }

  // standing straight, arms at sides: learn scale, floor line and centre
  captureStand() {
    const b = this.buf.slice(-20).filter(s => s.ok); if (b.length < 5) return false;
    const avg = k => b.reduce((s, x) => s + x[k], 0) / b.length;
    const ankleY = avg('ankleY'), headY = avg('headY');
    const headH = BODY.ankleH + BODY.sh + BODY.th + BODY.torso + BODY.neck; // template head height when standing
    this.calib = { floorY: ankleY, k: (headH - BODY.ankleH) / Math.max(0.1, ankleY - headY), cx: avg('hipX') };
    return true;
  }

  toStage(P) {
    const c = this.calib, o = {};
    const m = p => ({ x: (p.x - c.cx) * c.k, y: (c.floorY - p.y) * c.k + BODY.ankleH });
    for (const k in P) o[k] = m(P[k]);
    o.hip = { x: (o.lH.x + o.rH.x) / 2, y: (o.lH.y + o.rH.y) / 2 };
    o.sc = { x: (o.lS.x + o.rS.x) / 2, y: (o.lS.y + o.rS.y) / 2 };
    return o;
  }
  handsUp() { const j = this.joints; return !!j && this.present && j.lW.y > j.head.y && j.rW.y > j.head.y; }
  armsDown() { const lm = this.raw; return !!lm && lm[15].y > lm[11].y + 0.08 && lm[16].y > lm[12].y + 0.08; }
}

// Splits detected people into player slots by horizontal position (left person = player 1 in duo).
export class Players {
  constructor() { this.list = [new Player(0), new Player(1)]; this.n = 1; }
  update(frame) {
    const t = frame.t / 1000;
    const people = frame.people.slice().sort((a, b) => ((a[23].x + a[24].x) - (b[23].x + b[24].x)));
    if (this.n === 1) {
      // solo: the most central / largest person
      const best = people.sort((a, b) => (Math.abs(a[0].nx - 0.5) - Math.abs(b[0].nx - 0.5)))[0] || null;
      this.list[0].update(best, t, null);
    } else {
      let [a, b] = people;
      if (people.length === 1) { const cx = (a[23].nx + a[24].nx) / 2; if (cx > 0.5) { b = a; a = null; } }
      this.list[0].update(a || null, t, [0.12, 0.45]);
      this.list[1].update(b || null, t, [0.55, 0.88]);
    }
  }
  get active() { return this.list.slice(0, this.n); }
}
