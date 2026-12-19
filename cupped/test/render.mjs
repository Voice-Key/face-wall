// Tiny anti-aliased rasteriser for test images: tables, dice, cups, hands, shadows.
import { PIPS } from '../js/die.js';

export function makeImg(w, h) { return { data: new Uint8ClampedArray(w * h * 4), width: w, height: h }; }
let seed = 1; export const reseed = s => { seed = s; }; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const gauss = () => { let u = 0; for (let i = 0; i < 6; i++) u += rnd(); return u - 3; };
const cov = d => Math.max(0, Math.min(1, 0.5 - d)); // signed distance → pixel coverage

function paint(img, x0, y0, x1, y1, f) {
  const { width: w, height: h, data } = img;
  for (let y = Math.max(0, Math.floor(y0)); y < Math.min(h, Math.ceil(y1)); y++) for (let x = Math.max(0, Math.floor(x0)); x < Math.min(w, Math.ceil(x1)); x++) {
    const r = f(x + 0.5, y + 0.5); if (!r) continue; const [c, a] = r; if (a <= 0) continue;
    const k = (y * w + x) * 4; for (let j = 0; j < 3; j++) data[k + j] = data[k + j] * (1 - a) + c[j] * a; data[k + 3] = 255;
  }
}
export const TABLES = { wood: [150, 98, 58], walnut: [86, 56, 36], grey: [92, 94, 98], felt: [40, 110, 70], beige: [196, 178, 150], black: [28, 28, 30] };
export function table(img, kind = 'wood', ox = 0, oy = 0) {
  const base = TABLES[kind], { width: w, height: h, data } = img;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const X = x - ox, Y = y - oy;
    const grain = kind === 'wood' || kind === 'walnut' ? Math.sin(Y * 0.35 + Math.sin(X * 0.02) * 3) * 10 + Math.sin(X * 0.9 + Y * 0.13) * 4 : (kind === 'beige' ? Math.sin(X * 0.7) * Math.cos(Y * 0.6) * 5 : 0);
    const v = 1 + (x / w - 0.5) * 0.12 - (y / h - 0.5) * 0.08, k = (y * w + x) * 4;
    for (let j = 0; j < 3; j++) data[k + j] = base[j] * v + grain; data[k + 3] = 255;
  }
}
// top face of a die seen from above
export function drawDie(img, { x, y, size, rot = 0, n = 1, body = [244, 242, 236], pip = [22, 22, 26], light = 1, glare = null }) {
  const hs = size / 2, rr = hs * 0.18, c = Math.cos(rot), s = Math.sin(rot), pr = hs * 0.19, off = hs * 0.52;
  const pips = PIPS[n].map(([u, v]) => [x + (u * off) * c - (v * off) * s, y + (u * off) * s + (v * off) * c]);
  const R = hs * 1.5;
  paint(img, x - R, y - R, x + R, y + R, (px, py) => {
    const dx = px - x, dy = py - y, qx = Math.abs(dx * c + dy * s), qy = Math.abs(-dx * s + dy * c);
    const ax = Math.max(qx - (hs - rr), 0), ay = Math.max(qy - (hs - rr), 0);
    const d = Math.hypot(ax, ay) + Math.min(Math.max(qx - (hs - rr), qy - (hs - rr)), 0) - rr;
    const a = cov(d); if (!a) return null;
    let col = body.map(v => v * light * (0.92 + 0.08 * (1 - (dx + dy) / (2 * hs))));
    for (const [cx, cy] of pips) { const pa = cov(Math.hypot(px - cx, py - cy) - pr); if (pa) col = col.map((v, j) => v * (1 - pa) + pip[j] * light * pa); }
    if (glare) { const [gx, gy, gr, ga] = glare, dd = Math.hypot((px - x - gx * hs) / 1.6, py - y - gy * hs) / (gr * hs); if (dd < 1) { const k = ga * (1 - dd * dd); col = col.map(v => v * (1 - k) + 255 * k); } }
    return [col, a];
  });
}
// an upside-down cup seen from above: rim disc, a lighter base disc on top, a rim edge
export function drawCup(img, { x, y, r, color = [205, 32, 44] }) {
  paint(img, x - r - 2, y - r - 2, x + r + 2, y + r + 2, (px, py) => {
    const d = Math.hypot(px - x, py - y), a = cov(d - r); if (!a) return null;
    let k = 0.75 + 0.25 * (1 - d / r); if (d < 0.68 * r) k = 1.05; if (Math.abs(d - r * 0.95) < r * 0.04) k = 1.25;
    return [color.map(v => Math.min(255, v * k)), a];
  });
}
export function drawShadow(img, { x, y, r, k = 0.55 }) {
  paint(img, x - r - 3, y - r - 3, x + r + 3, y + r + 3, (px, py) => { const a = cov(Math.hypot(px - x, py - y) - r) * (1 - k); return a ? [[0, 0, 0], a] : null; });
}
export function drawArm(img, { hx, hy, ax, ay, r, skin = [214, 160, 128] }) {
  const L = Math.hypot(ax - hx, ay - hy) || 1, ux = (ax - hx) / L, uy = (ay - hy) / L;
  paint(img, Math.min(hx, ax) - r * 1.6, Math.min(hy, ay) - r * 1.6, Math.max(hx, ax) + r * 1.6, Math.max(hy, ay) + r * 1.6, (px, py) => {
    const t = Math.max(0, Math.min(L, (px - hx) * ux + (py - hy) * uy)), d = Math.hypot(px - hx - ux * t, py - hy - uy * t) - r * 0.75;
    const dh = Math.hypot((px - hx) / 1.0, (py - hy) / 1.25) - r; // the hand
    const a = Math.max(cov(d), cov(dh)); return a ? [skin.map(v => v * (0.9 + 0.1 * Math.sin(px * 0.3))), a] : null;
  });
}
export function finish(img, { gain = 1, sigma = 3, blur = false } = {}) {
  const { width: w, height: h, data } = img;
  if (blur) { const src = Uint8ClampedArray.from(data); for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) for (let j = 0; j < 3; j++) { let s = 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) s += src[((y + dy) * w + x + dx) * 4 + j]; data[(y * w + x) * 4 + j] = s / 9; } }
  for (let i = 0; i < data.length; i += 4) for (let j = 0; j < 3; j++) data[i + j] = data[i + j] * gain + gauss() * sigma;
}

// A hand resting on top of the cup, seen from above: palm over the cup, fingers reaching
// past the rim, arm off the bottom edge. Colour can be made to match the table.
export function drawHandTop(img, { x, y, r, skin = [214, 160, 128], armTo = null }) {
  const H = img.height, ax = armTo ? armTo[0] : x + r * 0.6, ay = armTo ? armTo[1] : H + r;
  const caps = [[x + r * 0.05, y + r * 0.12, ax, ay, r * 0.42]]; // forearm + wrist
  for (const [dx, len] of [[-0.42, 0.95], [-0.14, 1.08], [0.14, 1.05], [0.4, 0.9]]) caps.push([x + dx * r, y - r * 0.05, x + dx * r * 1.15, y - r * len, r * 0.11]);
  caps.push([x - r * 0.35, y + r * 0.15, x - r * 0.85, y - r * 0.2, r * 0.13]); // thumb
  const x0 = Math.min(x - r * 1.2, ax - r), x1 = Math.max(x + r * 1.2, ax + r), y0 = y - r * 1.25, y1 = Math.max(ay, y + r);
  paint(img, x0, y0, x1, y1, (px, py) => {
    let d = Math.hypot((px - x) / 1.0, (py - y - r * 0.05) / 0.85) - r * 0.52; // palm
    for (const [hx, hy, tx, ty, rr] of caps) { const L = Math.hypot(tx - hx, ty - hy) || 1, ux = (tx - hx) / L, uy = (ty - hy) / L, t = Math.max(0, Math.min(L, (px - hx) * ux + (py - hy) * uy)); d = Math.min(d, Math.hypot(px - hx - ux * t, py - hy - uy * t) - rr); }
    const a = cov(d); return a ? [skin.map(v => v * (0.94 + 0.06 * Math.sin(px * 0.21 + py * 0.17))), a] : null;
  });
}
// 2x2 average: full-res frame -> work frame
export function half(img) {
  const w = img.width >> 1, h = img.height >> 1, o = makeImg(w, h), s = img.data, d = o.data, W = img.width;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let j = 0; j < 4; j++) { const k = ((2 * y) * W + 2 * x) * 4 + j; d[(y * w + x) * 4 + j] = j === 3 ? 255 : (s[k] + s[k + 4] + s[k + W * 4] + s[k + W * 4 + 4]) / 4; }
  return o;
}
// A see-through cup (training mode): solid rim, faintly tinted inside so the die shows through.
export function drawClearCup(img, { x, y, r, color = [170, 200, 230] }) {
  paint(img, x - r - 2, y - r - 2, x + r + 2, y + r + 2, (px, py) => {
    const d = Math.hypot(px - x, py - y), a = cov(d - r); if (!a) return null;
    if (d > r * 0.88) return [color.map(v => Math.min(255, v * 1.1)), a * 0.95];
    return [color, a * 0.18];
  });
}
