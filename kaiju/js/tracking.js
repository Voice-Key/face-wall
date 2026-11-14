// Camera tracking: MediaPipe Pose + Hands, run on the device that owns the camera.
// Produces a mirrored player state (player's left = screen left). The kaiju arms copy the
// player's own shoulder→elbow→wrist pose; depth comes from how foreshortened each arm segment looks.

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
    this.slow = false; this.flip = false; this.lastHands = null; this.ms = 0;
  }
  detect(video, tMs) {
    const t0 = performance.now();
    const p = this.pose.detectForVideo(video, tMs);
    // On slow machines run the hand model every other frame; the arm skeleton still updates every frame.
    this.flip = !this.flip;
    let h = this.lastHands;
    if (!this.slow || this.flip || !h) { h = this.hands.detectForVideo(video, tMs); this.lastHands = h; }
    const ms = performance.now() - t0; this.ms = this.ms * 0.9 + ms * 0.1;
    this.slow = this.ms > 38;
    const asp = (video.videoWidth || 4) / (video.videoHeight || 3);
    const mir = l => l.map(q => ({ x: 1 - q.x, y: q.y, z: q.z, v: q.visibility ?? 1 }));
    const mirW = l => l.map(q => ({ x: -q.x, y: q.y, z: q.z, v: q.visibility ?? 1 }));
    return {
      t: tMs, aspect: asp,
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
const norm3 = (x, y, z) => { const l = Math.hypot(x, y, z) || 1; return { x: x / l, y: y / l, z: z / l }; };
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

const DEF_UPPER = 0.85, DEF_FORE = 0.8;
export const MARCH_UP = 0.3, MARCH_DOWN = 0.14; // knee lift (shoulder widths) that counts as a step / resets it // arm segment lengths in shoulder widths, before calibration

function newSide() {
  const F = () => new OneEuro(1.4, 0.7);
  return {
    tracked: false, fromHand: false, mode: 'lost', xr: 0, yr: -2, curls: [0, 0, 0, 0, 0],
    shape: 'open', pendShape: 'open', pendT: 0, roll: 0, lastHandT: -9, lastArmT: -9,
    u3: { x: 0, y: -1, z: 0 }, f3: { x: 0, y: -1, z: 0 }, Lu: DEF_UPPER, Lf: DEF_FORE, zu: 0, zf: 0,
    f: { ux: F(), uy: F(), fx: F(), fy: F(), x: new OneEuro(1.0, 0.6), y: new OneEuro(1.0, 0.6), roll: new OneEuro(1.2, 0.3) }
  };
}

export class Body {
  constructor() {
    this.calib = null;
    this.hands = { L: newSide(), R: newSide() };
    this.buf = [];
    this.st = { present: false, framing: { ok: false, msg: 'Step in front of the camera' }, sc: { x: .5, y: .5 }, sw: .25, aspect: 4 / 3, yaw: 0, pitch: 0, yawC: 0, pitchC: 0 };
    this.swS = null;
    this.raw = null;
  }
  resetFilters() { for (const s of ['L', 'R']) Object.values(this.hands[s].f).forEach(f => f.reset()); }

  update(frame) {
    this.raw = frame;
    const t = frame.t / 1000, st = this.st, asp = frame.aspect || 4 / 3;
    st.aspect = asp;
    // geometry uses square units: x scaled by the video aspect so horizontal and vertical distances match
    const sq = l => l.map(q => ({ x: q.x * asp, y: q.y, z: q.z, v: q.v }));
    const P = frame.pose ? { lm: sq(frame.pose.lm), w: frame.pose.w, raw: frame.pose.lm } : null;
    const hands = frame.hands.map(h => {
      const lm = sq(h.lm), c = { x: 0, y: 0 };
      [0, 5, 9, 13, 17].forEach(i => { c.x += lm[i].x / 5; c.y += lm[i].y / 5; });
      return { lm, w: h.w, c };
    });
    st.present = !!P && P.lm[11].v > 0.4 && P.lm[12].v > 0.4;
    if (P) {
      const lm = P.lm, ls = lm[11], rs = lm[12];
      const sw = d2(ls, rs);
      this.swS = this.swS == null ? sw : this.swS + (sw - this.swS) * 0.15;
      st.sw = this.swS; st.sc = { x: (ls.x + rs.x) / 2, y: (ls.y + rs.y) / 2 };
      const nose = lm[0], eL = lm[7], eR = lm[8];
      const em = { x: (eL.x + eR.x) / 2, y: (eL.y + eR.y) / 2 }, ed = Math.max(0.02, Math.abs(eR.x - eL.x));
      st.yaw = Math.atan2((nose.x - em.x) / ed, 0.5) * 180 / Math.PI; // ~degrees of head turn (left = negative)
      st.headOK = nose.v > 0.6 && eL.v > 0.5 && eR.v > 0.5;
      st.pitch = (em.y - nose.y) / this.swS * 100;
      st.yawC = st.yaw - (this.calib?.yaw0 ?? 0);
      st.pitchC = st.pitch - (this.calib?.pitch0 ?? 0);
      st.framing = this.framing(P.raw, sw / asp, { x: st.sc.x / asp, y: st.sc.y });
    } else st.framing = { ok: false, msg: 'Step in front of the camera' };

    // which detected hand belongs to which arm (only used for hand shape and wrist roll)
    const asg = { L: null, R: null };
    if (hands.length) {
      const wL = P && P.lm[15].v > 0.3 ? P.lm[15] : null, wR = P && P.lm[16].v > 0.3 ? P.lm[16] : null;
      const dist = (h, w) => w ? d2(h.c, w) : 9;
      if (hands.length >= 2) {
        const [a, b] = hands;
        if (!wL && !wR) { const [l, r] = a.c.x < b.c.x ? [a, b] : [b, a]; asg.L = l; asg.R = r; }
        else if (dist(a, wL) + dist(b, wR) <= dist(a, wR) + dist(b, wL)) { asg.L = a; asg.R = b; } else { asg.L = b; asg.R = a; }
      } else {
        const h = hands[0], dl = dist(h, wL), dr = dist(h, wR);
        if (dl === 9 && dr === 9) asg[h.c.x < st.sc.x ? 'L' : 'R'] = h; else asg[dl < dr ? 'L' : 'R'] = h;
      }
      // a hand far from its pose wrist is probably mis-assigned or a false detection: ignore it
      for (const s of ['L', 'R']) { const w = s === 'L' ? wL : wR; if (asg[s] && w && d2(asg[s].c, w) > 0.9 * (this.swS || 0.3)) asg[s] = null; }
    }
    for (const side of ['L', 'R']) this.updateSide(side, asg[side], P, t);
    this.updateMarch(P, t);
    this.buf.push(this.snapshot(P)); if (this.buf.length > 30) this.buf.shift();
  }

  updateSide(side, hand, P, t) {
    const S = this.hands[side], st = this.st, F = S.f;
    const si = side === 'L' ? { s: 11, e: 13, w: 15 } : { s: 12, e: 14, w: 16 };
    if (hand) { S.fromHand = true; S.lastHandT = t; } else S.fromHand = false;
    if (!P || !st.present) { S.tracked = false; S.mode = 'lost'; return; }
    const sw = this.swS || 0.25, lm = P.lm;
    const sh = lm[si.s], el = lm[si.e], pw = lm[si.w];
    const wr = hand ? hand.lm[0] : pw;               // the hand model's wrist is more precise when it has one
    const wristOK = hand || pw.v > 0.45, elbowOK = el.v > 0.4;

    // ---- arm skeleton (drives the kaiju arm) ----
    if (wristOK) {
      let ux, uy, fx, fy;
      if (elbowOK) { ux = (el.x - sh.x) / sw; uy = (sh.y - el.y) / sw; fx = (wr.x - el.x) / sw; fy = (el.y - wr.y) / sw; S.mode = 'arm'; }
      else { // elbow out of frame: treat the arm as straight from shoulder to wrist
        const ax = (wr.x - sh.x) / sw, ay = (sh.y - wr.y) / sw, k = S.Lu / (S.Lu + S.Lf);
        ux = ax * k; uy = ay * k; fx = ax * (1 - k); fy = ay * (1 - k); S.mode = 'straight';
      }
      ux = F.ux.filter(ux, t); uy = F.uy.filter(uy, t); fx = F.fx.filter(fx, t); fy = F.fy.filter(fy, t);
      const lu = Math.hypot(ux, uy), lf = Math.hypot(fx, fy);
      // a segment can never look longer than it really is: grow the stored length if it does
      // (slowly, and capped, so perspective or noise can't inflate it)
      const capU = (S.Lu0 ?? DEF_UPPER) * 1.25, capF = (S.Lf0 ?? DEF_FORE) * 1.25;
      if (lu > S.Lu) S.Lu = Math.min(capU, S.Lu + (lu - S.Lu) * 0.04);
      if (lf > S.Lf) S.Lf = Math.min(capF, S.Lf + (lf - S.Lf) * 0.04);
      // the shorter it looks, the more it points at the camera (= into the city).
      // Within 6% of full length counts as flat, so arms held sideways don't wobble in and out.
      const depth = (l, L) => { const q = Math.min(1, l / (L * 0.94)); return Math.sqrt(1 - q * q) * L; };
      S.zu = depth(lu, S.Lu); S.zf = depth(lf, S.Lf);
      S.u3 = norm3(ux, uy, -S.zu); S.f3 = norm3(fx, fy, -S.zf);
      S.tracked = true; S.lastArmT = t;
    } else { S.tracked = false; S.mode = 'lost'; }

    // ---- palm position (used for setup checks and the preview) ----
    const c = hand ? hand.c : (wristOK ? wr : null);
    if (c) { S.xr = F.x.filter((c.x - st.sc.x) / sw, t); S.yr = F.y.filter((st.sc.y - c.y) / sw, t); }

    // ---- hand shape and wrist roll ----
    if (hand) {
      S.curls = curls(hand.w);
      const shape = classify(S.curls);
      if (shape !== S.pendShape) { S.pendShape = shape; S.pendT = t; }
      if (t - S.pendT >= 0.05 || shape === S.shape) S.shape = S.pendShape;
      const a = hand.lm[5], b = hand.lm[17];
      const roll = side === 'L' ? Math.atan2(a.y - b.y, a.x - b.x) : Math.atan2(b.y - a.y, b.x - a.x);
      S.roll = F.roll.filter(clamp(roll, -1.6, 1.6), t);
    } else if (t - S.lastHandT > 0.7) { S.shape = 'other'; S.curls = S.curls.map(v => v + (0.3 - v) * 0.2); }
  }

  // Marching in place: alternating knee lifts. A step fires when a knee rises past the threshold.
  updateMarch(P, t) {
    const M = this.march ??= { steps: 0, lastStepT: -9, lastSide: null, up: { L: false, R: false }, lift: { L: 0, R: 0 }, base: { L: null, R: null }, knees: false };
    const lm = P?.lm;
    const vis = lm && [23, 24, 25, 26].every(i => lm[i].v > 0.5);
    M.knees = !!vis && this.st.present;
    if (!M.knees) { M.up.L = M.up.R = false; return; }
    const sw = this.swS || 0.25;
    for (const [s, hi, ki] of [['L', 23, 25], ['R', 24, 26]]) {
      const rel = (lm[hi].y - lm[ki].y) / sw;          // ~ -1.3 standing; rises toward 0 as the knee lifts
      if (M.base[s] == null) M.base[s] = rel;
      if (!M.up[s] && rel < M.base[s] + 0.08) M.base[s] += (rel - M.base[s]) * 0.02; // drift with stance while standing
      const lift = M.lift[s] = rel - M.base[s];
      if (!M.up[s] && lift > MARCH_UP) {
        M.up[s] = true;
        if (M.lastSide !== s || t - M.lastStepT > 0.9) { M.steps++; M.lastStepT = t; M.lastSide = s; }
      } else if (M.up[s] && lift < MARCH_DOWN) M.up[s] = false;
    }
  }

  // "Point both arms at the screen": both arms straight and held forward (whatever direction the camera sees as forward)
  armsForward() {
    const L = this.hands.L, R = this.hands.R;
    if (!L.tracked || !R.tracked) return null;
    const dir = a => { const x = a.u3.x + a.f3.x, y = a.u3.y + a.f3.y, z = a.u3.z + a.f3.z; return norm3(x, y, z); };
    const straight = a => a.u3.x * a.f3.x + a.u3.y * a.f3.y + a.u3.z * a.f3.z > 0.82;
    const dl = dir(L), dr = dir(R);
    if (!straight(L) || !straight(R)) return null;
    if (dl.y < -0.7 || dr.y < -0.7 || Math.abs(dl.x) > 0.65 || Math.abs(dr.x) > 0.65) return null;
    if (dl.x * dr.x + dl.y * dr.y + dl.z * dr.z < 0.8) return null; // both arms roughly parallel
    return norm3(dl.x + dr.x, dl.y + dr.y, dl.z + dr.z);
  }

  framing(lm, sw, sc) { // normalised (unsquared) coordinates
    if (lm[0].v < 0.5) return { ok: false, msg: 'Step in front of the camera' };
    if (lm[11].v < 0.5 || lm[12].v < 0.5) return { ok: false, msg: 'Bring your shoulders into view' };
    if (sw > 0.36) return { ok: false, msg: 'Move back a little' };
    if (sw < 0.12) return { ok: false, msg: 'Move a little closer' };
    if (sc.x < 0.32) return { ok: false, msg: 'Move a little to your right' };
    if (sc.x > 0.68) return { ok: false, msg: 'Move a little to your left' };
    if (lm[0].y < 0.15) return { ok: false, msg: 'Step back or tilt the camera down a little' };
    if (sc.y > 0.62) return { ok: false, msg: 'Tilt the camera up — we need room to see your elbows' };
    return { ok: true, msg: 'Looking good — hold still' };
  }

  snapshot(P) {
    if (!P) return null;
    const lm = P.lm, sw = this.swS || 0.25;
    const ok = (...i) => i.every(k => lm[k].v > 0.5);
    return {
      sw, yaw: this.st.yaw, pitch: this.st.pitch,
      upL: ok(11, 13) ? d2(lm[11], lm[13]) / sw : null, foL: ok(13, 15) ? d2(lm[13], lm[15]) / sw : null,
      upR: ok(12, 14) ? d2(lm[12], lm[14]) / sw : null, foR: ok(14, 16) ? d2(lm[14], lm[16]) / sw : null
    };
  }
  avg(key, n = 20) {
    const v = this.buf.slice(-n).filter(s => s && s[key] != null).map(s => s[key]);
    return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
  }

  // Arms relaxed (hanging straight, side-on to the camera): true arm segment lengths and neutral head angle.
  captureRelax() {
    this.calib = { sw: this.avg('sw'), yaw0: this.avg('yaw'), pitch0: this.avg('pitch'), aim: null };
    if (this.march) this.march.base = { L: null, R: null };
    for (const [s, up, fo] of [['L', 'upL', 'foL'], ['R', 'upR', 'foR']]) {
      const H = this.hands[s];
      H.Lu = H.Lu0 = clamp(this.avg(up) ?? DEF_UPPER, 0.5, 1.4); H.Lf = H.Lf0 = clamp(this.avg(fo) ?? DEF_FORE, 0.5, 1.4);
    }
  }
  captureRaise() { this.resetFilters(); }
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
