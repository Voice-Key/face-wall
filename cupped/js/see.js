// What the camera sees: the empty table, the die and its pips, and the cup.
// The pure functions work on { data, width, height } RGBA images, so Node tests can
// feed them rendered frames. The See class at the bottom does the browser plumbing.

// ---------- colour helpers ----------
// Y (brightness) and two colour channels, per pixel, as Float32Arrays
export function ycc(img) {
  const n = img.width * img.height, d = img.data, Y = new Float32Array(n), U = new Float32Array(n), V = new Float32Array(n);
  for (let i = 0, k = 0; i < n; i++, k += 4) {
    const r = d[k], g = d[k + 1], b = d[k + 2];
    Y[i] = 0.299 * r + 0.587 * g + 0.114 * b; U[i] = b - Y[i]; V[i] = r - Y[i];
  }
  return { Y, U, V, w: img.width, h: img.height };
}
const median = a => { const s = Float32Array.from(a).sort(), m = s.length >> 1; return s.length ? (s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2) : 0; };

// ---------- empty-table model ----------
export class Background {
  constructor() { this.n = 0; this.Y = null; }
  reset() { this.n = 0; this.Y = null; }
  add(img) {
    const c = ycc(img);
    if (!this.Y || this.w !== c.w || this.h !== c.h) { this.Y = new Float32Array(c.Y.length); this.U = new Float32Array(c.Y.length); this.V = new Float32Array(c.Y.length); this.n = 0; this.w = c.w; this.h = c.h; }
    this.n++; const k = 1 / this.n;
    for (let i = 0; i < c.Y.length; i++) { this.Y[i] += (c.Y[i] - this.Y[i]) * k; this.U[i] += (c.U[i] - this.U[i]) * k; this.V[i] += (c.V[i] - this.V[i]) * k; }
  }
  get ready() { return this.n >= 4; }
}

// Pixels that aren't the empty table. Handles the phone's auto-exposure (whole frame
// brighter/darker) and soft shadows (darker but same colour).
export function foreground(img, bg, o = {}) {
  const c = ycc(img), n = c.Y.length, w = c.w, h = c.h;
  const CT = o.chroma ?? 16;
  // colour compared as a share of brightness, so a shadow (same colour, darker) matches
  const dcAt = i => 128 * (Math.abs(c.U[i] / (c.Y[i] + 24) - bg.U[i] / (bg.Y[i] + 24)) + Math.abs(c.V[i] / (c.Y[i] + 24) - bg.V[i] / (bg.Y[i] + 24)));
  // exposure gain from pixels whose colour matches the table
  const r = [];
  for (let i = 0; i < n; i += 7) if (dcAt(i) < CT && bg.Y[i] > 20) r.push(c.Y[i] / bg.Y[i]);
  const gain = r.length > 50 ? median(r) : 1;
  const m = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const y0 = bg.Y[i] * gain + 1, ratio = (c.Y[i] + 1) / y0;
    m[i] = (dcAt(i) > CT || ratio > 1.3 || ratio < 0.45) ? 1 : 0;
  }
  return { mask: open3(m, w, h), w, h, gain };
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

// The blob most like a die sitting on its own: small, square-ish, solid.
export function findDie(list, o = {}) {
  const { near = null, size = null, maxArea = 2500 } = o;
  let best = null, bs = -1e9;
  for (const b of list) {
    if (b.area < 12 || b.area > maxArea) continue;
    const fill = b.area / (b.bw * b.bh), asp = b.bw / b.bh;
    if (fill < 0.5 || asp < 0.55 || asp > 1.8) continue;
    let s = fill * 2 - Math.abs(Math.log(asp));
    if (size) s -= Math.abs(Math.log(Math.sqrt(b.area) / size)) * 2;
    if (near) s -= Math.hypot(b.cx - near[0], b.cy - near[1]) / 40;
    if (s > bs) { bs = s; best = b; }
  }
  return best;
}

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
  const body = []; for (let i = 0; i < n; i++) if (inner[i]) body.push(c.Y[i]);
  const yb = median(body);
  const dark = yb > 100, D = Math.max(28, (dark ? yb : 255 - yb) * 0.3);
  const pm = new Uint8Array(n);
  for (let i = 0; i < n; i++) if (inner[i]) pm[i] = dark ? (c.Y[i] < yb - D ? 1 : 0) : (c.Y[i] > yb + D ? 1 : 0);
  const P = blobs(pm, w, h, 2).list.filter(b => {
    const f = b.area / area, asp = b.bw / b.bh;
    return f > 0.003 && f < 0.13 && asp > 0.4 && asp < 2.5;
  });
  // two pips blurred together count as two
  const med = P.length ? median(P.map(b => b.area)) : 0;
  let count = 0; const pips = [];
  for (const b of P) { const k = P.length < 6 && b.area > 2.1 * med && P.length > 1 ? 2 : 1; count += k; pips.push({ x: b.cx, y: b.cy, k }); }
  const cx = die.cx, cy = die.cy;
  return { n: count, pips, die: { cx, cy, size }, ok: count >= 1 && count <= 6 };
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
export function integral(mask, w, h) {
  const I = new Int32Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) { let row = 0; for (let x = 0; x < w; x++) { row += mask[y * w + x]; I[(y + 1) * (w + 1) + x + 1] = I[y * (w + 1) + x + 1] + row; } }
  return I;
}
function boxFrac(I, w, h, x, y, r) {
  const x0 = Math.max(0, Math.round(x - r)), y0 = Math.max(0, Math.round(y - r)), x1 = Math.min(w, Math.round(x + r)), y1 = Math.min(h, Math.round(y + r));
  if (x1 <= x0 || y1 <= y0) return 0;
  const W = w + 1, s = I[y1 * W + x1] - I[y0 * W + x1] - I[y1 * W + x0] + I[y0 * W + x0];
  return s / ((2 * r) * (2 * r)); // off-screen parts count as empty
}
const RING = Array.from({ length: 48 }, (_, i) => [Math.cos(i * Math.PI / 24), Math.sin(i * Math.PI / 24)]);
function ringFrac(mask, w, h, x, y, r) {
  let s = 0;
  for (const [cx, cy] of RING) { const px = Math.round(x + cx * r), py = Math.round(y + cy * r); if (px >= 0 && py >= 0 && px < w && py < h) s += mask[py * w + px]; }
  return s / RING.length;
}
// The cup is a solid disc of "not table"; the arm leaves it on one side only.
export function cupScore(mask, I, w, h, x, y, r) { return boxFrac(I, w, h, x, y, r * 0.7) - ringFrac(mask, w, h, x, y, r * 1.22); }

// Find the cup that just came down over the die: its centre and radius.
export function findCup(mask, w, h, near, dieSize) {
  const I = integral(mask, w, h);
  let best = null;
  for (let r = dieSize * 1.6; r <= dieSize * 9; r += Math.max(0.5, dieSize * 0.15)) {
    const span = Math.min(r * 0.8, dieSize * 3), step = Math.max(1, span / 6);
    for (let y = near[1] - span; y <= near[1] + span; y += step) for (let x = near[0] - span; x <= near[0] + span; x += step) {
      const fill = boxFrac(I, w, h, x, y, r * 0.7); if (fill < 0.88) continue;
      const s = fill - ringFrac(mask, w, h, x, y, r * 1.22) + r / dieSize * 0.012; // slight preference for the larger fit
      if (!best || s > best.s) best = { x, y, r, s, fill };
    }
  }
  return best;
}

// Follow the cup from one frame to the next. pred = where it should be now.
export function trackCup(mask, w, h, pred, R) {
  const I = integral(mask, w, h), win = Math.round(R * 0.65 + 5);
  let bx = pred[0], by = pred[1], bs = -9;
  const px = Math.round(pred[0]), py = Math.round(pred[1]);
  const S = new Map();
  for (let y = py - win; y <= py + win; y += 2) for (let x = px - win; x <= px + win; x += 2) {
    const s = cupScore(mask, I, w, h, x, y, R); if (s > bs) { bs = s; bx = x; by = y; }
  }
  // refine around the coarse best at 1 px, then sub-pixel by parabola
  const sc = (x, y) => { const k = x * 10007 + y; if (!S.has(k)) S.set(k, cupScore(mask, I, w, h, x, y, R)); return S.get(k); };
  for (let it = 0; it < 3; it++) {
    let mx = bx, my = by, ms = sc(bx, by);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) { const s = sc(bx + dx, by + dy); if (s > ms) { ms = s; mx = bx + dx; my = by + dy; } }
    if (mx === bx && my === by) break; bx = mx; by = my;
  }
  const par = (a, b, c) => { const d = a - 2 * b + c; return d < 0 ? Math.max(-0.5, Math.min(0.5, 0.5 * (a - c) / d)) : 0; };
  const s0 = sc(bx, by);
  let x = bx + par(sc(bx - 1, by), s0, sc(bx + 1, by)), y = by + par(sc(bx, by - 1), s0, sc(bx, by + 1));
  // sharpen: find the rim along rays and fit the circle (rays through the arm are skipped)
  for (let it = 0; it < 2; it++) { const e = rimFit(mask, w, h, x, y, R); if (!e) break; x += e[0]; y += e[1]; }
  return { x, y, score: s0, fill: boxFrac(I, w, h, x, y, R * 0.7) };
}
const RAYS = Array.from({ length: 64 }, (_, i) => [Math.cos(i * Math.PI / 32), Math.sin(i * Math.PI / 32)]);
function rimFit(mask, w, h, x, y, R) {
  const at = (px, py) => { const ix = Math.round(px), iy = Math.round(py); return ix >= 0 && iy >= 0 && ix < w && iy < h ? mask[iy * w + ix] : 0; };
  const pts = [];
  for (const [ux, uy] of RAYS) {
    let r = R * 0.75, edge = -1;
    for (; r < R * 1.3; r += 0.5) if (!at(x + ux * r, y + uy * r)) { edge = r - 0.25; break; }
    if (edge > 0 && Math.abs(edge - R) < R * 0.2) pts.push([ux, uy, edge]);
  }
  if (pts.length < 20) return null;
  const mr = pts.reduce((s, p) => s + p[2], 0) / pts.length;
  let dx = 0, dy = 0; for (const [ux, uy, r] of pts) { dx += (r - mr) * ux; dy += (r - mr) * uy; }
  return [2 * dx / pts.length, 2 * dy / pts.length];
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
  // true once per new camera picture; frameT = when it was captured (seconds)
  newFrame() {
    if (this.rvfc) { if (this.frames === this.seen) return false; this.seen = this.frames; return true; }
    const vt = this.video.currentTime; if (vt === this.lastVT) return false; this.lastVT = vt; this.frameT = performance.now() / 1000; return true;
  }
  // small frame in screen orientation (mirrored for the selfie camera)
  frame() {
    const w = this.workW, h = this.workH;
    if (this.wc.width !== w || this.wc.height !== h) { this.wc.width = w; this.wc.height = h; }
    this.wx.save();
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
