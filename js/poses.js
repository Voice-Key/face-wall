// Pose templates, hole shapes and the "do you fit?" check. Units: metres, x = screen right, y = up, floor at y = 0.
// The same body model is used for the holes and for scoring the player, so a hole is always fair.

export const BODY = {
  shW: 0.42, hipW: 0.26, ua: 0.30, fa: 0.27, hand: 0.09, th: 0.45, sh: 0.44, torso: 0.52, neck: 0.25, ankleH: 0.08,
  r: { arm: 0.075, leg: 0.1, head: 0.13, torso: 0.07 } // body thickness used when scoring a fit
};

const rad = d => d * Math.PI / 180;
// angle in degrees: 0 = straight down, 90 = straight out to that side, 180 = straight up. side: -1 = screen left, +1 = screen right
const dir = (a, side) => ({ x: side * Math.sin(rad(a)), y: -Math.cos(rad(a)) });
const add = (p, d, k) => ({ x: p.x + d.x * k, y: p.y + d.y * k });

// Build a skeleton from limb angles. la/ra = [upper arm, forearm], ll/rl = [thigh, shin]; lean in degrees (+ = toward screen right)
export function skeleton({ la = [8, 8], ra = [8, 8], ll = [3, 0], rl = [3, 0], lean = 0, dx = 0 } = {}) {
  const B = BODY, hip = { x: dx, y: 0 };
  const lH = add(hip, { x: -1, y: 0 }, B.hipW / 2), rH = add(hip, { x: 1, y: 0 }, B.hipW / 2);
  const lK = add(lH, dir(ll[0], -1), B.th), lA = add(lK, dir(ll[1], -1), B.sh);
  const rK = add(rH, dir(rl[0], 1), B.th), rA = add(rK, dir(rl[1], 1), B.sh);
  const lift = B.ankleH - Math.min(lA.y, rA.y); // lowest foot stands on the floor
  for (const p of [hip, lH, rH, lK, lA, rK, rA]) p.y += lift;
  const up = { x: Math.sin(rad(lean)), y: Math.cos(rad(lean)) }, perp = { x: up.y, y: -up.x };
  const sc = add(hip, up, B.torso);
  const lS = add(sc, perp, -B.shW / 2), rS = add(sc, perp, B.shW / 2);
  const lE = add(lS, dir(la[0], -1), B.ua), lW = add(lE, dir(la[1], -1), B.fa);
  const rE = add(rS, dir(ra[0], 1), B.ua), rW = add(rE, dir(ra[1], 1), B.fa);
  const head = add(sc, up, B.neck);
  return { head, sc, lS, rS, lE, rE, lW, rW, hip, lH, rH, lK, rK, lA, rA };
}
export const mirror = j => {
  const m = p => ({ x: -p.x, y: p.y }), o = {};
  const swap = { lS: 'rS', rS: 'lS', lE: 'rE', rE: 'lE', lW: 'rW', rW: 'lW', lH: 'rH', rH: 'lH', lK: 'rK', rK: 'lK', lA: 'rA', rA: 'lA' };
  for (const k in j) o[swap[k] || k] = m(j[k]);
  return o;
};
export const shift = (j, dx) => { const o = {}; for (const k in j) o[k] = { x: j[k].x + dx, y: j[k].y }; return o; };

// Template library. tier 1 = easy → 4 = hard. Each can appear mirrored.
export const POSES = [
  { name: 'Touchdown', tier: 1, s: { la: [172, 175], ra: [172, 175] } },
  { name: 'Airplane', tier: 1, s: { la: [90, 90], ra: [90, 90] } },
  { name: 'Star', tier: 1, s: { la: [130, 130], ra: [130, 130], ll: [20, 20], rl: [20, 20] } },
  { name: 'Victory', tier: 1, s: { la: [145, 150], ra: [145, 150] } },
  { name: 'Muscles', tier: 2, s: { la: [90, 178], ra: [90, 178] } },
  { name: 'Disco', tier: 2, s: { la: [35, 35], ra: [150, 155] } },
  { name: 'Robot', tier: 2, s: { la: [90, 2], ra: [90, 178] } },
  { name: 'Sumo', tier: 2, s: { la: [100, 100], ra: [100, 100], ll: [30, 30], rl: [30, 30] } },
  { name: 'Side Step', tier: 2, s: { la: [168, 172], ra: [168, 172], dx: 0.95 } },
  { name: 'Flamingo', tier: 3, s: { la: [125, 125], ra: [125, 125], rl: [80, 5] } },
  { name: 'Squat', tier: 3, s: { la: [90, 90], ra: [90, 90], ll: [55, -12], rl: [55, -12] } },
  { name: 'Kick', tier: 3, s: { la: [150, 150], ra: [55, 55], rl: [68, 68] } },
  { name: 'Archer', tier: 3, s: { la: [90, 90], ra: [92, 180], ll: [22, 22], rl: [22, 22] } },
  { name: 'Leaning Tower', tier: 4, s: { lean: 20, la: [95, 95], ra: [95, 95], ll: [12, 12], rl: [5, 5] } },
  { name: 'Low Rider', tier: 4, s: { la: [160, 165], ra: [40, 40], ll: [60, -10], rl: [60, -10], dx: -0.7 } },
  { name: 'Leap', tier: 4, s: { la: [160, 165], ra: [60, 60], ll: [28, 28], rl: [70, 95] } },
  { name: 'Crane', tier: 4, s: { lean: -14, la: [150, 160], ra: [30, 180], ll: [4, 0], rl: [95, 10] } },
];

export function bones(j) {
  // [a, b, kind, part, extend] — extend lengthens the bone past b (hands, feet)
  return [
    [j.lS, j.lE, 'arm', 'L arm'], [j.lE, j.lW, 'arm', 'L arm', BODY.hand],
    [j.rS, j.rE, 'arm', 'R arm'], [j.rE, j.rW, 'arm', 'R arm', BODY.hand],
    [j.lH, j.lK, 'leg', 'L leg'], [j.lK, j.lA, 'leg', 'L leg', 0.05],
    [j.rH, j.rK, 'leg', 'R leg'], [j.rK, j.rA, 'leg', 'R leg', 0.05],
    [j.sc, j.head, 'arm', 'head'],
  ];
}
const ext = (a, b, e) => { if (!e) return b; const dx = b.x - a.x, dy = b.y - a.y, l = Math.hypot(dx, dy) || 1; return { x: b.x + dx / l * e, y: b.y + dy / l * e }; };

// Draw the body silhouette grown by `grow` metres. toPx maps metres -> canvas px.
export function traceBody(g, j, grow, toPx, scale) {
  const R = BODY.r;
  g.lineCap = 'round'; g.lineJoin = 'round';
  for (const [a, b, kind, , e] of bones(j)) {
    const A = toPx(a), Bp = toPx(ext(a, b, e));
    g.lineWidth = 2 * (R[kind] + grow) * scale;
    g.beginPath(); g.moveTo(A.x, A.y); g.lineTo(Bp.x, Bp.y); g.stroke();
  }
  // torso quad, grown
  g.lineWidth = 2 * (R.torso + grow) * scale;
  g.beginPath(); [j.lS, j.rS, j.rH, j.lH].map(toPx).forEach((p, i) => i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)); g.closePath(); g.fill(); g.stroke();
  const h = toPx(j.head); g.beginPath(); g.arc(h.x, h.y, (R.head + grow) * scale * 1.25, 0, Math.PI * 2); g.fill();
}

// A hole: a pixel mask (for scoring) plus the joints it was drawn from.
export class Hole {
  constructor(joints, wallW, wallH, margin, res = 50) {
    Object.assign(this, { joints, wallW, wallH, margin, res });
    const W = Math.round(wallW * res), H = Math.round(wallH * res);
    const c = makeCanvas(W, H), g = c.getContext('2d');
    g.fillStyle = g.strokeStyle = '#fff';
    traceBody(g, joints, margin, this.toPx(res), res);
    const data = g.getImageData(0, 0, W, H).data;
    this.mask = new Uint8Array(W * H); for (let i = 0; i < W * H; i++) this.mask[i] = data[i * 4 + 3] > 128 ? 1 : 0;
    this.W = W; this.H = H;
  }
  toPx(scale) { return p => ({ x: (p.x + this.wallW / 2) * scale, y: (this.wallH - p.y) * scale }); }
  inside(x, y) {
    const px = Math.floor((x + this.wallW / 2) * this.res), py = Math.floor((this.wallH - y) * this.res);
    if (px < 0 || py < 0 || px >= this.W) return false;
    if (py >= this.H) return y > -0.3 && this.mask[(this.H - 1) * this.W + px] === 1; // below the floor line: count feet touching the hole's bottom edge
    return this.mask[py * this.W + px] === 1;
  }
}

function makeCanvas(w, h) {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  const c = document.createElement('canvas'); c.width = w; c.height = h; return c;
}

// Points on the surface/inside of the player's body. Returns [{x,y,part}]
export function bodySamples(j, centre = false) {
  const R = BODY.r, pts = [];
  for (const [a, b0, kind, part, e] of bones(j)) {
    const b = ext(a, b0, e), dx = b.x - a.x, dy = b.y - a.y, l = Math.hypot(dx, dy) || 1e-6;
    const nx = -dy / l, ny = dx / l, r = centre ? 0 : R[kind] * 0.9, n = Math.max(3, Math.ceil(l / 0.06));
    for (let i = 0; i <= n; i++) {
      const t = i / n, x = a.x + dx * t, y = a.y + dy * t;
      if (centre) pts.push({ x, y, part, kind }); else pts.push({ x: x + nx * r, y: y + ny * r, part }, { x: x - nx * r, y: y - ny * r, part });
    }
  }
  const q = [j.lS, j.rS, j.rH, j.lH];
  for (let u = 0; u <= 4; u++) for (let v = 0; v <= 4; v++) {
    const a = lerp(q[0], q[1], u / 4), b = lerp(q[3], q[2], u / 4), p = lerp(a, b, v / 4);
    pts.push({ ...p, part: 'body' });
  }
  if (centre) pts.push({ ...j.head, part: 'head', kind: 'head' });
  else for (let k = 0; k < 10; k++) { const t = k / 10 * Math.PI * 2; pts.push({ x: j.head.x + Math.cos(t) * R.head, y: j.head.y + Math.sin(t) * R.head, part: 'head' }); }
  return pts;
}
function segDist(p, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy || 1e-9;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
  return Math.hypot(p.x - a.x - dx * t, p.y - a.y - dy * t);
}
function inQuad(p, q) { // convex quad, either winding
  let sgn = 0;
  for (let i = 0; i < 4; i++) { const a = q[i], b = q[(i + 1) % 4], c = (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x); if (c !== 0) { if (sgn && Math.sign(c) !== sgn) return false; sgn = Math.sign(c); } }
  return true;
}
const lerp = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });

// Two checks, per body part:
//  inside: how much of the player's body is inside the hole (nothing pokes through the wall)
//  cover:  how much of the hole's shape the player fills (you actually struck the pose — standing still doesn't count)
// score = min(inside, cover). Parts: 'L arm','R arm','L leg','R leg','body','head'.
export function fit(j, hole, laneX = 0) {
  const parts = {}, tally = (part, key, ok) => { const s = parts[part] ||= { n: 0, in: 0, m: 0, cov: 0 }; if (key === 'in') { s.n++; if (ok) s.in++; } else { s.m++; if (ok) s.cov++; } };
  let n = 0, inn = 0;
  for (const p of bodySamples(j)) { const ok = hole.inside(p.x - laneX, p.y); n++; if (ok) inn++; tally(p.part, 'in', ok); }
  // coverage: template centre-lines must be near the player's matching limb
  const T = hole.joints, mine = {}, tol = k => BODY.r[k] + hole.margin + 0.09;
  for (const [a, b0, kind, part, e] of bones(j)) (mine[part] ||= []).push([{ x: a.x - laneX, y: a.y }, (b => ({ x: b.x - laneX, y: b.y }))(ext(a, b0, e))]);
  const quad = [j.lS, j.rS, j.rH, j.lH].map(p => ({ x: p.x - laneX, y: p.y }));
  let m = 0, cov = 0;
  for (const p of bodySamples(T, true)) {
    let ok;
    if (p.part === 'body') ok = inQuad(p, quad) || quad.some((q, i) => segDist(p, q, quad[(i + 1) % 4]) < tol('torso'));
    else if (p.part === 'head') ok = Math.hypot(p.x - (j.head.x - laneX), p.y - j.head.y) < BODY.r.head + hole.margin + 0.12;
    else ok = (mine[p.part] || []).some(([a, b]) => segDist(p, a, b) < tol(p.kind));
    m++; if (ok) cov++; tally(p.part, 'cov', ok);
  }
  const out = {};
  for (const k in parts) { const s = parts[k]; out[k] = Math.min(s.n ? s.in / s.n : 1, s.m ? s.cov / s.m : 1); }
  const inside = inn / n, cover = cov / m, worst = Math.min(...Object.values(out));
  // every limb has to be roughly in place: a limb that's way off drags the score down hard
  return { frac: Math.min(inside, cover, 0.3 + 0.7 * worst), inside, cover, worst, parts: out };
}
export const PASS = 0.9, PERFECT = 0.975;

// Pick the next pose for wall n (0-based).
export function pickPose(n, rnd = Math.random) {
  const tier = Math.min(4, 1 + Math.floor(n / 3));
  const pool = POSES.filter(p => p.tier <= tier);
  const weighted = pool.flatMap(p => Array(p.tier === tier ? 3 : 1).fill(p));
  const p = weighted[Math.floor(rnd() * weighted.length)];
  const flip = rnd() < 0.5;
  let j = skeleton(p.s); if (flip) j = mirror(j);
  return { name: p.name, tier: p.tier, joints: j };
}
export function difficulty(n) {
  return { time: Math.max(2.8, 6.5 - n * 0.22), margin: Math.max(0.05, 0.13 - n * 0.006) };
}
