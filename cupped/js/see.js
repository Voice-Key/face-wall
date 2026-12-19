// What the camera sees: the empty table, the die and its pips, and the cup.
// The pure functions work on { data, width, height } RGBA images, so Node tests can
// feed them rendered frames. The See class at the bottom does the browser plumbing.

// ---------- colour helpers ----------
// Y (brightness), two colour channels, and the colour channels as a share of
// brightness (Un, Vn): a shadow makes a pixel darker but keeps Un/Vn the same.
export function ycc(img) {
  const n = img.width * img.height, d = img.data, Y = new Float32Array(n), U = new Float32Array(n), V = new Float32Array(n), Un = new Float32Array(n), Vn = new Float32Array(n);
  for (let i = 0, k = 0; i < n; i++, k += 4) {
    const r = d[k], g = d[k + 1], b = d[k + 2], y = 0.299 * r + 0.587 * g + 0.114 * b;
    Y[i] = y; U[i] = b - y; V[i] = r - y; Un[i] = 128 * U[i] / (y + 24); Vn[i] = 128 * V[i] / (y + 24);
  }
  return { Y, U, V, Un, Vn, w: img.width, h: img.height };
}
const median = a => { const s = Float32Array.from(a).sort(), m = s.length >> 1; return s.length ? (s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2) : 0; };

// How much the picture changed between two frames, ignoring camera grain and
// exposure: compares 8x8-pixel block averages. Small (~1) when the phone is still.
export function blockMeans(img) {
  const w = img.width, h = img.height, bw = Math.floor(w / 8), bh = Math.floor(h / 8), out = new Float32Array(bw * bh), d = img.data;
  for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++) {
    let s = 0; for (let y = by * 8; y < by * 8 + 8; y++) for (let x = bx * 8; x < bx * 8 + 8; x++) { const k = (y * w + x) * 4; s += d[k] * 0.3 + d[k + 1] * 0.59 + d[k + 2] * 0.11; }
    out[by * bw + bx] = s / 64;
  }
  return out;
}
export function motion(a, b) {
  if (!a || !b || a.length !== b.length) return 99;
  const r = []; for (let i = 0; i < a.length; i += 3) if (a[i] > 15) r.push(b[i] / a[i]);
  const g = r.length ? median(r) : 1, d = new Float32Array(a.length);
  for (let i = 0; i < a.length; i++) d[i] = Math.abs(b[i] - g * a[i]);
  return median(d) + 0.25 * median(d.filter(v => v > median(d))); // a bit of the worse half too
}

// ---------- empty-table model ----------
// Mean and noise (spread) of every pixel over the scan frames.
export class Background {
  constructor() { this.reset(); }
  reset() { this.n = 0; this.Y = null; }
  add(img) {
    const c = ycc(img), n = c.Y.length;
    if (!this.Y || this.w !== c.w || this.h !== c.h) {
      Object.assign(this, { w: c.w, h: c.h, n: 0 });
      for (const k of ['Y', 'Un', 'Vn', 'mY', 'mC', 'sdY', 'sdC']) this[k] = new Float32Array(n);
    }
    this.n++; const k = 1 / this.n;
    for (let i = 0; i < n; i++) {
      const dY = c.Y[i] - this.Y[i], dU = c.Un[i] - this.Un[i], dV = c.Vn[i] - this.Vn[i];
      this.Y[i] += dY * k; this.Un[i] += dU * k; this.Vn[i] += dV * k;
      this.mY[i] += dY * (c.Y[i] - this.Y[i]); this.mC[i] += Math.abs(dU * (c.Un[i] - this.Un[i])) + Math.abs(dV * (c.Vn[i] - this.Vn[i]));
    }
    if (this.n > 1) for (let i = 0; i < n; i++) { this.sdY[i] = Math.sqrt(this.mY[i] / (this.n - 1)); this.sdC[i] = Math.sqrt(this.mC[i] / (this.n - 1)); }
  }
  get ready() { return this.n >= 6; }
  get noise() { const a = []; for (let i = 0; i < this.sdY.length; i += 13) a.push(this.sdY[i]); return median(a); }
  // Blend parts of the current frame into the table (things that stopped moving, lighting)
  absorb(c, pick, rate = 0.35) {
    for (let i = 0; i < c.Y.length; i++) if (pick[i]) { this.Y[i] += (c.Y[i] - this.Y[i]) * rate; this.Un[i] += (c.Un[i] - this.Un[i]) * rate; this.Vn[i] += (c.Vn[i] - this.Vn[i]) * rate; }
  }
}

// Small camera bumps: find the whole-picture shift (±3 px) that best lines up the
// frame with the table model. Uses the 45th-percentile difference so objects don't count.
export function estimateShift(c, bg, gain = 1) {
  const w = c.w, h = c.h, pts = [];
  for (let y = 6; y < h - 6; y += 4) for (let x = 6; x < w - 6; x += 4) pts.push(y * w + x);
  const hist = new Int32Array(256), want = Math.floor(pts.length * 0.45);
  const score = (dx, dy) => {
    hist.fill(0); const o = dy * w + dx;
    for (const i of pts) { const v = Math.min(255, Math.abs(c.Y[i + o] - gain * bg.Y[i]) | 0); hist[v]++; }
    let acc = 0; for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc >= want) return v + (want - (acc - hist[v])) / (hist[v] || 1); }
    return 255;
  };
  const s0 = score(0, 0); let best = [0, 0], bs = s0;
  if (s0 < 2.5) return { dx: 0, dy: 0, err: s0 };
  for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) { if (!dx && !dy) continue; const v = score(dx, dy); if (v < bs) { bs = v; best = [dx, dy]; } }
  return bs < s0 * 0.85 ? { dx: best[0], dy: best[1], err: bs } : { dx: 0, dy: 0, err: s0 };
}

// Pixels that aren't the empty table. Copes with camera grain (per-pixel noise from the
// scan), auto-exposure (whole frame brighter/darker), soft shadows (darker, same colour),
// small camera bumps (whole-frame shift) and 1-pixel wobble (a pixel only counts if it
// differs from the table at its spot AND all 8 neighbours).
export function foreground(img, bg, o = {}) {
  const c = ycc(img), n = c.Y.length, w = c.w, h = c.h;
  if (bg.w !== w || bg.h !== h) return { mask: new Uint8Array(n), w, h, gain: 1, shift: { dx: 0, dy: 0 }, c, bad: true };
  const r = [];
  for (let i = 0; i < n; i += 7) if (Math.abs(c.Un[i] - bg.Un[i]) + Math.abs(c.Vn[i] - bg.Vn[i]) < 12 && bg.Y[i] > 20) r.push(c.Y[i] / bg.Y[i]);
  const gain = r.length > 50 ? median(r) : 1;
  const sh = o.shift === false ? { dx: 0, dy: 0 } : estimateShift(c, bg, gain);
  const tc = o.chroma ?? 13;
  const differs = (i, j) => {
    const y0 = gain * bg.Y[j] + 1, dY = c.Y[i] - y0, dC = Math.abs(c.Un[i] - bg.Un[j]) + Math.abs(c.Vn[i] - bg.Vn[j]);
    const TC = Math.max(tc, 3.5 * bg.sdC[j]), TY = Math.max(26, 4 * gain * bg.sdY[j], 0.16 * y0);
    if (dC > TC) return true;
    if (dY > TY) return true;
    if (-dY > TY) return (c.Y[i] + 1) / y0 < 0.45 || dC > TC * 0.6; // darker with the same colour = shadow
    return false;
  };
  const m = new Uint8Array(n);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const bx = x - sh.dx, by = y - sh.dy;
    if (bx < 1 || by < 1 || bx >= w - 1 || by >= h - 1) continue;
    const i = y * w + x, j = by * w + bx;
    if (!differs(i, j)) continue;
    let all = true;
    for (let dy = -1; dy <= 1 && all; dy++) for (let dx = -1; dx <= 1; dx++) { if (!dx && !dy) continue; if (!differs(i, j + dy * w + dx)) { all = false; break; } }
    if (all) m[i] = 1;
  }
  return { mask: close3(open3(m, w, h), w, h), w, h, gain, shift: sh, c };
}
// 3x3 erode then dilate: removes speckle noise
function open3(m, w, h) {
  const e = new Uint8Array(m.length), d = new Uint8Array(m.length);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    e[i] = m[i] & m[i - 1] & m[i + 1] & m[i - w] & m[i + w] & m[i - w - 1] & m[i - w + 1] & m[i + w - 1] & m[i + w + 1];
  }
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    d[i] = e[i] | e[i - 1] | e[i + 1] | e[i - w] | e[i + w] | e[i - w - 1] | e[i - w + 1] | e[i + w - 1] | e[i + w + 1];
  }
  return d;
}
// 3x3 dilate then erode: fills pinholes
function close3(m, w, h) {
  const d = new Uint8Array(m.length), e = new Uint8Array(m.length);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    d[i] = m[i] | m[i - 1] | m[i + 1] | m[i - w] | m[i + w] | m[i - w - 1] | m[i - w + 1] | m[i + w - 1] | m[i + w + 1];
  }
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    e[i] = d[i] & d[i - 1] & d[i + 1] & d[i - w] & d[i + w] & d[i - w - 1] & d[i - w + 1] & d[i + w - 1] & d[i + w + 1];
  }
  return e;
}

// Connected blobs of 1s (8-connected)
export function blobs(mask, w, h, minArea = 6) {
  const lab = new Int32Array(mask.length), out = [], st = new Int32Array(mask.length);
  let id = 0;
  for (let s = 0; s < mask.length; s++) {
    if (!mask[s] || lab[s]) continue;
    id++; let top = 0; st[top++] = s; lab[s] = id;
    let area = 0, sx = 0, sy = 0, x0 = w, y0 = h, x1 = 0, y1 = 0;
    while (top) {
      const i = st[--top], x = i % w, y = (i / w) | 0;
      area++; sx += x; sy += y; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const j = ny * w + nx; if (mask[j] && !lab[j]) { lab[j] = id; st[top++] = j; }
      }
    }
    if (area >= minArea) out.push({ id, area, cx: sx / area, cy: sy / area, x0, y0, x1, y1, bw: x1 - x0 + 1, bh: y1 - y0 + 1 });
  }
  return { list: out, lab };
}

// Blobs that could be the die: small, square-ish, solid. Best first.
export function dieCandidates(list, o = {}) {
  const { near = null, size = null, maxArea = 2500, minArea = 12 } = o, out = [];
  for (const b of list) {
    if (b.area < minArea || b.area > maxArea) continue;
    const fill = b.area / (b.bw * b.bh), asp = b.bw / b.bh;
    if (fill < 0.5 || asp < 0.55 || asp > 1.8) continue;
    let s = fill * 2 - Math.abs(Math.log(asp));
    if (size) s -= Math.abs(Math.log(Math.sqrt(b.area) / size)) * 2;
    if (near) s -= Math.hypot(b.cx - near[0], b.cy - near[1]) / 40;
    out.push({ ...b, score: s });
  }
  return out.sort((a, b) => b.score - a.score);
}
export const findDie = (list, o) => dieCandidates(list, o)[0] || null;

// ---------- reading the pips ----------
// crop: RGBA image around the die (die roughly centred, table around it).
// Finds the die by its difference from the table colour at the crop border, then
// counts the spots on it. Returns { n, pips, die: {cx, cy, size}, ok }.
export function readPips(crop) {
  const c = ycc(crop), w = c.w, h = c.h, n = w * h;
  const bY = [], bU = [], bV = [];
  for (let x = 0; x < w; x++) for (const y of [0, 1, h - 2, h - 1]) { const i = y * w + x; bY.push(c.Y[i]); bU.push(c.U[i]); bV.push(c.V[i]); }
  for (let y = 0; y < h; y++) for (const x of [0, 1, w - 2, w - 1]) { const i = y * w + x; bY.push(c.Y[i]); bU.push(c.U[i]); bV.push(c.V[i]); }
  const tY = median(bY), tU = median(bU), tV = median(bV);
  const dist = i => Math.abs(c.Y[i] - tY) * 0.6 + Math.abs(c.U[i] - tU) + Math.abs(c.V[i] - tV);
  const noise = median(bY.map((y, k) => Math.abs(y - tY) * 0.6 + Math.abs(bU[k] - tU) + Math.abs(bV[k] - tV)));
  const T = Math.max(22, noise * 3 + 10);
  let m = new Uint8Array(n); for (let i = 0; i < n; i++) m[i] = dist(i) > T ? 1 : 0;
  // largest blob near the centre is the die; fill its holes (dark pips on a dark table)
  const B = blobs(m, w, h, 20);
  let die = null, bs = -1e9;
  for (const b of B.list) { const s = b.area - Math.hypot(b.cx - w / 2, b.cy - h / 2) * 3; if (s > bs) { bs = s; die = b; } }
  if (!die) return { n: 0, ok: false };
  const dm = new Uint8Array(n); for (let i = 0; i < n; i++) dm[i] = B.lab[i] === die.id ? 1 : 0;
  const outside = new Uint8Array(n), st = []; // flood the non-die area from the border
  for (let x = 0; x < w; x++) for (const y of [0, h - 1]) { const i = y * w + x; if (!dm[i] && !outside[i]) { outside[i] = 1; st.push(i); } }
  for (let y = 0; y < h; y++) for (const x of [0, w - 1]) { const i = y * w + x; if (!dm[i] && !outside[i]) { outside[i] = 1; st.push(i); } }
  while (st.length) { const i = st.pop(), x = i % w, y = (i / w) | 0; for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1]) if (j >= 0 && !dm[j] && !outside[j]) { outside[j] = 1; st.push(j); } }
  let area = 0; for (let i = 0; i < n; i++) { dm[i] = outside[i] ? 0 : 1; area += dm[i]; }
  const size = Math.sqrt(area);
  if (size < 10) return { n: 0, ok: false };
  // shrink a little so the die's shaded edges don't look like pips
  const er = Math.max(1, Math.round(size * 0.07));
  const inner = erode(dm, w, h, er);
  const bodyY = [], bodyU = [], bodyV = []; for (let i = 0; i < n; i++) if (inner[i]) { bodyY.push(c.Y[i]); bodyU.push(c.U[i]); bodyV.push(c.V[i]); }
  const yb = median(bodyY), ub = median(bodyU), vb = median(bodyV);
  const color = { Y: yb, Un: 128 * ub / (yb + 24), Vn: 128 * vb / (yb + 24) };
  let mx = 0, my = 0, mw = 0; for (let i = 0; i < n; i++) if (dm[i]) { mx += i % w; my += (i / w) | 0; mw++; }
  const cx = mx / mw, cy = my / mw;
  // how the die is turned on the table: the angle of the tightest square around it (-45..45 degrees)
  const edge = []; for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const i = y * w + x; if (dm[i] && (!dm[i - 1] || !dm[i + 1] || !dm[i - w] || !dm[i + w])) edge.push([x - cx, y - cy]); }
  let angle = 0, bestA = 1e9;
  for (let d = -45; d < 45; d += 2) {
    const r = d * Math.PI / 180, c_ = Math.cos(r), s_ = Math.sin(r); let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9;
    for (const [x, y] of edge) { const u = x * c_ + y * s_, v = -x * s_ + y * c_; if (u < u0) u0 = u; if (u > u1) u1 = u; if (v < v0) v0 = v; if (v > v1) v1 = v; }
    const A = (u1 - u0) * (v1 - v0); if (A < bestA) { bestA = A; angle = d; }
  }
  // Try dark pips (white/light die) and bright pips (coloured/dark die); keep whichever
  // gives a real die face. Shiny dice add glare spots: those get dropped if what's left
  // is a proper face.
  const tryPolarity = darkPips => {
    const D = Math.max(26, (darkPips ? yb : 255 - yb) * 0.28);
    const pm = new Uint8Array(n);
    for (let i = 0; i < n; i++) if (inner[i]) pm[i] = darkPips ? (c.Y[i] < yb - D ? 1 : 0) : (c.Y[i] > yb + D ? 1 : 0);
    const PB = blobs(pm, w, h, 2);
    const P = PB.list.filter(b => { const f = b.area / area, asp = b.bw / b.bh, fill = b.area / (b.bw * b.bh); return f > 0.003 && f < 0.13 && asp > 0.4 && asp < 2.5 && fill > 0.45; });
    // each spot's average colour: glare is tinted by the die's own colour, paint isn't
    const acc = new Map(P.map(b => [b.id, [0, 0, 0]]));
    for (let i = 0; i < n; i++) { const e = acc.get(PB.lab[i]); if (e) { e[0] += c.Un[i]; e[1] += c.Vn[i]; e[2]++; } }
    for (const b of P) { const e = acc.get(b.id); b.un = e[0] / e[2]; b.vn = e[1] / e[2]; }
    return bestFace(P, cx, cy, size, color);
  };
  const a = yb > 60 ? tryPolarity(true) : null, b = yb < 200 ? tryPolarity(false) : null;
  let face = a && a.ok ? a : b && b.ok ? b : (a || b || { n: 0, pips: [], ok: false });
  if (a && a.ok && b && b.ok) face = a.spread <= b.spread ? a : b; // both look valid: the more even-sized set wins
  // unsure: it had to ignore spots, the pip sizes are uneven, or the two polarities disagree
  const unsure = !face.ok || (face.dropped || 0) > 0 || (face.spread || 0) > 0.3 || !!(a && a.ok && b && b.ok && a.n !== b.n);
  return { n: face.n, pips: face.pips, die: { cx, cy, size, color, angle }, sym: face.ok, dropped: face.dropped || 0, unsure, ok: face.ok };
}

// Pick the subset of spots that forms a real die face: 1-6 pips, all inside the face,
// similar sizes, and point-symmetric about the die's centre. Drops up to 2 odd spots.
function bestFace(P, cx, cy, size, body = null) {
  if (!P.length) return { n: 0, pips: [], ok: false };
  const med = median(P.map(b => b.area));
  const pipsOf = set => { const sm = median(set.map(b => b.area)); return set.map(b => ({ x: b.cx, y: b.cy, k: set.length < 6 && set.length > 1 && b.area > 2.1 * sm ? 2 : 1, area: b.area })); };
  const valid = pips => {
    const count = pips.reduce((s, p) => s + p.k, 0);
    if (count < 1 || count > 6) return null;
    const tol = size * 0.19;
    for (const p of pips) {
      if (Math.hypot(p.x - cx, p.y - cy) > size * 0.62) return null;
      if (count === 1) { if (Math.hypot(p.x - cx, p.y - cy) > size * 0.2) return null; continue; }
      const rx = 2 * cx - p.x, ry = 2 * cy - p.y;
      // two pips blurred together only happens on a 6, and then on both sides: a "double"
      // needs a matching double opposite it (glare stuck to one pip doesn't)
      if (p.k === 2) { if (!pips.some(q => q !== p && q.k === 2 && Math.hypot(q.x - rx, q.y - ry) < tol * 1.3)) return null; continue; }
      if (!(Math.hypot(rx - p.x, ry - p.y) < tol || pips.some(q => q !== p && Math.hypot(q.x - rx, q.y - ry) < tol))) return null;
    }
    const ar = pips.map(p => p.area / p.k), m = ar.reduce((s, v) => s + v, 0) / ar.length;
    const spread = Math.sqrt(ar.reduce((s, v) => s + (v - m) ** 2, 0) / ar.length) / (m || 1);
    if (pips.length > 1 && spread > 0.6) return null;
    return { n: count, pips, spread };
  };
  // a spot much bigger than the others, or tinted toward the die's colour, is probably glare
  const sus = P.map(b => {
    const others = P.filter(q => q !== b), om = others.length ? median(others.map(q => q.area)) : b.area;
    let v = Math.min(2, Math.max(0, (b.area / om - 2.2) / 0.8));
    if (body && others.length >= 2 && b.un != null) {
      const ou = median(others.map(q => q.un)), ov = median(others.map(q => q.vn));
      const toBody = Math.hypot(body.Un - ou, body.Vn - ov) || 1;
      // how far this spot sits from the other spots, in the direction of the body colour
      const along = ((b.un - ou) * (body.Un - ou) + (b.vn - ov) * (body.Vn - ov)) / toBody;
      if (toBody > 12) v += Math.min(2, Math.max(0, (along / toBody - 0.12) / 0.1));
    }
    return v;
  });
  // every way of dropping up to 2 spots; best = most pips, minus glare-like spots kept
  let best = null;
  const consider = idx => {
    const set = idx.map(i => P[i]), v = valid(pipsOf(set)); if (!v) return;
    const keptSus = idx.reduce((a, i) => a + sus[i], 0), droppedClean = P.reduce((a, _, i) => a + (idx.includes(i) ? 0 : 1 - Math.min(1, sus[i])), 0);
    const strong = idx.reduce((a, i) => a + (sus[i] >= 1 ? sus[i] : 0), 0); // only clearly glare-like spots count against
    // real faces have evenly sized pips: uneven sets (glare mixed in) lose points fast
    const score = v.n - strong * 3 - (P.length - idx.length) * 0.15 - 8 * Math.max(0, v.spread - 0.2);
    if (!best || score > best.score) best = { ...v, score, dropped: P.length - idx.length };
  };
  const all = P.map((_, i) => i);
  consider(all);
  if (P.length <= 9) {
    for (let i = 0; i < P.length; i++) consider(all.filter(k => k !== i));
    for (let i = 0; i < P.length; i++) for (let j = i + 1; j < P.length; j++) consider(all.filter(k => k !== i && k !== j));
  }
  return best ? { ...best, ok: true } : { n: P.length, pips: pipsOf(P), ok: false };
}

// ---------- finding the die by its colour ----------
// After the player taps their die once, it's found by colour anywhere on the table, even
// if it was sitting there during the scan.
// relax: seen through a hazy see-through cup the colour fades toward grey but keeps its hue,
// so match the hue direction (within ~10°) and allow it 40-130% as strong.
export function colorMask(img, model, box = null, relax = false) {
  const c = ycc(img), w = c.w, h = c.h, m = new Uint8Array(w * h);
  const mag = Math.hypot(model.Un, model.Vn), useRelax = relax && mag >= 40;
  const x0 = box ? Math.max(0, box[0] | 0) : 0, y0 = box ? Math.max(0, box[1] | 0) : 0, x1 = box ? Math.min(w, Math.ceil(box[2])) : w, y1 = box ? Math.min(h, Math.ceil(box[3])) : h;
  const lowChroma = Math.abs(model.Un) + Math.abs(model.Vn) < 14; // white/grey/black dice: lean on brightness
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    const i = y * w + x, dC = Math.abs(c.Un[i] - model.Un) + Math.abs(c.Vn[i] - model.Vn), sY = (c.Y[i] - model.Y) / Math.max(40, model.Y), dY = sY > 0 && model.hi ? sY * 0.22 / model.hi : Math.abs(sY); // hi: shine allowed above
    if (useRelax) { const u = c.Un[i], v = c.Vn[i], mg = Math.hypot(u, v), cs = (u * model.Un + v * model.Vn) / (mg * mag + 1e-6), k = mg / mag; m[i] = cs > 0.985 && k > 0.4 && k < 1.3 && dY < 0.6 ? 1 : 0; continue; }
    m[i] = dC < model.T && dY < (lowChroma ? 0.22 : 0.5) ? 1 : 0;
  }
  return close3(close3(m, w, h), w, h); // fill the pip holes
}
export function findByColor(img, model, near, dieSize, maxN = 3, relax = false, reach = 12) {
  const w = img.width, h = img.height, R = near ? Math.max(40, dieSize * reach) : 0;
  const m = colorMask(img, model, near ? [near[0] - R, near[1] - R, near[0] + R, near[1] + R] : null, relax);
  const exp = dieSize ? dieSize * dieSize : null;
  return blobs(m, w, h, 6).list.filter(b => {
    const fill = b.area / (b.bw * b.bh), asp = b.bw / b.bh;
    if (fill < 0.4 || asp < 0.5 || asp > 2) return false;
    return exp ? b.area > exp * 0.3 && b.area < exp * 3 : b.area > 10 && b.area < w * h * 0.03;
  }).map(b => ({ ...b, byColor: true, score: -(near ? Math.hypot(b.cx - near[0], b.cy - near[1]) / Math.max(4, dieSize || 10) : 0) - (exp ? Math.abs(Math.log(b.area / exp)) : 0) }))
    .sort((a, b) => b.score - a.score).slice(0, maxN);
}
// colour model from a die that readPips found in a crop, with how far it is from the table
export function dieModel(crop, read) {
  const c = ycc(crop), w = c.w, h = c.h, tb = [];
  for (let x = 0; x < w; x += 2) for (const y of [0, h - 1]) tb.push(y * w + x);
  for (let y = 0; y < h; y += 2) for (const x of [0, w - 1]) tb.push(y * w + x);
  const tUn = median(tb.map(i => c.Un[i])), tVn = median(tb.map(i => c.Vn[i])), col = read.die.color;
  const sep = Math.abs(col.Un - tUn) + Math.abs(col.Vn - tVn);
  return { Y: col.Y, Un: col.Un, Vn: col.Vn, T: Math.max(8, Math.min(30, sep * 0.5)), sep };
}

function erode(m, w, h, r) {
  let a = m;
  for (let k = 0; k < r; k++) {
    const b = new Uint8Array(a.length);
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const i = y * w + x; b[i] = a[i] & a[i - 1] & a[i + 1] & a[i - w] & a[i + w]; }
    a = b;
  }
  return a;
}

// ---------- the cup ----------
// The cup is found by its rim: the outline of "not table" around it. Every outline
// pixel votes for where a circle's centre would be (inward, one radius away). The arm,
// or a hand on top that happens to match the table colour, only adds scattered votes.
export function integral(mask, w, h) {
  const I = new Int32Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) { let row = 0; for (let x = 0; x < w; x++) { row += mask[y * w + x]; I[(y + 1) * (w + 1) + x + 1] = I[y * (w + 1) + x + 1] + row; } }
  return I;
}
// outline pixels in a region, each with its outward direction (from cup to table)
export function rimPoints(mask, w, h, x0, y0, x1, y1) {
  const I = integral(mask, w, h), W = w + 1, pts = [];
  const S = (x, y) => { const a = Math.max(0, x - 2), b = Math.max(0, y - 2), c = Math.min(w, x + 3), d = Math.min(h, y + 3); return (I[d * W + c] - I[b * W + c] - I[d * W + a] + I[b * W + a]) / ((c - a) * (d - b)); };
  x0 = Math.max(3, Math.floor(x0)); y0 = Math.max(3, Math.floor(y0)); x1 = Math.min(w - 4, Math.ceil(x1)); y1 = Math.min(h - 4, Math.ceil(y1));
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const i = y * w + x; if (!mask[i]) continue;
    if (mask[i - 1] && mask[i + 1] && mask[i - w] && mask[i + w]) continue;
    const gx = S(x + 1, y) - S(x - 1, y), gy = S(x, y + 1) - S(x, y - 1), g = Math.hypot(gx, gy);
    if (g < 0.05) continue;
    pts.push({ x, y, nx: -gx / g, ny: -gy / g });
  }
  return pts;
}
const ROT = [0, 0.21, -0.21].map(a => [Math.cos(a), Math.sin(a)]);
function vote(pts, cx, cy, win, r) {
  const n = 2 * win + 1, acc = new Float32Array(n * n);
  for (const p of pts) for (const [c, s] of ROT) {
    const nx = p.nx * c - p.ny * s, ny = p.nx * s + p.ny * c;
    const ux = Math.round(p.x - nx * r - cx + win), uy = Math.round(p.y - ny * r - cy + win);
    if (ux >= 0 && uy >= 0 && ux < n && uy < n) acc[uy * n + ux] += 1;
  }
  let best = -1, bv = 0;
  for (let y = 1; y < n - 1; y++) for (let x = 1; x < n - 1; x++) {
    const i = y * n + x, v = acc[i] * 2 + acc[i - 1] + acc[i + 1] + acc[i - n] + acc[i + n];
    if (v > bv) { bv = v; best = i; }
  }
  return best < 0 ? null : { x: cx - win + best % n, y: cy - win + Math.floor(best / n), votes: bv };
}
// rim points that sit on this circle and face outward from it
function onCircle(pts, x, y, r) {
  const tol = Math.max(1.6, r * 0.05), out = [];
  for (const p of pts) { const dx = p.x - x, dy = p.y - y, d = Math.hypot(dx, dy); if (d > 0 && Math.abs(d - r) < tol && (dx * p.nx + dy * p.ny) / d > 0.55) out.push(p); }
  return out;
}
// share of the circle (in 48 slices) that has rim points on it
function coverage(inl, x, y) { const bins = new Uint8Array(48); for (const p of inl) bins[Math.floor(((Math.atan2(p.y - y, p.x - x) + Math.PI) / (2 * Math.PI)) * 48) % 48] = 1; return bins.reduce((a, b) => a + b, 0) / 48; }
// least-squares centre for a known radius (a few Gauss-Newton steps)
function refineCentre(inl, x, y, r) {
  for (let it = 0; it < 4 && inl.length >= 6; it++) {
    let a = 0, b = 0, c = 0, e = 0, f = 0;
    for (const p of inl) { const dx = x - p.x, dy = y - p.y, d = Math.hypot(dx, dy) || 1, jx = dx / d, jy = dy / d, res = d - r; a += jx * jx; b += jx * jy; c += jy * jy; e += jx * res; f += jy * res; }
    const det = a * c - b * b; if (Math.abs(det) < 1e-6) break;
    x -= (c * e - b * f) / det; y -= (a * f - b * e) / det;
  }
  return [x, y];
}
// circle through the inliers (algebraic fit): centre and radius
function fitCircle(inl) {
  let sx = 0, sy = 0, sxx = 0, syy = 0, sxy = 0, sz = 0, sxz = 0, syz = 0; const n = inl.length;
  for (const p of inl) { const z = p.x * p.x + p.y * p.y; sx += p.x; sy += p.y; sxx += p.x * p.x; syy += p.y * p.y; sxy += p.x * p.y; sz += z; sxz += p.x * z; syz += p.y * z; }
  const M = [[sxx, sxy, sx], [sxy, syy, sy], [sx, sy, n]], v = [sxz, syz, sz];
  const det3 = m => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
  const D = det3(M); if (Math.abs(D) < 1e-9) return null;
  const col = k => M.map((row, i) => row.map((x, j) => j === k ? v[i] : x));
  const A = det3(col(0)) / D, B = det3(col(1)) / D, C = det3(col(2)) / D;
  const x = A / 2, y = B / 2, r = Math.sqrt(Math.max(0, C + x * x + y * y));
  return { x, y, r };
}

// The cup that just came down over the die: centre, radius, and how much rim is visible.
export function findCup(mask, w, h, near, dieSize) {
  const rMin = Math.max(6, dieSize * 1.8), rMax = dieSize * 9, win = Math.round(dieSize * 3);
  const pts = rimPoints(mask, w, h, near[0] - win - rMax - 3, near[1] - win - rMax - 3, near[0] + win + rMax + 3, near[1] + win + rMax + 3);
  if (pts.length < 20) return null;
  let best = null;
  for (let r = rMin; r <= rMax; r += Math.max(1, r * 0.05)) {
    const v = vote(pts, Math.round(near[0]), Math.round(near[1]), win, r); if (!v) continue;
    const inl = onCircle(pts, v.x, v.y, r), cov = coverage(inl, v.x, v.y);
    if (!best || cov > best.cov + 0.03 || (cov > best.cov - 0.03 && r > best.r && cov >= 0.45)) best = { x: v.x, y: v.y, r, cov, n: inl.length };
  }
  if (!best || best.cov < 0.3) return best && { ...best, ok: false };
  let inl = onCircle(pts, best.x, best.y, best.r);
  const f = inl.length >= 12 ? fitCircle(inl) : null;
  if (f && Math.abs(f.r - best.r) < best.r * 0.25 && Math.hypot(f.x - best.x, f.y - best.y) < best.r * 0.3) { best.x = f.x; best.y = f.y; best.r = f.r; inl = onCircle(pts, best.x, best.y, best.r); best.cov = coverage(inl, best.x, best.y); }
  return { ...best, ok: best.cov >= 0.45, fill: best.cov };
}

// How much of a circle of radius r around (x, y) has rim on it: used to spot a lifted
// cup, which looks bigger from above because it's closer to the camera.
// The cup's own colour, read from the band just inside its rim when it comes down (a hand on
// top rarely covers that band). ok = different enough from the table to trace the cup by colour.
export function cupModel(img, bg, x, y, R) {
  const c = ycc(img), w = c.w, h = c.h, U = [], V = [], Y = [], tU = [], tV = [], tY = [];
  for (let yy = Math.max(0, Math.floor(y - R)); yy < Math.min(h, Math.ceil(y + R)); yy++) for (let xx = Math.max(0, Math.floor(x - R)); xx < Math.min(w, Math.ceil(x + R)); xx++) {
    const d = Math.hypot(xx - x, yy - y) / R; if (d < 0.8 || d > 0.95) continue;
    const i = yy * w + xx; U.push(c.Un[i]); V.push(c.Vn[i]); Y.push(c.Y[i]); tU.push(bg.Un[i]); tV.push(bg.Vn[i]); tY.push(bg.Y[i]);
  }
  if (U.length < 20) return { ok: false };
  const m = { Un: median(U), Vn: median(V), Y: median(Y) }, tab = { Un: median(tU), Vn: median(tV), Y: median(tY) };
  const sep = Math.abs(m.Un - tab.Un) + Math.abs(m.Vn - tab.Vn), dY = Math.abs(m.Y - tab.Y) / Math.max(40, m.Y);
  const chroma = Math.abs(m.Un) + Math.abs(m.Vn) >= 14;
  // white/grey/black cups: rims and tops shine, so allow much brighter; keep the colour range tight (skin isn't grey)
  return { ...m, T: chroma ? Math.max(8, Math.min(26, sep * 0.45)) : 12, hi: chroma ? 0 : 0.6, sep, dY, ok: chroma ? sep >= 16 : dY >= 0.3 };
}
// Outer edge of the cup-coloured patch: walk out from the centre in 48 directions and mark
// where the colour ends (specks inside don't count; a hand on top isn't cup-coloured so it
// can't push the edge out). Then fit a circle to those edge points, dropping misfits
// (an arm crossing the rim). Returns the fitted radius and how much of the rim agreed.
export function cupPatch(cm, w, h, x, y, R) {
  const pts = [], step = 0.5, gap = Math.max(3, R * 0.12);
  for (let b = 0; b < 48; b++) {
    const a = (b / 48) * 2 * Math.PI, ux = Math.cos(a), uy = Math.sin(a); let last = 0, off = 0;
    for (let r = R * 0.35; r <= R * 1.6; r += step) {
      const px = Math.round(x + ux * r), py = Math.round(y + uy * r);
      if (px < 0 || py < 0 || px >= w || py >= h) break;
      if (cm[py * w + px]) { last = r; off = 0; } else if (last && (off += step) > gap) break;
    }
    if (last > R * 0.5) pts.push({ x: x + ux * last, y: y + uy * last, b });
  }
  if (pts.length < 20) return { r: 0, x, y, cov: 0, sec: 0 };
  let fit = fitCircle(pts), inl = pts;
  for (let it = 0; it < 3 && fit; it++) {
    const tol = Math.max(1.5, fit.r * 0.06);
    inl = pts.filter(p => Math.abs(Math.hypot(p.x - fit.x, p.y - fit.y) - fit.r) < tol);
    if (inl.length < 12) return { r: 0, x, y, cov: 0, sec: 0 };
    fit = fitCircle(inl);
  }
  if (!fit) return { r: 0, x, y, cov: 0, sec: 0 };
  const sec = new Uint8Array(8); for (const p of inl) sec[Math.floor(p.b / 6)] = 1;
  return { r: fit.r, x: fit.x, y: fit.y, cov: inl.length / 48, sec: sec.reduce((a, c) => a + c, 0) };
}
// Did the cup come up off the table? A lifted cup is closer to the camera, so its coloured patch
// is bigger all the way round. base = the patch's radius when the cup came down.
export function liftCheck(cm, w, h, x, y, R, base = R) {
  const P = cupPatch(cm, w, h, x, y, R), k = P.r / base;
  return { ...P, k, lifted: P.cov >= 0.5 && P.sec >= 6 && k >= 1.09 && k <= 1.5 };
}
export function rimCoverage(mask, w, h, x, y, r) {
  const pts = rimPoints(mask, w, h, x - r * 1.2, y - r * 1.2, x + r * 1.2, y + r * 1.2);
  return coverage(onCircle(pts, x, y, r), x, y);
}

// Follow the cup from frame to frame (radius known). pred = where it should be now.
export function trackCup(mask, w, h, pred, R) {
  const win = Math.round(R * 0.65 + 5);
  const pts = rimPoints(mask, w, h, pred[0] - win - R * 1.3, pred[1] - win - R * 1.3, pred[0] + win + R * 1.3, pred[1] + win + R * 1.3);
  const v = pts.length >= 10 ? vote(pts, Math.round(pred[0]), Math.round(pred[1]), win, R) : null;
  if (!v) return { x: pred[0], y: pred[1], cov: 0, fill: 0 };
  let [x, y] = [v.x, v.y];
  for (let k = 0; k < 2; k++) { const inl = onCircle(pts, x, y, R); if (inl.length < 6) break; [x, y] = refineCentre(inl, x, y, R); }
  const cov = coverage(onCircle(pts, x, y, R), x, y);
  return { x, y, cov, fill: cov };
}

// ---------- browser plumbing ----------
export class See {
  constructor(video, workW = 320) {
    this.video = video; this.workW = workW; this.stream = null; this.audio = null; this.facing = 'environment'; this.mirror = false;
    this.wc = document.createElement('canvas'); this.wx = this.wc.getContext('2d', { willReadFrequently: true });
    this.cc = document.createElement('canvas'); this.cxx = this.cc.getContext('2d', { willReadFrequently: true });
    this.lastVT = -1; this.frames = 0; this.seen = 0; this.frameT = 0;
    // count real camera frames (a live video's currentTime moves on every screen refresh)
    this.rvfc = 'requestVideoFrameCallback' in HTMLVideoElement.prototype;
    if (this.rvfc) {
      const cb = (now, meta) => { this.frames++; this.frameT = (meta.captureTime ?? meta.expectedDisplayTime ?? now) / 1000; video.requestVideoFrameCallback(cb); };
      video.requestVideoFrameCallback(cb);
    }
  }
  async start(facing = this.facing, withMic = false) {
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error('insecure'), { name: 'Insecure' });
    this.stop();
    const video = { facingMode: facing, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } };
    let s;
    if (withMic) { try { s = await navigator.mediaDevices.getUserMedia({ video, audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } }); } catch (e) { if (e.name === 'NotAllowedError' || e.name === 'NotFoundError') s = null; else throw e; } }
    if (!s) s = await navigator.mediaDevices.getUserMedia({ video, audio: false });
    this.stream = s;
    const v = this.video; v.srcObject = new MediaStream(s.getVideoTracks()); v.muted = true; v.playsInline = true;
    await v.play();
    if (!v.videoWidth) await new Promise(r => v.addEventListener('loadedmetadata', r, { once: true }));
    const real = s.getVideoTracks()[0]?.getSettings?.().facingMode;
    this.facing = facing; this.mirror = (real || facing) === 'user';
    this.audio = s.getAudioTracks().length ? new MediaStream(s.getAudioTracks()) : null;
    this.lastVT = -1;
  }
  stop() { this.stream?.getTracks().forEach(t => t.stop()); this.stream = null; this.audio = null; }
  get ready() { return this.video.readyState >= 2 && this.video.videoWidth > 0; }
  get vw() { return this.video.videoWidth || 1280; }
  get vh() { return this.video.videoHeight || 720; }
  get workH() { return Math.round(this.workW * this.vh / this.vw); }
  get scale() { return this.vw / this.workW; } // camera px per work px
  get dims() { return this.vw + 'x' + this.vh; }  // changes if the phone rotates the camera feed
  // true once per new camera picture; frameT = when it was captured (seconds)
  newFrame() {
    if (this.rvfc) { if (this.frames === this.seen) return false; this.seen = this.frames; return true; }
    const vt = this.video.currentTime; if (vt === this.lastVT) return false; this.lastVT = vt; this.frameT = performance.now() / 1000; return true;
  }
  // small frame in screen orientation (mirrored for the selfie camera)
  frame() {
    const w = this.workW, h = this.workH;
    if (this.wc.width !== w || this.wc.height !== h) { this.wc.width = w; this.wc.height = h; }
    this.wx.save(); this.wx.imageSmoothingEnabled = true; this.wx.imageSmoothingQuality = 'high';
    if (this.mirror) { this.wx.translate(w, 0); this.wx.scale(-1, 1); }
    this.wx.drawImage(this.video, 0, 0, w, h); this.wx.restore();
    return this.wx.getImageData(0, 0, w, h);
  }
  // full-resolution crop around a point given in work coords; out = crop size in px
  crop(cx, cy, half, out = 112) {
    const s = this.scale, w = out;
    if (this.cc.width !== w || this.cc.height !== w) { this.cc.width = w; this.cc.height = w; }
    let sx = (cx - half) * s; const sy = (cy - half) * s, sw = 2 * half * s;
    this.cxx.save();
    if (this.mirror) { sx = this.vw - (cx + half) * s; this.cxx.translate(w, 0); this.cxx.scale(-1, 1); }
    this.cxx.fillStyle = '#000'; this.cxx.fillRect(0, 0, w, w);
    this.cxx.drawImage(this.video, sx, sy, sw, sw, 0, 0, w, w); this.cxx.restore();
    return this.cxx.getImageData(0, 0, w, w);
  }
}
