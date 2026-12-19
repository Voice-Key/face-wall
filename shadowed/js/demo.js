// A pretend person for "Preview without a camera" (and for tests): moves around like someone playing with
// their shadow, and hands the app the same landmarks + body mask the real tracker would.
import { poseFigure, drawFigure, spec, mixSpec, seg } from './figure.js?v=1';

const TAU = Math.PI * 2;

function pose(t) {
  // a 12 s loop of things people do in front of a shadow
  const k = t % 12, s = spec();
  s.x = 0.35 * Math.sin(t * TAU / 9);
  const step = Math.sin(t * TAU * 0.9) * 0.18 * (Math.abs(Math.cos(t * TAU / 9)) < 0.5 ? 1 : 0.3);
  s.ll = [-0.05 - Math.max(0, step), -0.03]; s.rl = [0.05 + Math.max(0, -step), 0.03];
  let arm = {};
  if (k < 3) { const u = seg(k, 0, 0.8) * (1 - seg(k, 2.2, 3)); arm = { la: [-0.1 - 2.6 * u, -0.05 - 2.9 * u], ra: [0.1 + 2.6 * u, 0.05 + 2.9 * u] }; }
  else if (k < 6) { const u = seg(k, 3, 3.5) * (1 - seg(k, 5.5, 6)), f = Math.sin((k - 3) * TAU * 1.3); arm = { la: [-0.1 - 1.45 * u, -0.05 - (1.5 + 0.6 * f) * u], ra: [0.1 + 1.45 * u, 0.05 + (1.5 - 0.6 * f) * u] }; }
  else if (k < 9) { const u = seg(k, 6, 6.6) * (1 - seg(k, 8.4, 9)); arm = { ra: [0.1 + 1.5 * u, 0.05 + 1.5 * u], la: [-0.1 - 0.4 * u, -0.05 + 1.0 * u] }; s.lean = 0.15 * u; }
  else { const u = seg(k, 9, 9.5) * (1 - seg(k, 11.4, 12)), f = Math.sin((k - 9) * TAU * 1.8); arm = { ra: [0.1 + 2.2 * u, 0.05 + (2.9 + 0.5 * f) * u] }; s.tilt = 0.1 * f * u; }
  return mixSpec(s, { ...s, ...arm }, 1);
}

// MediaPipe landmark ids <- figure keys. The pretend person faces the camera, so their left is image right.
const MAP = { 11: 'rS', 12: 'lS', 13: 'rE', 14: 'lE', 15: 'rW', 16: 'lW', 19: 'rP', 20: 'lP', 23: 'rH', 24: 'lH', 25: 'rK', 26: 'lK', 27: 'rA', 28: 'lA', 29: 'rA', 30: 'lA', 31: 'rF', 32: 'lF' };

export class Demo {
  constructor(w = 448, h = 252) {
    this.w = w; this.h = h; this.last = -1;
    this.c = document.createElement('canvas'); this.c.width = w; this.c.height = h;
    this.x = this.c.getContext('2d', { willReadFrequently: true });
  }
  frame(t) {
    if (t - this.last < 1 / 30 - 1e-4) return null; // a 30 fps "camera"
    this.last = t;
    const { w, h } = this, T = h * 0.2;
    const F = poseFigure(pose(t), { x: w / 2, y: h * 0.56 }, T);
    const lm = Array.from({ length: 33 }, () => ({ x: 0, y: 0, v: 0.05 }));
    const set = (i, p) => { lm[i] = { x: p.x / w, y: p.y / h, v: 0.98 }; };
    for (const i in MAP) set(+i, F.P[MAP[i]]);
    set(0, { x: F.P.head.x, y: F.P.head.y + 0.05 * T });
    set(7, { x: F.P.head.x + 0.15 * T, y: F.P.head.y }); set(8, { x: F.P.head.x - 0.15 * T, y: F.P.head.y });
    const x = this.x; x.clearRect(0, 0, w, h); x.fillStyle = '#fff'; x.strokeStyle = '#fff'; drawFigure(x, F, 1.12);
    const d = x.getImageData(0, 0, w, h).data, mask = new Float32Array(w * h);
    for (let i = 0, j = 3; i < mask.length; i++, j += 4) mask[i] = d[j] / 255;
    return { w, h, people: [{ lm, mask, mw: w, mh: h }], pixels: () => ({ data: new Uint8ClampedArray(w * h * 4).fill(140), width: w, height: h }) };
  }
}
