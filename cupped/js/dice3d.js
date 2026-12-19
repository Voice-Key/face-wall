// 3D dice physics: one die (a cube with rounded corners) inside an upside-down cup that
// the player slides around. The cup's path comes from the camera; the die is simulated.
// Pure JS, no DOM, so it runs in a Web Worker and in Node tests.
//
// Units: die widths and seconds. Table frame: x = screen right, y = toward the top of
// the screen, z = up. The die has mass 1; a cube's inertia is the same about every axis
// (1/6 for side 1), which keeps the maths simple.
//
// Contacts: each rounded corner against the table, the cup's tapered inner wall (it
// narrows going up, like a real upside-down cup) and the cup's top. Solved with
// sequential impulses (friction + bounce), then a small position correction.

export const RANGES = {
  muG: [0.15, 0.95],  // die-table friction (felt is grippy)
  muW: [0.1, 0.6],    // die-cup friction
  rest: [0.1, 0.65],  // bounciness
  round: [0.02, 0.2], // how rounded the corners are (rounder rolls more easily)
  taper: [0.03, 0.3], // how much the cup wall leans in
  yScale: [1, 1.3],   // camera tilt squashing up/down distances
  speed: [0.85, 2.0], // the camera smooths fast moves; this scales them back up
};
export const KEYS = Object.keys(RANGES);
export const MID = Object.fromEntries(KEYS.map(k => [k, (RANGES[k][0] + RANGES[k][1]) / 2]));

// ---------- small vector / quaternion helpers ----------
const qmul = (a, b) => [a[0] * b[0] - a[1] * b[1] - a[2] * b[2] - a[3] * b[3], a[0] * b[1] + a[1] * b[0] + a[2] * b[3] - a[3] * b[2], a[0] * b[2] - a[1] * b[3] + a[2] * b[0] + a[3] * b[1], a[0] * b[3] + a[1] * b[2] - a[2] * b[1] + a[3] * b[0]];
const qnorm = q => { const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1; return [q[0] / l, q[1] / l, q[2] / l, q[3] / l]; };
function qmat(q) { // rotation matrix, row-major
  const [w, x, y, z] = q;
  return [1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y), 2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x), 2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)];
}
const yawQ = a => [Math.cos(a / 2), 0, 0, Math.sin(a / 2)];

// which number is on top, given the start orientation {t, n, e} and the current rotation
// (local +x was the east face, +y north, +z top at the start)
export function topFace(start, M) {
  const zs = [M[6], M[7], M[8]]; // world z of local x, y, z axes
  let k = 0; for (let i = 1; i < 3; i++) if (Math.abs(zs[i]) > Math.abs(zs[k])) k = i;
  const pos = zs[k] > 0, f = [start.e, start.n, start.t][k];
  return pos ? f : 7 - f;
}

// path: {t[], x[], y[]} cup centre in die widths, table frame, t from 0.
// o: { R, H, p (params), start {t,n,e}, yaw, off [x,y], g, dt, settle, obsT[] }
export function simDie(path, o) {
  const p = o.p, g = o.g ?? 613, dt = o.dt ?? 1 / 500, settle = o.settle ?? 1.2;
  const R = o.R, H = o.H ?? 6, rc = p.round, a = 0.5 - rc, taper = p.taper, cosA = 1 / Math.sqrt(1 + taper * taper);
  const T = path.t, X = path.x, Y = path.y, n = T.length, spd = p.speed, Tend = T[n - 1] / spd + settle;
  // die state
  let px = X[0] + o.off[0], py = Y[0] + o.off[1], pz = 0.5, vx = 0, vy = 0, vz = 0, wx = 0, wy = 0, wz = 0;
  let q = yawQ(o.yaw || 0), asleep = true, still = 0, seg = 0, hits = 0, lastHit = -1;
  const C = [[-a, -a, -a], [a, -a, -a], [-a, a, -a], [a, a, -a], [-a, -a, a], [a, -a, a], [-a, a, a], [a, a, a]];
  const obs = [], obsT = o.obsT || []; let oi = 0;
  const con = []; for (let i = 0; i < 24; i++) con.push({});
  for (let s = 0; s < Tend; s += dt) {
    // where the cup is (path time runs `speed` times faster than sim time)
    const pt = s * spd; let cx, cy, cvx = 0, cvy = 0;
    if (pt >= T[n - 1]) { cx = X[n - 1]; cy = Y[n - 1]; }
    else { while (seg < n - 2 && T[seg + 1] <= pt) seg++; const d = T[seg + 1] - T[seg] || 1e-6, f = (pt - T[seg]) / d; cx = X[seg] + (X[seg + 1] - X[seg]) * f; cy = Y[seg] + (Y[seg + 1] - Y[seg]) * f; cvx = (X[seg + 1] - X[seg]) / d * spd; cvy = (Y[seg + 1] - Y[seg]) / d * spd; }
    while (oi < obsT.length && obsT[oi] <= pt) { obs.push(topFace(o.start, qmat(q))); oi++; }
    if (asleep) {
      // a flat, resting die only wakes up when the cup wall gets close
      if (Math.hypot(px - cx, py - cy) + 0.74 < R - taper * 0.9 - 0.02) continue;
      asleep = false;
    }
    vz -= g * dt;
    // ---- contacts ----
    const M = qmat(q); let nc = 0, ground = 0, penG = 0, penW = 0, wnx = 0, wny = 0, wnz = 0, penC = 0;
    for (const c of C) {
      const rx = M[0] * c[0] + M[1] * c[1] + M[2] * c[2], ry = M[3] * c[0] + M[4] * c[1] + M[5] * c[2], rz = M[6] * c[0] + M[7] * c[1] + M[8] * c[2];
      const qx = px + rx, qy = py + ry, qz = pz + rz;
      if (qz - rc < 0) { const k = con[nc++]; set(k, rx, ry, rz - rc, 0, 0, 1, 0, 0, p.muG); ground++; if (rc - qz > penG) penG = rc - qz; }
      const dx = qx - cx, dy = qy - cy, r = Math.hypot(dx, dy), lim = R - Math.max(0, qz) * taper - rc;
      if (r > lim && r > 1e-6) {
        const ux = dx / r, uy = dy / r, k = con[nc++];
        set(k, rx + ux * rc, ry + uy * rc, rz, -ux * cosA, -uy * cosA, -taper * cosA, cvx, cvy, p.muW);
        const pen = (r - lim) * cosA; if (pen > penW) { penW = pen; wnx = -ux * cosA; wny = -uy * cosA; wnz = -taper * cosA; }
      }
      if (qz + rc > H) { const k = con[nc++]; set(k, rx, ry, rz + rc, 0, 0, -1, 0, 0, 0.3); if (qz + rc - H > penC) penC = qz + rc - H; }
    }
    // restitution targets from the approach speed before solving
    for (let i = 0; i < nc; i++) {
      const k = con[i], vn = relN(k);
      k.bias = vn < -3 ? -p.rest * vn : 0; // only real impacts bounce (gravity alone is ~1.2 per step)
      if (vn < -2 && k.nz < 0.5 && s - lastHit > 0.03) { hits++; lastHit = s; }
    }
    for (let it = 0; it < 12; it++) for (let i = 0; i < nc; i++) {
      const k = con[i];
      // normal
      const vn = relN(k); let dj = (k.bias - vn) / k.kn, jn = Math.max(0, k.jn + dj); dj = jn - k.jn; k.jn = jn;
      if (dj) apply(k, k.nx, k.ny, k.nz, dj);
      // friction (two tangent directions, clamped to the friction cone)
      const v1 = relD(k, k.t1x, k.t1y, k.t1z), v2 = relD(k, k.t2x, k.t2y, k.t2z);
      let j1 = k.j1 - v1 / k.k1, j2 = k.j2 - v2 / k.k2; const lim = k.mu * k.jn, l = Math.hypot(j1, j2);
      if (l > lim) { j1 *= lim / l; j2 *= lim / l; }
      const d1 = j1 - k.j1, d2 = j2 - k.j2; k.j1 = j1; k.j2 = j2;
      if (d1) apply(k, k.t1x, k.t1y, k.t1z, d1); if (d2) apply(k, k.t2x, k.t2y, k.t2z, d2);
    }
    // ---- integrate ----
    px += vx * dt; py += vy * dt; pz += vz * dt;
    q = qnorm(qmul([0, wx * dt * 0.5, wy * dt * 0.5, wz * dt * 0.5], q).map((v, i) => v + q[i]));
    // push out of whatever it sank into
    if (penG > 0.002) pz += (penG - 0.002) * 0.6;
    if (penW > 0.002) { const f = (penW - 0.002) * 0.6; px += wnx * f; py += wny * f; pz += wnz * f; }
    if (penC > 0.002) pz -= (penC - 0.002) * 0.6;
    // rolling resistance; flat on the table it settles quickly
    const wd = ground >= 3 ? 1 / (1 + 6 * dt) : 1 / (1 + 0.3 * dt); wx *= wd; wy *= wd; wz *= wd;
    if (ground >= 3 && Math.hypot(vx - cvx * 0, vy, vz) < 0.25 && Math.hypot(wx, wy, wz) < 0.6) still += dt; else still = 0;
    if (still > 0.12) { asleep = true; still = 0; vx = vy = vz = wx = wy = wz = 0; }
  }
  while (oi < obsT.length) { obs.push(topFace(o.start, qmat(q))); oi++; }
  return { top: topFace(o.start, qmat(q)), hits, end: [px, py, pz], obs };

  // --- contact helpers (closures over the die state) ---
  function set(k, rx, ry, rz, nx, ny, nz, svx, svy, mu) {
    k.rx = rx; k.ry = ry; k.rz = rz; k.nx = nx; k.ny = ny; k.nz = nz; k.svx = svx; k.svy = svy; k.mu = mu; k.jn = 0; k.j1 = 0; k.j2 = 0;
    // tangent basis
    let ax = Math.abs(nx) < 0.9 ? 1 : 0, ay = ax ? 0 : 1;
    let t1x = ny * 0 - nz * ay, t1y = nz * ax - nx * 0, t1z = nx * ay - ny * ax; const l = Math.hypot(t1x, t1y, t1z) || 1; t1x /= l; t1y /= l; t1z /= l;
    k.t1x = t1x; k.t1y = t1y; k.t1z = t1z; k.t2x = ny * t1z - nz * t1y; k.t2y = nz * t1x - nx * t1z; k.t2z = nx * t1y - ny * t1x;
    k.kn = kd(k, nx, ny, nz); k.k1 = kd(k, k.t1x, k.t1y, k.t1z); k.k2 = kd(k, k.t2x, k.t2y, k.t2z);
  }
  function kd(k, dx, dy, dz) { const cx_ = k.ry * dz - k.rz * dy, cy_ = k.rz * dx - k.rx * dz, cz_ = k.rx * dy - k.ry * dx; return 1 + 6 * (cx_ * cx_ + cy_ * cy_ + cz_ * cz_); }
  function relD(k, dx, dy, dz) {
    const ux = vx + wy * k.rz - wz * k.ry - k.svx, uy = vy + wz * k.rx - wx * k.rz - k.svy, uz = vz + wx * k.ry - wy * k.rx;
    return ux * dx + uy * dy + uz * dz;
  }
  function relN(k) { return relD(k, k.nx, k.ny, k.nz); }
  function apply(k, dx, dy, dz, j) {
    vx += dx * j; vy += dy * j; vz += dz * j;
    const tx = k.ry * dz - k.rz * dy, ty = k.rz * dx - k.rx * dz, tz = k.rx * dy - k.ry * dx;
    wx += 6 * tx * j; wy += 6 * ty * j; wz += 6 * tz * j;
  }
}

// ---------- many simulations ----------
export function rng(seed) { let s = seed >>> 0 || 1; return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const gauss = r => { let u = 0; for (let i = 0; i < 4; i++) u += r(); return (u - 2) * 1.732; };

// job: { traj [{t,x,y}] in die widths, SCREEN coords (y down); R; g; starts [{o:{t,n,e}, w}]; yaw; off [x,y] table frame;
//        particles [{...params}]; runs; seed; obsT[] }
// Returns counts[k*6 + face-1] (how often particle k's runs ended on each face) and per-particle observation likelihoods.
// With mid-move sightings (training with a see-through cup), each run counts by how well it matches what was seen,
// so the odds are conditioned on the sightings, not just the cup's path.
export function runJob(job, onProgress) {
  const K = job.particles.length, M = job.runs, counts = new Float32Array(K * 6), raw = new Float32Array(K * 6), obsLik = new Float32Array(K);
  const hasObs = !!(job.obs && job.obs.length);
  const r = rng(job.seed || 1), t0 = job.traj[0].t;
  const sw = job.starts.reduce((s, x) => s + x.w, 0);
  const pickStart = () => { let u = r() * sw; for (const s of job.starts) { u -= s.w; if (u <= 0) return s.o; } return job.starts[0].o; };
  let hits = 0;
  for (let k = 0; k < K; k++) {
    const p = job.particles[k];
    const path = { t: Float64Array.from(job.traj, q => q.t - t0), x: Float64Array.from(job.traj, q => q.x), y: Float64Array.from(job.traj, q => -q.y * p.yScale) };
    let lk = 0;
    for (let m = 0; m < M; m++) {
      const off = [(job.off?.[0] ?? 0) + gauss(r) * 0.1, (job.off?.[1] ?? 0) * p.yScale + gauss(r) * 0.1];
      const res = simDie(path, { R: job.R * (1 + gauss(r) * 0.02), p, start: pickStart(), yaw: (job.yaw || 0) + gauss(r) * 0.07, off, g: job.g, obsT: job.obsT });
      raw[k * 6 + res.top - 1]++; hits += res.hits;
      let l = 1; if (hasObs) job.obs.forEach((ob, i) => { l *= res.obs[i] === ob ? 0.9 : 0.03; });
      counts[k * 6 + res.top - 1] += l; lk += l;
    }
    obsLik[k] = hasObs ? lk / M : 1;
    // back to "out of M runs" so predict/learn read it the same way
    for (let f = 0; f < 6; f++) counts[k * 6 + f] = lk > 1e-12 ? counts[k * 6 + f] * M / lk : raw[k * 6 + f];
    onProgress?.((k + 1) / K);
  }
  return { counts, raw, obsLik, hasObs, hits: hits / (K * M) };
}

// ---------- learning: a weighted cloud of physics settings ----------
// Starting guesses lean toward typical values (a die on a wooden table: friction ~0.35)
// but still cover the whole range, so learning can move anywhere.
const PRIOR = { muG: [2, 4], muW: [2, 3], rest: [2, 2.5], round: [2, 3], taper: [2, 3], yScale: [1, 3], speed: [2, 4.5] };
const beta = (r, a, b) => { const ga = k => { let s = 0; for (let i = 0; i < Math.round(k * 2); i++) s -= Math.log(r() || 1e-9); return s / 2; }; const x = ga(a), y = ga(b); return x / (x + y); };
export function initParticles(K, seed = 7) {
  const r = rng(seed);
  return { ps: Array.from({ length: K }, () => Object.fromEntries(KEYS.map(k => [k, RANGES[k][0] + beta(r, ...PRIOR[k]) * (RANGES[k][1] - RANGES[k][0])]))), w: new Array(K).fill(1 / K) };
}
// Trust in each setting after this round's sightings (before we know the result).
export function postW(w, obsLik, hasObs) {
  if (!hasObs) return w;
  const v = w.map((x, k) => x * (0.002 + obsLik[k])), s = v.reduce((a, b) => a + b, 0) || 1; return v.map(x => x / s);
}
// Blend every setting's simulated outcomes by how much we trust it, with a 2% floor:
// nothing is ever completely impossible.
export function predict(counts, w, M, floor = 0.02) {
  const P = [0, 0, 0, 0, 0, 0];
  for (let k = 0; k < w.length; k++) for (let f = 0; f < 6; f++) P[f] += w[k] * counts[k * 6 + f] / M;
  const s = P.reduce((a, b) => a + b, 0) || 1; return P.map(x => (1 - floor) * x / s + floor / 6);
}
// After a round: upweight the settings whose simulations ended on the real number (and
// matched any mid-move sightings), then resample with a little jitter if the cloud collapses.
export function learn(cloud, counts, M, top, obsLik = null, seed = 1, eps = 0.05) {
  const K = cloud.w.length; let w = cloud.w.map((x, k) => x * (eps / 6 + (1 - eps) * (counts[k * 6 + top - 1] + 0.3) / (M + 1.8)) * (obsLik ? 0.2 + obsLik[k] : 1));
  let s = w.reduce((a, b) => a + b, 0); w = w.map(x => x / s);
  const ess = 1 / w.reduce((a, b) => a + b * b, 0);
  if (ess > K / 2) return { ps: cloud.ps, w, resampled: false, ess };
  // systematic resampling + jitter (10% of each range)
  const r = rng(seed), out = []; let u = r() / K, c = w[0], i = 0;
  for (let j = 0; j < K; j++) { const target = u + j / K; while (target > c && i < K - 1) { i++; c += w[i]; } out.push(cloud.ps[i]); }
  const ps = out.map(p => Object.fromEntries(KEYS.map(k => { const [a, b] = RANGES[k]; return [k, Math.min(b, Math.max(a, p[k] + gauss(r) * (b - a) * 0.1))]; })));
  return { ps, w: new Array(K).fill(1 / K), resampled: true, ess };
}
// A result nobody in the cloud saw coming: swap the least-trusted settings for fresh
// guesses from the whole range, so the cloud can move toward how your table really behaves.
export function rejuvenate(cloud, frac = 0.25, seed = 3) {
  const K = cloud.w.length, n = Math.max(1, Math.round(K * frac)), r = rng(seed);
  const order = cloud.w.map((w, i) => [w, i]).sort((a, b) => a[0] - b[0]).slice(0, n).map(x => x[1]);
  const fresh = initParticles(n, seed * 13 + 1), ps = cloud.ps.slice(), w = cloud.w.slice(), mean = 1 / K;
  order.forEach((i, j) => { ps[i] = fresh.ps[j]; w[i] = mean * 0.5; });
  const s = w.reduce((a, b) => a + b, 0); return { ps, w: w.map(x => x / s) };
}
export function cloudMean(cloud) { return Object.fromEntries(KEYS.map(k => [k, cloud.ps.reduce((s, p, i) => s + p[k] * cloud.w[i], 0)])); }
