// Camera tracking: MediaPipe Pose + Hands, run on the device that owns the camera.
// Produces a mirrored "player state" (player's left hand = screen left) in shoulder-width units.

const VER = '0.10.14';
const BASE = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VER}`;
const MODELS = {
  pose: 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task',
  hand: 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task'
};

export class Tracker {
  async init(onStatus) {
    onStatus?.('Loading tracking library…');
    const V = await import(`${BASE}/vision_bundle.mjs`);
    const files = await V.FilesetResolver.forVisionTasks(`${BASE}/wasm`);
    const make = async (Cls, opts) => {
      try { return await Cls.createFromOptions(files, { ...opts, baseOptions: { ...opts.baseOptions, delegate: 'GPU' } }); }
      catch (e) { return await Cls.createFromOptions(files, { ...opts, baseOptions: { ...opts.baseOptions, delegate: 'CPU' } }); }
    };
    onStatus?.('Loading body tracker…');
    this.pose = await make(V.PoseLandmarker, {
      baseOptions: { modelAssetPath: MODELS.pose }, runningMode: 'VIDEO', numPoses: 1,
      minPoseDetectionConfidence: 0.5, minPosePresenceConfidence: 0.5, minTrackingConfidence: 0.5
    });
    onStatus?.('Loading hand tracker…');
    this.hands = await make(V.HandLandmarker, {
      baseOptions: { modelAssetPath: MODELS.hand }, runningMode: 'VIDEO', numHands: 2,
      minHandDetectionConfidence: 0.45, minHandPresenceConfidence: 0.45, minTrackingConfidence: 0.45
    });
  }
  detect(video, tMs) {
    const p = this.pose.detectForVideo(video, tMs);
    const h = this.hands.detectForVideo(video, tMs);
    const mir = l => l.map(q => ({ x: 1 - q.x, y: q.y, z: q.z, v: q.visibility ?? 1 }));
    const mirW = l => l.map(q => ({ x: -q.x, y: q.y, z: q.z, v: q.visibility ?? 1 }));
    return {
      t: tMs,
      pose: p.landmarks?.[0] ? { lm: mir(p.landmarks[0]), w: mirW(p.worldLandmarks[0]) } : null,
      hands: (h.landmarks || []).map((lm, i) => ({ lm: mir(lm), w: mirW(h.worldLandmarks[i]) }))
    };
  }
}

class OneEuro {
  constructor(minCut = 1.0, beta = 0.5, dCut = 1.0) { Object.assign(this, { minCut, beta, dCut }); this.reset(); }
  reset() { this.t = null; this.x = 0; this.dx = 0; }
  static a(dt, cut) { const tau = 1 / (2 * Math.PI * cut); return 1 / (1 + tau / dt); }
  filter(x, t) {
    if (this.t === null) { this.t = t; this.x = x; this.dx = 0; return x; }
    const dt = Math.max(1e-3, t - this.t);
    const dx = (x - this.x) / dt;
    this.dx += OneEuro.a(dt, this.dCut) * (dx - this.dx);
    this.x += OneEuro.a(dt, this.minCut + this.beta * Math.abs(this.dx)) * (x - this.x);
    this.t = t; return this.x;
  }
}

const d2 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const d3 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const FINGERS = [[1, 2, 3, 4], [5, 6, 7, 8], [9, 10, 11, 12], [13, 14, 15, 16], [17, 18, 19, 20]];

function curls(w) {
  return FINGERS.map((f, i) => {
    const len = d3(w[f[0]], w[f[1]]) + d3(w[f[1]], w[f[2]]) + d3(w[f[2]], w[f[3]]);
    const s = d3(w[f[0]], w[f[3]]) / (len || 1);
    return i === 0 ? clamp((0.93 - s) / 0.3, 0, 1) : clamp((0.93 - s) / 0.45, 0, 1);
  });
}
function classify(c) {
  const avg4 = (c[1] + c[2] + c[3] + c[4]) / 4;
  if (c[1] < 0.3 && Math.min(c[2], c[3], c[4]) > 0.5) return 'point';
  if (avg4 > 0.55) return 'fist';
  if (avg4 < 0.32) return 'open';
  return 'other';
}

function newSide() {
  return {
    tracked: false, fromHand: false, xr: 0, yr: -2, r: 0.1, sizeCue: 0, zCue: 0, curls: [0, 0, 0, 0, 0],
    shape: 'open', pendShape: 'open', pendT: 0, roll: 0, lastHandT: -9, palm: 0,
    f: { x: new OneEuro(1.0, 0.6), y: new OneEuro(1.0, 0.6), r: new OneEuro(0.9, 0.9), roll: new OneEuro(1.2, 0.3) }
  };
}

export class Body {
  constructor() {
    this.calib = null;
    this.hands = { L: newSide(), R: newSide() };
    this.buf = [];
    this.st = { present: false, framing: { ok: false, msg: 'Step in front of the camera' }, sc: { x: .5, y: .5 }, sw: .25, yaw: 0, pitch: 0, yawC: 0, pitchC: 0 };
    this.swS = null;
    this.raw = null;
  }
  resetFilters() { for (const s of ['L', 'R']) { const h = this.hands[s]; Object.values(h.f).forEach(f => f.reset()); } }

  update(frame) {
    this.raw = frame;
    const t = frame.t / 1000, st = this.st, P = frame.pose;
    st.present = !!P && P.lm[11].v > 0.4 && P.lm[12].v > 0.4;
    if (P) {
      const lm = P.lm, ls = lm[11], rs = lm[12];
      const sw = d2(ls, rs);
      this.swS = this.swS == null ? sw : this.swS + (sw - this.swS) * 0.15;
      st.sw = this.swS; st.sc = { x: (ls.x + rs.x) / 2, y: (ls.y + rs.y) / 2 };
      const nose = lm[0], eL = lm[7], eR = lm[8];
      const em = { x: (eL.x + eR.x) / 2, y: (eL.y + eR.y) / 2 }, ed = Math.max(0.02, Math.abs(eR.x - eL.x));
      st.yaw = clamp((nose.x - em.x) / ed * 100, -80, 80);
      st.pitch = (em.y - nose.y) / this.swS * 100;
      st.yawC = st.yaw - (this.calib?.yaw0 ?? 0);
      st.pitchC = st.pitch - (this.calib?.pitch0 ?? 0);
      st.framing = this.framing(lm, sw, st.sc);
    } else st.framing = { ok: false, msg: 'Step in front of the camera' };

    // --- assign detected hands to the player's left/right using pose wrists ---
    const hands = frame.hands.map(h => {
      const ids = [0, 5, 9, 13, 17];
      const c = { x: 0, y: 0 }; ids.forEach(i => { c.x += h.lm[i].x / 5; c.y += h.lm[i].y / 5; });
      return { ...h, c };
    });
    const asg = { L: null, R: null };
    if (hands.length) {
      const wL = P && P.lm[15].v > 0.3 ? P.lm[15] : null, wR = P && P.lm[16].v > 0.3 ? P.lm[16] : null;
      const dist = (h, w) => w ? d2(h.c, w) : 9;
      if (hands.length >= 2) {
        const [a, b] = hands;
        const costA = dist(a, wL) + dist(b, wR), costB = dist(a, wR) + dist(b, wL);
        if (!wL && !wR) { const [l, r] = a.c.x < b.c.x ? [a, b] : [b, a]; asg.L = l; asg.R = r; }
        else if (costA <= costB) { asg.L = a; asg.R = b; } else { asg.L = b; asg.R = a; }
      } else {
        const h = hands[0], dl = dist(h, wL), dr = dist(h, wR);
        if (dl === 9 && dr === 9) asg[h.c.x < st.sc.x ? 'L' : 'R'] = h; else asg[dl < dr ? 'L' : 'R'] = h;
      }
    }

    for (const side of ['L', 'R']) this.updateSide(side, asg[side], P, t);
    this.buf.push(this.snapshot(P)); if (this.buf.length > 30) this.buf.shift();
  }

  updateSide(side, hand, P, t) {
    const S = this.hands[side], st = this.st;
    const si = side === 'L' ? { s: 11, e: 13, w: 15 } : { s: 12, e: 14, w: 16 };
    const wrist = P ? P.lm[si.w] : null;
    let c = null;
    if (hand) { c = hand.c; S.fromHand = true; S.lastHandT = t; }
    else if (wrist && wrist.v > 0.6 && t - S.lastHandT < 0.7) {
      const el = P.lm[si.e]; c = { x: wrist.x + (wrist.x - el.x) * 0.25, y: wrist.y + (wrist.y - el.y) * 0.25 }; S.fromHand = false;
    }
    if (!c || !st.present) { S.tracked = false; return; }
    S.tracked = true;
    const sw = this.swS || 0.25;
    const xr = (c.x - st.sc.x) / sw, yr = (st.sc.y - c.y) / sw;

    // depth cues: apparent palm size and pose world depth of the wrist relative to the shoulder
    let size = null, zc = null;
    if (hand) { S.palm = d2(hand.lm[0], hand.lm[9]) / sw; const p0 = this.calib?.[side]?.p0 ?? 0.36; size = (S.palm / p0 - 1) / 0.55; }
    if (P && this.calib && P.w[si.w].v > 0.5) {
      const zf = (P.w[si.s].z - P.w[si.w].z) / this.calib[side].arm;
      zc = (zf - this.calib[side].zf0) / 0.45;
    }
    S.sizeCue = size ?? S.sizeCue; S.zCue = zc ?? S.zCue;
    let comb;
    if (size != null && zc != null) comb = 0.65 * size + 0.35 * zc;
    else if (size != null) comb = size; else if (zc != null) comb = zc; else comb = (S.r - 0.12) / 0.88;
    const rRaw = clamp(0.12 + 0.88 * comb, 0, 1);

    S.xr = S.f.x.filter(xr, t); S.yr = S.f.y.filter(yr, t); S.r = clamp(S.f.r.filter(rRaw, t), 0, 1);

    if (hand) {
      S.curls = curls(hand.w);
      const shape = classify(S.curls);
      if (shape !== S.pendShape) { S.pendShape = shape; S.pendT = t; }
      if (t - S.pendT >= 0.05 || shape === S.shape) S.shape = S.pendShape;
      const a = hand.lm[5], b = hand.lm[17];
      let roll = Math.atan2(b.y - a.y, b.x - a.x);
      if (side === 'L') roll = Math.atan2(a.y - b.y, a.x - b.x);
      S.roll = S.f.roll.filter(clamp(roll, -1.6, 1.6), t);
    }
  }

  framing(lm, sw, sc) {
    if (lm[0].v < 0.5) return { ok: false, msg: 'Step in front of the camera' };
    if (lm[11].v < 0.5 || lm[12].v < 0.5) return { ok: false, msg: 'Bring your shoulders into view' };
    if (sw > 0.40) return { ok: false, msg: 'Move back a little' };
    if (sw < 0.13) return { ok: false, msg: 'Move a little closer' };
    if (sc.x < 0.32) return { ok: false, msg: 'Move a little to your right' };
    if (sc.x > 0.68) return { ok: false, msg: 'Move a little to your left' };
    if (lm[0].y < 0.17) return { ok: false, msg: 'Step back or tilt the camera down a little' };
    if (sc.y > 0.74) return { ok: false, msg: 'Tilt the camera up a little' };
    return { ok: true, msg: 'Looking good — hold still' };
  }

  snapshot(P) {
    if (!P) return null;
    const w = P.w;
    const arm = (s, e, wr) => d3(w[s], w[e]) + d3(w[e], w[wr]);
    return {
      sw: this.swS, yaw: this.st.yaw, pitch: this.st.pitch,
      armL: arm(11, 13, 15), armR: arm(12, 14, 16),
      zfL: (w[11].z - w[15].z), zfR: (w[12].z - w[16].z),
      palmL: this.hands.L.fromHand ? this.hands.L.palm : null, palmR: this.hands.R.fromHand ? this.hands.R.palm : null
    };
  }
  avg(key, n = 20) {
    const v = this.buf.slice(-n).filter(s => s && s[key] != null).map(s => s[key]);
    return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
  }

  // Arms relaxed: shoulder width, arm lengths, neutral head angle.
  captureRelax() {
    this.calib = {
      sw: this.avg('sw'), yaw0: this.avg('yaw'), pitch0: this.avg('pitch'),
      L: { arm: Math.max(0.3, this.avg('armL') || 0.55), zf0: 0, p0: 0.36 },
      R: { arm: Math.max(0.3, this.avg('armR') || 0.55), zf0: 0, p0: 0.36 }
    };
  }
  // Hands raised comfortably: this pose becomes "reach = low".
  captureRaise() {
    const c = this.calib; if (!c) return;
    c.L.zf0 = (this.avg('zfL') ?? 0) / c.L.arm; c.R.zf0 = (this.avg('zfR') ?? 0) / c.R.arm;
    c.L.p0 = this.avg('palmL') || 0.36; c.R.p0 = this.avg('palmR') || 0.36;
    this.resetFilters();
  }
  // helpers for setup flow
  armsRelaxed() {
    const P = this.raw?.pose; if (!P) return false;
    const y = this.st.sc.y + 0.55 * this.st.sw;
    return P.lm[15].y > y && P.lm[16].y > y;
  }
  handsRaised(min = 0.55) {
    const L = this.hands.L, R = this.hands.R;
    return L.tracked && R.tracked && L.fromHand && R.fromHand && L.yr > min && R.yr > min;
  }
}
