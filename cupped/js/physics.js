// What happens to the die under the cup. No DOM.
//
// 1. simulate(): from the cup's tracked path, slide a die around inside the cup.
//    Table friction slows it, the cup wall shoves it, and every wall hit is recorded
//    with its speed and direction.
// 2. propagate(): a hard hit can tip the die over one edge (or two, or three). Each hit
//    spreads probability across the 24 ways the die can sit.
// 3. Nobody knows the exact tipping speed of your cup and die, or whether your die
//    tips toward the wall or away from it. So the game keeps a weighted grid of
//    possible "physics settings" and, after every round, upweights the settings that
//    predicted what really happened (Bayesian learning).
//
// Units: lengths in die widths, time in seconds. Table frame: x = screen right,
// y = toward the top of the screen.
import { DIRS, DIRV } from './die.js?v=1';

const sig = x => 1 / (1 + Math.exp(-x));

export const PHYS = { MU: 0.35, REST: 0.25, MIN_HIT: 1.0 };
export const gFor = dieMM => 9810 / dieMM;            // gravity in die widths / s^2
export const cmps = (v, dieMM) => v * dieMM / 10;     // die widths/s -> cm/s

// traj: [{t, x, y}] cup centre in die widths, screen coords (y down).
// Returns wall hits [{t, vn, vt, nx, ny}] (table frame) and the die's final offset.
export function simulate(traj, { R, yScale = 1, start = [0, 0], g = 613, mu = PHYS.MU, rest = PHYS.REST, path = false }) {
  const Reff = Math.max(0.3, R - 0.6);
  const hits = [], trace = [];
  if (!traj || traj.length < 2) return { hits, end: [start[0] * Reff, start[1] * Reff], trace };
  const P = traj.map(p => [p.x, -p.y * yScale]);
  let px = P[0][0] + start[0] * Reff, py = P[0][1] + start[1] * Reff, vx = 0, vy = 0;
  const H = 1 / 600;
  for (let i = 1; i < traj.length; i++) {
    const t0 = traj[i - 1].t, dt = traj[i].t - t0;
    if (!(dt > 0)) continue;
    const cvx = (P[i][0] - P[i - 1][0]) / dt, cvy = (P[i][1] - P[i - 1][1]) / dt;
    const steps = Math.max(1, Math.ceil(dt / H)), h = dt / steps;
    for (let k = 1; k <= steps; k++) {
      const sp = Math.hypot(vx, vy);
      if (sp > 0) { const dv = mu * g * h; if (dv >= sp) vx = vy = 0; else { vx -= vx / sp * dv; vy -= vy / sp * dv; } }
      px += vx * h; py += vy * h;
      const f = k / steps, cx = P[i - 1][0] + (P[i][0] - P[i - 1][0]) * f, cy = P[i - 1][1] + (P[i][1] - P[i - 1][1]) * f;
      const dx = px - cx, dy = py - cy, d = Math.hypot(dx, dy);
      if (d > Reff) {
        const nx = dx / d, ny = dy / d, rvx = vx - cvx, rvy = vy - cvy, vn = rvx * nx + rvy * ny;
        if (vn > 0) {
          const tvx = rvx - vn * nx, tvy = rvy - vn * ny, vt = Math.hypot(tvx, tvy);
          // slam share: 1 = the die slid into the wall, 0 = the wall shoved a resting die
          const slam = Math.max(0, Math.min(1, (vx * nx + vy * ny) / vn));
          vx = cvx + rvx - (1 + rest) * vn * nx - 0.3 * tvx;
          vy = cvy + rvy - (1 + rest) * vn * ny - 0.3 * tvy;
          // the die tips the way it is being pushed: mostly the relative motion, a bit the contact normal
          const rl = Math.hypot(rvx, rvy) || 1; let ux = 0.7 * rvx / rl + 0.3 * nx, uy = 0.7 * rvy / rl + 0.3 * ny; const ul = Math.hypot(ux, uy) || 1; ux /= ul; uy /= ul;
          if (vn > PHYS.MIN_HIT) hits.push({ t: t0 + dt * f, vn, vt, nx, ny, ux, uy, slam });
        }
        px = cx + nx * Reff; py = cy + ny * Reff;
      }
    }
    if (path) trace.push([px - P[i][0], py - P[i][1]]);
  }
  // one bounce can register over a few substeps: merge hits closer than 40 ms
  const merged = [];
  for (const hit of hits) {
    const last = merged[merged.length - 1];
    if (last && hit.t - last.t < 0.04) { if (hit.vn > last.vn) Object.assign(last, hit); }
    else merged.push({ ...hit });
  }
  const L = P[P.length - 1];
  return { hits: merged, end: [px - L[0], py - L[1]], trace };
}

// How likely each number of quarter-rolls is for a hit at speed vn
export function rollOdds(vn, vTip) {
  const sc = 0.15 * vTip;
  const k1 = sig((vn - vTip) / sc), k2 = Math.min(k1, sig((vn - 1.55 * vTip) / sc)), k3 = Math.min(k2, sig((vn - 2.1 * vTip) / sc));
  return [1 - k1, k1 - k2, k2 - k3, k3];
}
// Which way it tips: along the hit direction (dir +1 = toward the wall, -1 = away, 0 = any)
export function dirOdds(nx, ny, dir) {
  if (dir === 0) return [0.25, 0.25, 0.25, 0.25];
  const w = DIRS.map(d => Math.max(0, (nx * DIRV[d][0] + ny * DIRV[d][1]) * dir) ** 4 + 0.01);
  const s = w.reduce((a, b) => a + b, 0); return w.map(x => x / s);
}

// Spread the 24-state probability P through the hits with physics setting p.
export function propagate(S, start, hits, p, kicks = 0, yaw = 0) {
  let P = Float64Array.from(start);
  const cy = Math.cos(-yaw), sy = Math.sin(-yaw);
  for (const h of hits) {
    // a shove from behind tips a die less easily than a slam into the wall (learned)
    const sl = h.slam ?? 1, vEff = h.vn * (sl + (1 - sl) * (p.shove ?? 1));
    // push direction in the die's own frame (it may sit turned a little)
    const ux0 = h.ux ?? h.nx, uy0 = h.uy ?? h.ny, ux = ux0 * cy - uy0 * sy, uy = ux0 * sy + uy0 * cy;
    const pk = rollOdds(vEff, p.vTip), w = dirOdds(ux, uy, p.dir);
    const Q = new Float64Array(S.n);
    for (let s = 0; s < S.n; s++) {
      const ps = P[s]; if (ps < 1e-12) continue;
      Q[s] += ps * pk[0];
      if (pk[0] > 0.999999) continue;
      for (let di = 0; di < 4; di++) {
        const wd = w[di]; if (wd < 1e-6) continue;
        const s1 = S.rollT[di][s], s2 = S.rollT[di][s1], s3 = S.rollT[di][s2];
        Q[s1] += ps * pk[1] * wd; Q[s2] += ps * pk[2] * wd; Q[s3] += ps * pk[3] * wd;
      }
    }
    // glancing hits also turn the die on the table, which scrambles later tip directions
    const q = Math.min(0.9, p.spin * Math.min(1, (h.vt + 0.3 * h.vn) / p.vTip));
    if (q > 0.001) {
      const R = new Float64Array(S.n);
      for (let s = 0; s < S.n; s++) { const v = Q[s]; if (!v) continue; R[s] += v * (1 - q); R[S.ccwT[s]] += v * q / 2; R[S.cwT[s]] += v * q / 2; }
      P = R;
    } else P = Q;
  }
  // clacks the microphone heard that the simulation didn't explain
  // (each one is only a small chance of an extra tumble: rooms are noisy)
  for (let i = 0; i < Math.min(kicks, 5); i++) {
    const Q = new Float64Array(S.n);
    for (let s = 0; s < S.n; s++) { const v = P[s]; if (!v) continue; Q[s] += v * 0.86; for (let di = 0; di < 4; di++) Q[S.rollT[di][s]] += v * 0.035; }
    P = Q;
  }
  return P;
}
export function topProbs(S, P) { const out = [0, 0, 0, 0, 0, 0]; for (let s = 0; s < S.n; s++) out[S.top[s] - 1] += P[s]; return out; }

// ---------- learning ----------
export const AXES = { yScale: [1, 1.5, 2.2], vTip: [9, 11, 14, 17, 21, 26, 33, 42, 54, 70], dir: [1, -1, 0], spin: [0.15, 0.45], shove: [0.4, 1] };
export const GRID = [];
for (const yScale of AXES.yScale) for (const vTip of AXES.vTip) for (const dir of AXES.dir) for (const spin of AXES.spin) for (const shove of AXES.shove) GRID.push({ yScale, vTip, dir, spin, shove });
const PRIOR_AX = { yScale: [0.6, 0.25, 0.15], vTip: [0.04, 0.05, 0.08, 0.11, 0.14, 0.16, 0.15, 0.12, 0.09, 0.06], dir: [0.4, 0.35, 0.25], spin: [0.5, 0.5], shove: [0.6, 0.4] };
export function prior() {
  const ix = (ax, p) => PRIOR_AX[ax][AXES[ax].indexOf(p[ax])];
  const w = GRID.map(p => ix('yScale', p) * ix('vTip', p) * ix('dir', p) * ix('spin', p) * ix('shove', p));
  const s = w.reduce((a, b) => a + b, 0); return Float64Array.from(w.map(x => x / s));
}
// where the die might have been sitting when the cup came down (fractions of the room inside)
export const STARTS = [[[0, 0], 0.4], [[0.45, 0], 0.15], [[-0.45, 0], 0.15], [[0, 0.45], 0.15], [[0, -0.45], 0.15]];

// round: { traj, R, g, start: Float64Array(24), kicks }
// Returns the blended odds for each number and each setting's own odds (for learning).
export function predict(S, round, weights) {
  const per = new Float64Array(GRID.length * 6);
  // if we saw where the die sat under the cup, start there (with a little wiggle room)
  const Reff = Math.max(0.3, round.R - 0.6), of = round.off ? [round.off[0] / Reff, round.off[1] / Reff] : null;
  const starts = of ? [[of, 0.5], [[of[0] + 0.12, of[1]], 0.125], [[of[0] - 0.12, of[1]], 0.125], [[of[0], of[1] + 0.12], 0.125], [[of[0], of[1] - 0.12], 0.125]] : STARTS;
  for (const yScale of AXES.yScale) {
    const sims = starts.map(([st, ws]) => [simulate(round.traj, { R: round.R, yScale, start: [st[0], st[1] * yScale], g: round.g }).hits, ws]);
    GRID.forEach((p, j) => {
      if (p.yScale !== yScale) return;
      for (const [hits, ws] of sims) {
        const tp = topProbs(S, propagate(S, round.start, hits, p, round.kicks || 0, round.yaw || 0));
        for (let f = 0; f < 6; f++) per[j * 6 + f] += ws * tp[f];
      }
    });
  }
  const probs = [0, 0, 0, 0, 0, 0];
  for (let j = 0; j < GRID.length; j++) for (let f = 0; f < 6; f++) probs[f] += weights[j] * per[j * 6 + f];
  const s = probs.reduce((a, b) => a + b, 0) || 1;
  return { probs: probs.map(x => x / s), per };
}
// After a round: upweight the settings that saw `top` coming. eps covers misreads.
export function learn(weights, per, top, eps = 0.04) {
  const w = new Float64Array(weights.length); let s = 0;
  for (let j = 0; j < w.length; j++) { w[j] = weights[j] * (eps / 6 + (1 - eps) * per[j * 6 + top - 1]); s += w[j]; }
  const pr = prior();
  for (let j = 0; j < w.length; j++) w[j] = 0.98 * (w[j] / s) + 0.02 * pr[j];
  return w;
}
// The most likely setting, and plain-English summaries of what it has learned
export function summary(weights, dieMM = 16) {
  let best = 0; for (let j = 1; j < weights.length; j++) if (weights[j] > weights[best]) best = j;
  const marg = ax => AXES[ax].map(v => GRID.reduce((s, p, j) => s + (p[ax] === v ? weights[j] : 0), 0));
  const vt = marg('vTip').reduce((s, w, i) => s + w * AXES.vTip[i], 0);
  const dm = marg('dir'), sh = marg('shove');
  return { best: GRID[best], tipCm: cmps(vt, dieMM), dir: { toward: dm[0], away: dm[1], any: dm[2] }, shoveTips: sh[1] };
}
