// One person in front of the camera and the shadow that belongs to them.
// Keeps their live outline (from the camera's body mask), the last couple of seconds of outlines for slow-mo,
// smoothed joints, how much they're moving, and whatever trick their shadow is doing right now.
import { figureFromLandmarks, poseFigure, lerpFigure, drawFigure, figureTorsoWidth, runWidth, clamp, ramp, smooth, lerp } from './figure.js?v=1';
import { TRICKS, PUPPET_IN, PUPPET_BLEND, PUPPET_BACK, PUPPET_OUT } from './tricks.js?v=1';

class OneEuro {
  constructor(minCut, beta, dCut = 1) { this.minCut = minCut; this.beta = beta; this.dCut = dCut; this.t = null; }
  static a(dt, c) { const tau = 1 / (2 * Math.PI * c); return 1 / (1 + tau / dt); }
  filter(x, t) {
    if (this.t === null || t - this.t > 0.5) { this.t = t; this.x = x; this.dx = 0; return x; }
    const dt = Math.max(1e-3, t - this.t), dx = (x - this.x) / dt;
    this.dx += OneEuro.a(dt, this.dCut) * (dx - this.dx);
    this.x += OneEuro.a(dt, this.minCut + this.beta * Math.abs(this.dx)) * (x - this.x); this.t = t; return this.x;
  }
}

const HIST = 80;
const USE = [0, 7, 8, 11, 12, 13, 14, 15, 16, 19, 20, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32];
const MOVERS = [13, 14, 15, 16, 25, 26, 27, 28];
// mask confidence -> alpha (soft edge between 0.3 and 0.7)
const LUT = new Uint8ClampedArray(256);
for (let i = 0; i < 256; i++) { const x = clamp((i / 255 - 0.3) / 0.4, 0, 1); LUT[i] = Math.round(x * x * (3 - 2 * x) * 255); }

export const mul = (A, B) => [A[0] * B[0] + A[2] * B[1], A[1] * B[0] + A[3] * B[1], A[0] * B[2] + A[2] * B[3], A[1] * B[2] + A[3] * B[3],
  A[0] * B[4] + A[2] * B[5] + A[4], A[1] * B[4] + A[3] * B[5] + A[5]];

const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };

export class Actor {
  constructor(id) {
    this.id = id;
    this.mc = canvas(2, 2); this.mx = this.mc.getContext('2d', { willReadFrequently: true });
    this.fz = canvas(2, 2); this.fzx = this.fz.getContext('2d');
    this.hist = []; this.hn = 0; this.prev = null; this.img = null; this.w = 0; this.h = 0;
    this.lm = null; this.filt = {}; this.seen = -99; this.born = -99; this.alpha = 0;
    this.fig = null; this.lastFig = null; this.bulk = 1; this.bulkN = 0;
    this.energy = 1; this.stillFor = 0; this.lastPts = null; this.c = null; this.reb = null; this.ingests = 0;
  }

  present(t) { return t - this.seen < 0.35; }

  ingest(det, t) {
    const w = det.mw, h = det.mh, m = det.mask;
    if (m && w && h) {
      if (w !== this.w || h !== this.h) {
        this.w = w; this.h = h; this.mc.width = w; this.mc.height = h; this.prev = null; this.hist = []; this.hn = 0;
        this.img = this.mx.createImageData(w, h); const d = this.img.data; for (let j = 0; j < d.length; j += 4) { d[j] = d[j + 1] = d[j + 2] = 255; }
      }
      const n = w * h, d = this.img.data, fresh = !this.prev || t - this.seen > 0.3;
      const prev = this.prev || (this.prev = new Float32Array(n));
      for (let i = 0, j = 3; i < n; i++, j += 4) {
        const v = fresh ? m[i] : prev[i] * 0.35 + m[i] * 0.65; prev[i] = v;
        d[j] = LUT[(v * 255) | 0];
      }
      this.mx.putImageData(this.img, 0, 0);
      // remember this outline (half size) for slow-mo
      const hw = Math.max(2, w >> 1), hh = Math.max(2, h >> 1);
      let e = this.hist[this.hn % HIST];
      if (!e || e.c.width !== hw || e.c.height !== hh) { e = this.hist[this.hn % HIST] = { c: canvas(hw, hh), t: 0 }; e.x = e.c.getContext('2d'); }
      e.x.clearRect(0, 0, hw, hh); e.x.drawImage(this.mc, 0, 0, hw, hh); e.t = t; this.hn++;
    }
    // joints: smoothed, and a joint the camera loses keeps its last spot for a moment
    const raw = det.lm, L = this.lm || (this.lm = []);
    for (const i of USE) {
      const q = raw[i]; if (!q) continue;
      const old = L[i];
      if (q.v >= 0.3 || !old || t - (old.t || 0) > 0.6) {
        const fx = this.filt[i] || (this.filt[i] = [new OneEuro(2.2, 3.0), new OneEuro(2.2, 3.0)]);
        L[i] = { x: fx[0].filter(q.x, t), y: fx[1].filter(q.y, t), v: q.v, t };
      } else L[i] = { ...old, v: Math.min(old.v, q.v) };
    }
    // how much are they moving? (arm + leg joints, in torso lengths per second)
    const tl = L[11] && L[23] ? Math.hypot((L[11].x + (L[12]?.x ?? L[11].x)) / 2 - (L[23].x + (L[24]?.x ?? L[23].x)) / 2, (L[11].y + (L[12]?.y ?? L[11].y)) / 2 - (L[23].y + (L[24]?.y ?? L[23].y)) / 2) : 0;
    if (this.lastPts && tl > 0.01) {
      const dt = Math.max(1e-3, t - this.lastPts.t); let s = 0, n = 0;
      for (const i of MOVERS) if (L[i] && this.lastPts[i] && L[i].v > 0.4) { s += Math.hypot(L[i].x - this.lastPts[i].x, L[i].y - this.lastPts[i].y); n++; }
      if (n) { const sp = s / n / tl / dt; const k = 1 - Math.exp(-dt / 0.6); this.energy += (sp - this.energy) * k; }
    }
    this.lastPts = { t }; for (const i of MOVERS) if (L[i]) this.lastPts[i] = { x: L[i].x, y: L[i].y };
    if (this.seen < -50) this.born = t;
    this.seen = t; this.ingests++;
  }

  // per frame: fade in/out, track the body figure in screen space, keep bulk (how wide the outline is vs the puppet)
  tick(t, dt, V) {
    const here = this.present(t);
    this.alpha = clamp(this.alpha + (here ? 4 : -3) * dt, 0, 1);
    this.stillFor = here && this.energy < 0.45 ? this.stillFor + dt : 0;
    this.fig = here ? figureFromLandmarks(this.lm, V.map) : null;
    if (this.fig) { this.lastFig = this.fig; if ((this.ingests & 7) === 0 && !this.reb) this.measureBulk(V); }
  }

  measureBulk(V) {
    const F = this.fig; if (!F || !this.img || F.pf > 0.5) return;
    // only when both arms are held away from the body, or they'd count as torso
    const P = F.P, T = F.T, away = s => Math.abs(P[s + 'E'].x - P.N.x) > 0.55 * T && (Math.abs(P[s + 'W'].x - P.N.x) > 0.55 * T || P[s + 'W'].y < P.N.y);
    if (!away('l') || !away('r')) return;
    // waist row in mask pixels: invert the view mapping for one point
    const cx = lerp(P.N.x, P.M.x, 0.62), cy = lerp(P.N.y, P.M.y, 0.62);
    const u = V.unmapX(cx), v = V.unmapY(cy);
    const y = Math.round(v * this.h), x = u * this.w; if (y < 0 || y >= this.h) return;
    const d = this.img.data, row = new Uint8Array(this.w);
    for (let i = 0, j = (y * this.w) * 4 + 3; i < this.w; i++, j += 4) row[i] = d[j];
    const px = runWidth(row, x) * Math.abs(V.fw / this.w);
    const want = figureTorsoWidth(F, 0.62, 1);
    if (!(px > 0 && want > 0)) return;
    const ratio = clamp(px / want, 0.8, 1.6);
    this.bulkN = Math.min(this.bulkN + 1, 10);
    this.bulk += (ratio - this.bulk) / this.bulkN;
  }

  freeze() { this.fz.width = this.mc.width; this.fz.height = this.mc.height; this.fzx.drawImage(this.mc, 0, 0); }

  histSpan(t) { const n = Math.min(this.hn, HIST); if (n < 2) return 0; return t - this.hist[(this.hn - n) % HIST].t; }
  histAt(target) {
    const n = Math.min(this.hn, HIST);
    for (let k = 1; k <= n; k++) { const e = this.hist[(this.hn - k) % HIST]; if (e.t <= target) return e.c; }
    return n ? this.hist[(this.hn - n) % HIST].c : null;
  }

  // a screen point for the feet (for growing) and for the body's middle (for flipping)
  feet(V) {
    const F = this.fig || this.lastFig;
    if (F) { const P = F.P; return [(P.lA.x + P.rA.x) / 2, Math.max(P.lF.y, P.rF.y, P.lA.y, P.rA.y)]; }
    const p = V.map(0.5, 1); return [p.x, p.y];
  }
  middle(V) { const F = this.fig || this.lastFig; return F ? F.P.M.x : V.map(0.5, 0.5).x; }

  // Draw this shadow (white, alpha = shadow) into the shadow layer L. FL is a scratch layer the same size.
  render(L, FL, V, t, q) {
    const R = this.reb, A = this.alpha;
    if (!R && A <= 0.002) return;
    const setT = M => L.setTransform(M[0] / q, M[1] / q, M[2] / q, M[3] / q, M[4] / q, M[5] / q);
    const drawMask = (c, E, alpha) => {
      if (!c || alpha <= 0.002 || c.width < 3) return;
      let M = V.xform(c.width, c.height); if (E) M = mul(E, M);
      setT(M); L.globalAlpha = Math.min(1, alpha); L.drawImage(c, 0, 0);
    };
    if (!R) { drawMask(this.mc, null, A); return; }
    const tr = TRICKS[R.name], tau = t - R.t0;
    if (tr.kind === 'mask') {
      if (R.name === 'freeze') {
        const jit = tau > R.dur - 0.16 ? (Math.random() - 0.5) * 0.08 * (R.T || 40) : 0;
        drawMask(this.fz, jit ? [1, 0, 0, 1, jit, 0] : null, 1);
      } else if (R.name === 'lag') {
        drawMask(this.histAt(t - tr.delay(tau)) || this.mc, null, Math.max(A, 0.001));
      } else if (R.name === 'mirror') {
        const px = this.middle(V), m = tr.sx(tau);
        drawMask(this.mc, [m, 0, 0, 1, px - m * px, 0], A);
      } else if (R.name === 'grow') {
        const g = tr.g(tau), [fx, fy] = this.feet(V);
        drawMask(this.mc, [g, 0, 0, g, fx - g * fx, fy - g * fy], A);
      }
      return;
    }
    // puppet: outline -> body we move ourselves -> scripted moves -> back onto you -> outline
    const D = R.dur, s = tau - PUPPET_IN;
    const k = ramp(tau / PUPPET_IN) * (1 - ramp((tau - (PUPPET_IN + D + PUPPET_BACK)) / PUPPET_OUT));
    const w = smooth(s / PUPPET_BLEND) * (1 - smooth((s - D) / PUPPET_BACK));
    const live = this.fig || this.lastFig;
    const scripted = poseFigure(tr.spec(clamp(s, 0, D), R.c), R.R, R.T);
    const F = live ? lerpFigure(live, scripted, w) : scripted;
    drawMask(this.mc, null, (1 - k) * A);
    // if you walked away while it was busy, it fades out instead of snapping back to nobody
    const gone = !this.present(t) && s > D ? 1 - ramp((s - D) / PUPPET_BACK) : 1;
    const fa = k * gone; if (fa <= 0.002) return;
    const fc = FL.canvas;
    FL.setTransform(1, 0, 0, 1, 0, 0); FL.clearRect(0, 0, fc.width, fc.height);
    FL.setTransform(1 / q, 0, 0, 1 / q, 0, 0); FL.fillStyle = '#fff'; FL.strokeStyle = '#fff';
    drawFigure(FL, F, this.bulk);
    L.setTransform(1, 0, 0, 1, 0, 0); L.globalAlpha = fa; L.drawImage(fc, 0, 0);
  }
}
