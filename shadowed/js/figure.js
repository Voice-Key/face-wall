// The shadow puppet: a body shape that can be posed from your tracked joints or from a scripted move.
// Units are screen pixels. T = torso length (mid-shoulder to mid-hip) and every size is a share of it.
// Limb angles are radians measured from straight down, positive toward screen right.
// "l" keys are always the limb on the screen's left side, so blending two figures never crosses limbs.

export const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
export const ramp = x => clamp(x, 0, 1);
export const smooth = x => { x = ramp(x); return x * x * (3 - 2 * x); };
export const lerp = (a, b, k) => a + (b - a) * k;
export const seg = (t, a, b) => smooth((t - a) / (b - a)); // eases 0 -> 1 while t goes a -> b

export const KEYS = ['head', 'N', 'M', 'lS', 'rS', 'lE', 'rE', 'lW', 'rW', 'lP', 'rP', 'lH', 'rH', 'lK', 'rK', 'lA', 'rA', 'lF', 'rF'];
export const LEN = { ua: 0.62, fa: 0.55, th: 0.95, sh: 0.9, neck: 0.42, hand: 0.09 };

// Standing still, arms relaxed. x/y move the hips (in T), lean tilts the torso, pf = profile (0 facing, 1 side-on),
// f = which way a side-on body faces (+1 right, -1 left), tilt = extra head tilt.
export const REST = Object.freeze({ x: 0, y: 0, lean: 0, tilt: 0, pf: 0, f: 1,
  la: Object.freeze([-0.1, -0.05]), ra: Object.freeze([0.1, 0.05]), ll: Object.freeze([-0.05, -0.03]), rl: Object.freeze([0.05, 0.03]) });

export function spec(over = {}) {
  return { x: 0, y: 0, lean: 0, tilt: 0, pf: 0, f: 1, la: [...REST.la], ra: [...REST.ra], ll: [...REST.ll], rl: [...REST.rl], ...over };
}

export function mixSpec(a, b, k) {
  const o = {};
  for (const key of Object.keys(a)) {
    const va = a[key], vb = b[key] ?? va;
    o[key] = Array.isArray(va) ? va.map((v, i) => lerp(v, vb[i], k)) : typeof va === 'number' ? lerp(va, vb, k) : va;
  }
  for (const key of Object.keys(b)) if (!(key in o)) o[key] = b[key];
  return o;
}

const pt = (x, y) => ({ x, y });
const add = (p, q, k = 1) => pt(p.x + q.x * k, p.y + q.y * k);
const sub = (p, q) => pt(p.x - q.x, p.y - q.y);
const mid = (p, q) => pt((p.x + q.x) / 2, (p.y + q.y) / 2);
const len = p => Math.hypot(p.x, p.y);
const norm = (p, fb = pt(1, 0)) => { const l = len(p); return l > 1e-6 ? pt(p.x / l, p.y / l) : fb; };
const dir = a => pt(Math.sin(a), Math.cos(a));

// Forward kinematics: a scripted pose standing with its hips at R, torso length T.
export function poseFigure(s, R, T) {
  const P = {}, lean = s.lean || 0, pf = clamp(s.pf || 0, 0, 1);
  const up = pt(Math.sin(lean), -Math.cos(lean)), ax = pt(Math.cos(lean), Math.sin(lean));
  const M = pt(R.x + (s.x || 0) * T, R.y + (s.y || 0) * T), N = add(M, up, T);
  const sw = lerp(0.38, 0.09, pf) * T, hw = lerp(0.2, 0.08, pf) * T;
  P.M = M; P.N = N;
  P.lS = add(N, ax, -sw); P.rS = add(N, ax, sw);
  P.lH = add(M, ax, -hw); P.rH = add(M, ax, hw);
  const ht = lean + (s.tilt || 0);
  P.head = add(N, pt(Math.sin(ht), -Math.cos(ht)), LEN.neck * T);
  const limb = (S, a, L1, L2) => { const E = add(S, dir(a[0]), L1 * T); return [E, add(E, dir(a[1]), L2 * T)]; };
  [P.lE, P.lW] = limb(P.lS, s.la, LEN.ua, LEN.fa); P.lP = add(P.lW, dir(s.la[1]), LEN.hand * T);
  [P.rE, P.rW] = limb(P.rS, s.ra, LEN.ua, LEN.fa); P.rP = add(P.rW, dir(s.ra[1]), LEN.hand * T);
  [P.lK, P.lA] = limb(P.lH, s.ll, LEN.th, LEN.sh);
  [P.rK, P.rA] = limb(P.rH, s.rl, LEN.th, LEN.sh);
  const f = s.f >= 0 ? 1 : -1;
  P.lF = add(P.lA, pt(lerp(-0.1, f * 0.2, pf), lerp(0.07, 0.05, pf)), T);
  P.rF = add(P.rA, pt(lerp(0.1, f * 0.2, pf), lerp(0.07, 0.05, pf)), T);
  return { P, T, pf, f, lean };
}

// MediaPipe pose landmark ids
const SIDE_A = { S: 11, E: 13, W: 15, I: 19, H: 23, K: 25, A: 27, F: 31 };
const SIDE_B = { S: 12, E: 14, W: 16, I: 20, H: 24, K: 26, A: 28, F: 32 };

// Your tracked body as a figure. lm: 33 landmarks {x, y, v} in camera 0..1, map(u, v) -> screen point.
// Joints the camera isn't sure about are filled in from a relaxed pose so the shape stays whole.
export function figureFromLandmarks(lm, map, minV = 0.3) {
  if (!lm) return null;
  const ok = i => lm[i] && lm[i].v >= minV;
  if (!ok(11) || !ok(12) || !ok(23) || !ok(24)) return null;
  const q = i => map(lm[i].x, lm[i].y);
  const sA = q(11), sB = q(12), hA = q(23), hB = q(24);
  const armL = sA.x <= sB.x ? SIDE_A : SIDE_B, armR = armL === SIDE_A ? SIDE_B : SIDE_A;
  const legL = hA.x <= hB.x ? SIDE_A : SIDE_B, legR = legL === SIDE_A ? SIDE_B : SIDE_A;
  const N = mid(sA, sB), M = mid(hA, hB), T = len(sub(N, M));
  if (!(T > 3)) return null;
  const lean = Math.atan2(N.x - M.x, M.y - N.y);
  const pf = clamp(1 - len(sub(sA, sB)) / (0.76 * T), 0, 1);
  const rest = poseFigure(spec({ lean, pf }), M, T).P;
  const P = { M, N, lS: q(armL.S), rS: q(armR.S), lH: q(legL.H), rH: q(legR.H) };
  // a joint the camera lost hangs off its parent the way it would in the relaxed pose
  const arm = (side, s) => {
    const S = P[s + 'S'];
    const E = ok(side.E) ? q(side.E) : add(S, sub(rest[s + 'E'], rest[s + 'S']));
    const W = ok(side.W) ? q(side.W) : add(E, sub(rest[s + 'W'], rest[s + 'E']));
    const hd = ok(side.I) ? norm(sub(q(side.I), W), norm(sub(W, E), dir(0))) : norm(sub(W, E), dir(0));
    P[s + 'E'] = E; P[s + 'W'] = W; P[s + 'P'] = add(W, hd, LEN.hand * T);
  };
  const leg = (side, s) => {
    const H = P[s + 'H'];
    const K = ok(side.K) ? q(side.K) : add(H, sub(rest[s + 'K'], rest[s + 'H']));
    const A = ok(side.A) ? q(side.A) : add(K, sub(rest[s + 'A'], rest[s + 'K']));
    const F = ok(side.F) ? q(side.F) : add(A, sub(rest[s + 'F'], rest[s + 'A']));
    P[s + 'K'] = K; P[s + 'A'] = A; P[s + 'F'] = F;
  };
  arm(armL, 'l'); arm(armR, 'r'); leg(legL, 'l'); leg(legR, 'r');
  if (ok(7) && ok(8)) P.head = add(mid(q(7), q(8)), pt(Math.sin(lean), -Math.cos(lean)), 0.03 * T);
  else if (ok(0)) P.head = add(q(0), pt(Math.sin(lean), -Math.cos(lean)), 0.07 * T);
  else P.head = rest.head;
  const fwd = ok(0) && (ok(7) || ok(8)) ? Math.sign(q(0).x - (ok(7) ? q(7) : q(8)).x) || 1 : 1;
  return { P, T, pf, f: fwd, lean };
}

export function lerpFigure(A, B, k) {
  if (k <= 0) return A; if (k >= 1) return B;
  const P = {};
  for (const key of KEYS) { const a = A.P[key], b = B.P[key]; P[key] = a && b ? pt(lerp(a.x, b.x, k), lerp(a.y, b.y, k)) : (a || b); }
  return { P, T: lerp(A.T, B.T, k), pf: lerp(A.pf || 0, B.pf || 0, k), f: k < 0.5 ? A.f : B.f, lean: lerp(A.lean || 0, B.lean || 0, k) };
}

// Fills the figure with the context's current fill colour. bulk widens limbs to match baggy clothes or hair.
export function drawFigure(ctx, F, bulk = 1) {
  const { P, T } = F; if (!P || !(T > 1)) return;
  const pf = clamp(F.pf || 0, 0, 1), b = clamp(bulk, 0.75, 1.7), hb = 1 + (b - 1) * 0.5;
  const dot = (p, r) => { ctx.beginPath(); ctx.arc(p.x, p.y, Math.max(0.4, r), 0, Math.PI * 2); ctx.fill(); };
  const cap = (p1, r1, p2, r2) => {
    dot(p1, r1); dot(p2, r2);
    const dx = p2.x - p1.x, dy = p2.y - p1.y, L = Math.hypot(dx, dy); if (L < 0.01) return;
    const nx = -dy / L, ny = dx / L;
    ctx.beginPath(); ctx.moveTo(p1.x + nx * r1, p1.y + ny * r1); ctx.lineTo(p2.x + nx * r2, p2.y + ny * r2);
    ctx.lineTo(p2.x - nx * r2, p2.y - ny * r2); ctx.lineTo(p1.x - nx * r1, p1.y - ny * r1); ctx.closePath(); ctx.fill();
  };
  const td = norm(sub(P.N, P.M), pt(0, -1)), perp = pt(-td.y, td.x);
  const a = len(sub(P.rS, P.lS)) > 0.05 * T ? norm(sub(P.rS, P.lS)) : perp;
  const c = len(sub(P.rH, P.lH)) > 0.05 * T ? norm(sub(P.rH, P.lH)) : perp;
  // torso outline: neck, shoulders, armpits, waist, hips, crotch, then back up the other side, smoothed
  const B = T * b, C = add(P.N, sub(P.M, P.N), 0.62), am = norm(add(a, c), perp);
  const at = (base, axis, off, dy) => pt(base.x + axis.x * off + td.x * dy * T, base.y + axis.y * off + td.y * dy * T);
  const side = sg => {
    const S = sg > 0 ? P.rS : P.lS, H = sg > 0 ? P.rH : P.lH, o = (f, p) => lerp(f, p, pf) * B * sg;
    return [at(S, a, o(0.03, 0.15), 0.07), at(S, a, o(0.14, 0.21), -0.05), at(S, a, o(0.08, 0.2), -0.3),
      at(C, am, o(0.26, 0.19), 0), at(H, c, o(0.15, 0.18), 0.02), at(H, c, o(0.08, 0.13), -0.16)];
  };
  const pts = [at(P.N, a, lerp(0.09, 0.1, pf) * B, 0.13), ...side(1), at(P.M, c, 0, -0.13), ...side(-1).reverse(), at(P.N, a, -lerp(0.09, 0.1, pf) * B, 0.13)];
  ctx.beginPath();
  const n = pts.length, m0 = mid(pts[n - 1], pts[0]);
  ctx.moveTo(m0.x, m0.y);
  for (let i = 0; i < n; i++) { const p = pts[i], q = mid(p, pts[(i + 1) % n]); ctx.quadraticCurveTo(p.x, p.y, q.x, q.y); }
  ctx.closePath(); ctx.fill();
  cap(P.N, 0.1 * B, P.head, 0.09 * B);
  const hr = Math.atan2(P.head.x - P.N.x, P.N.y - P.head.y);
  ctx.beginPath(); ctx.ellipse(P.head.x, P.head.y, 0.21 * T * hb, 0.26 * T * hb, hr, 0, Math.PI * 2); ctx.fill();
  if (pf > 0.55) { // side-on: a nose so the head reads as a face in profile
    const f = F.f >= 0 ? 1 : -1, k = (pf - 0.55) / 0.45, ca = Math.cos(hr), sa = Math.sin(hr);
    const loc = (x, y) => pt(P.head.x + (x * ca - y * sa) * T, P.head.y + (x * sa + y * ca) * T);
    const n1 = loc(f * 0.17 * hb, -0.06), n2 = loc(f * (0.17 + 0.09 * k) * hb, 0.03), n3 = loc(f * 0.16 * hb, 0.08);
    ctx.beginPath(); ctx.moveTo(n1.x, n1.y); ctx.lineTo(n2.x, n2.y); ctx.lineTo(n3.x, n3.y); ctx.closePath(); ctx.fill();
  }
  for (const s of ['l', 'r']) {
    cap(P[s + 'S'], 0.11 * B, P[s + 'E'], 0.085 * B);
    cap(P[s + 'E'], 0.085 * B, P[s + 'W'], 0.062 * B);
    cap(P[s + 'W'], 0.062 * B, P[s + 'P'], 0.088 * B);
    cap(P[s + 'H'], 0.16 * B, P[s + 'K'], 0.105 * B);
    cap(P[s + 'K'], 0.105 * B, P[s + 'A'], 0.068 * B);
    cap(P[s + 'A'], 0.065 * B, P[s + 'F'], 0.05 * B);
  }
}

// How wide the drawn figure is across the torso at height k (0 = shoulders, 1 = hips), in pixels.
export function figureTorsoWidth(F, k = 0.5, bulk = 1) {
  const { P, T } = F, pf = clamp(F.pf || 0, 0, 1), B = T * bulk;
  const pit = len(sub(P.rS, P.lS)) + 2 * lerp(0.08, 0.2, pf) * B, waist = 2 * lerp(0.26, 0.19, pf) * B, hip = len(sub(P.rH, P.lH)) + 2 * lerp(0.15, 0.18, pf) * B;
  return k < 0.62 ? lerp(pit, waist, smooth(k / 0.62)) : lerp(waist, hip, (k - 0.62) / 0.38);
}

// Length of the run of "body" pixels through column x0 of one mask row (alpha 0..255).
export function runWidth(row, x0, thr = 128) {
  const n = row.length; x0 = clamp(Math.round(x0), 0, n - 1);
  if (row[x0] < thr) { // nudge to the nearest body pixel within a few px
    let found = -1;
    for (let d = 1; d < 6 && found < 0; d++) { if (x0 - d >= 0 && row[x0 - d] >= thr) found = x0 - d; else if (x0 + d < n && row[x0 + d] >= thr) found = x0 + d; }
    if (found < 0) return 0; x0 = found;
  }
  let a = x0, b = x0;
  while (a > 0 && row[a - 1] >= thr) a--;
  while (b < n - 1 && row[b + 1] >= thr) b++;
  return b - a + 1;
}
