// Everything you see: Hollow Manor, the Mourner statues, teammates, glass-eye relics, the gate and the flashlight.
// All textures are painted in code on canvases, so the game ships with no image files.
import * as THREE from 'three';
import { GRID, W, H, CELL, WALL_H, ROOMS, ch, center, roomAt, rng } from './map.js';

const TAU = Math.PI * 2;

// ---------- painted textures ----------
function canvas(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
}
function noise(g, w, h, amt, R) {
  const im = g.getImageData(0, 0, w, h), d = im.data;
  for (let i = 0; i < d.length; i += 4) { const n = (R() - 0.5) * amt; d[i] += n; d[i + 1] += n; d[i + 2] += n; }
  g.putImageData(im, 0, 0);
}
function wallpaperTex() {
  const R = rng(11);
  return canvas(256, 512, (g, w, h) => {
    const split = h * 0.64;
    g.fillStyle = '#d8d0c4'; g.fillRect(0, 0, w, split);
    // damask: stripes + repeating lily shapes
    for (let x = 0; x < w; x += 32) { g.fillStyle = 'rgba(80,60,40,.08)'; g.fillRect(x, 0, 12, split); }
    g.fillStyle = 'rgba(70,50,35,.22)';
    for (let y = 30; y < split - 10; y += 64) for (let x = 0; x <= w; x += 64) {
      const ox = (y / 64 | 0) % 2 ? 32 : 0, cx = x + ox, cy = y;
      g.beginPath(); g.moveTo(cx, cy - 18); g.bezierCurveTo(cx + 14, cy - 8, cx + 10, cy + 12, cx, cy + 20);
      g.bezierCurveTo(cx - 10, cy + 12, cx - 14, cy - 8, cx, cy - 18); g.fill();
      g.beginPath(); g.arc(cx - 11, cy + 2, 4, 0, TAU); g.arc(cx + 11, cy + 2, 4, 0, TAU); g.fill();
    }
    // water stains and peeling
    for (let i = 0; i < 6; i++) { const x = R() * w, y = R() * split; const gr = g.createRadialGradient(x, y, 2, x, y, 20 + R() * 50); gr.addColorStop(0, 'rgba(60,45,25,.25)'); gr.addColorStop(1, 'rgba(60,45,25,0)'); g.fillStyle = gr; g.fillRect(0, 0, w, split); }
    // dado rail + wood wainscot
    g.fillStyle = '#5a3d25'; g.fillRect(0, split, w, 14);
    g.fillStyle = '#3d2817'; g.fillRect(0, split + 14, w, h - split - 14);
    g.strokeStyle = 'rgba(0,0,0,.45)'; g.lineWidth = 3;
    for (let x = 6; x < w; x += 64) g.strokeRect(x, split + 28, 52, h - split - 64);
    g.fillStyle = 'rgba(255,220,170,.06)'; for (let x = 6; x < w; x += 64) g.fillRect(x + 3, split + 31, 46, 4);
    g.fillStyle = '#22160c'; g.fillRect(0, h - 22, w, 22);
    noise(g, w, h, 18, R);
  });
}
function floorTex() {
  const R = rng(5);
  return canvas(512, 512, (g, w, h) => {
    const rows = 8, rh = h / rows;
    for (let r = 0; r < rows; r++) {
      let x = -R() * 200;
      while (x < w) {
        const len = 140 + R() * 160, tone = 40 + R() * 24;
        g.fillStyle = `rgb(${tone + 22},${tone + 8},${tone - 6})`; g.fillRect(x, r * rh, len, rh);
        for (let k = 0; k < 7; k++) { g.strokeStyle = `rgba(20,10,0,${0.08 + R() * 0.1})`; g.lineWidth = 1; g.beginPath(); const yy = r * rh + R() * rh; g.moveTo(x, yy); g.bezierCurveTo(x + len * .3, yy + R() * 6 - 3, x + len * .6, yy + R() * 6 - 3, x + len, yy); g.stroke(); }
        g.fillStyle = 'rgba(0,0,0,.6)'; g.fillRect(x, r * rh, 2, rh);
        x += len;
      }
      g.fillStyle = 'rgba(0,0,0,.65)'; g.fillRect(0, r * rh, w, 2);
    }
    noise(g, w, h, 14, R);
  });
}
function ceilingTex() {
  const R = rng(9);
  return canvas(256, 256, (g, w, h) => {
    g.fillStyle = '#6b655c'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#3b2a1c'; g.fillRect(0, 0, w, 26); g.fillRect(0, 0, 26, h);
    for (let i = 0; i < 5; i++) { const x = R() * w, y = R() * h, gr = g.createRadialGradient(x, y, 1, x, y, 40); gr.addColorStop(0, 'rgba(40,30,20,.35)'); gr.addColorStop(1, 'rgba(40,30,20,0)'); g.fillStyle = gr; g.fillRect(0, 0, w, h); }
    noise(g, w, h, 22, R);
  });
}
function stoneTex(seed = 3, base = 132) {
  const R = rng(seed);
  return canvas(256, 256, (g, w, h) => {
    g.fillStyle = `rgb(${base},${base - 2},${base - 6})`; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 900; i++) { const v = R() * 60 - 30; g.fillStyle = `rgba(${base + v},${base + v},${base + v - 4},.35)`; g.beginPath(); g.arc(R() * w, R() * h, R() * 6 + 1, 0, TAU); g.fill(); }
    g.strokeStyle = 'rgba(30,28,25,.55)'; g.lineWidth = 1.2;
    for (let i = 0; i < 7; i++) { let x = R() * w, y = R() * h; g.beginPath(); g.moveTo(x, y); for (let k = 0; k < 6; k++) { x += R() * 30 - 15; y += R() * 26; g.lineTo(x, y); } g.stroke(); }
    for (let i = 0; i < 5; i++) { const x = R() * w, y = R() * h, gr = g.createRadialGradient(x, y, 1, x, y, 26); gr.addColorStop(0, 'rgba(60,72,40,.35)'); gr.addColorStop(1, 'rgba(60,72,40,0)'); g.fillStyle = gr; g.fillRect(0, 0, w, h); }
    noise(g, w, h, 26, R);
  });
}
function booksTex() {
  const R = rng(21);
  return canvas(256, 256, (g, w, h) => {
    g.fillStyle = '#2a1a0e'; g.fillRect(0, 0, w, h);
    const shelves = 4, sh = h / shelves;
    for (let s = 0; s < shelves; s++) {
      let x = 4;
      while (x < w - 6) {
        const bw = 6 + R() * 10, bh = sh * (0.6 + R() * 0.32);
        const hue = [8, 20, 35, 120, 210, 0, 280][R() * 7 | 0], l = 18 + R() * 18;
        g.fillStyle = `hsl(${hue},${30 + R() * 30}%,${l}%)`; g.fillRect(x, s * sh + sh - bh - 6, bw, bh);
        g.fillStyle = 'rgba(220,190,120,.35)'; g.fillRect(x + 1, s * sh + sh - bh + 4, bw - 2, 2);
        if (R() < 0.08) { x += 12; continue; } x += bw + 1;
      }
      g.fillStyle = '#4a2f1a'; g.fillRect(0, s * sh + sh - 6, w, 6);
    }
    noise(g, w, h, 16, R);
  });
}
function rugTex(a = '#5e1414', b = '#c79a4a') {
  return canvas(256, 512, (g, w, h) => {
    g.fillStyle = a; g.fillRect(0, 0, w, h);
    g.strokeStyle = b; g.lineWidth = 6; g.strokeRect(12, 12, w - 24, h - 24); g.lineWidth = 2; g.strokeRect(26, 26, w - 52, h - 52);
    g.fillStyle = b; g.globalAlpha = .6;
    for (let y = 70; y < h - 60; y += 80) { g.beginPath(); g.moveTo(w / 2, y - 26); g.lineTo(w / 2 + 34, y); g.lineTo(w / 2, y + 26); g.lineTo(w / 2 - 34, y); g.closePath(); g.fill(); }
    g.globalAlpha = 1; noise(g, w, h, 22, rng(4));
  });
}
function portraitTex(seed) {
  const R = rng(seed);
  return canvas(128, 160, (g, w, h) => {
    const bg = g.createLinearGradient(0, 0, 0, h); bg.addColorStop(0, `hsl(${20 + R() * 30},25%,12%)`); bg.addColorStop(1, '#050403'); g.fillStyle = bg; g.fillRect(0, 0, w, h);
    const cx = w / 2 + (R() - .5) * 10;
    g.fillStyle = `hsl(${R() * 360},20%,10%)`; g.beginPath(); g.ellipse(cx, h * 1.02, 52, 60, 0, 0, TAU); g.fill(); // shoulders
    g.fillStyle = '#c9b49a'; g.beginPath(); g.ellipse(cx, h * .45, 22, 29, 0, 0, TAU); g.fill(); // face
    g.fillStyle = `hsl(${20 + R() * 20},30%,${8 + R() * 14}%)`; g.beginPath(); g.ellipse(cx, h * .36, 26, 20, 0, Math.PI, TAU); g.fill(); // hair
    g.fillStyle = '#000'; const ey = h * .44; // hollow eyes
    g.beginPath(); g.ellipse(cx - 8, ey, 4, 5, 0, 0, TAU); g.ellipse(cx + 8, ey, 4, 5, 0, 0, TAU); g.fill();
    g.strokeStyle = 'rgba(40,10,10,.7)'; g.lineWidth = 2; g.beginPath(); g.moveTo(cx - 7, h * .55); g.lineTo(cx + 7, h * .55); g.stroke();
    if (R() < 0.5) { g.strokeStyle = 'rgba(0,0,0,.6)'; g.lineWidth = 3; g.beginPath(); g.moveTo(R() * w, 0); g.lineTo(R() * w, h); g.stroke(); } // slashed canvas
    noise(g, w, h, 30, R);
  });
}
function skyTex() {
  const R = rng(77);
  return canvas(1024, 512, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#02030a'); gr.addColorStop(.5, '#0b1430'); gr.addColorStop(1, '#1b2340'); g.fillStyle = gr; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(255,255,255,${R() * .8})`; g.fillRect(R() * w, R() * h * .7, R() < .05 ? 2 : 1, R() < .05 ? 2 : 1); }
    for (let i = 0; i < 8; i++) { const x = R() * w, y = h * (.35 + R() * .3); const c = g.createRadialGradient(x, y, 5, x, y, 120); c.addColorStop(0, 'rgba(90,100,130,.25)'); c.addColorStop(1, 'rgba(90,100,130,0)'); g.fillStyle = c; g.fillRect(0, 0, w, h); }
  });
}
function glowTex(color = '255,240,200') {
  const t = canvas(64, 64, (g, w) => { const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, `rgba(${color},1)`); gr.addColorStop(.25, `rgba(${color},.45)`); gr.addColorStop(1, `rgba(${color},0)`); g.fillStyle = gr; g.fillRect(0, 0, w, w); });
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; return t;
}
function irisTex() {
  return canvas(256, 128, (g, w, h) => {
    g.fillStyle = '#eee8dc'; g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(170,30,30,.5)'; g.lineWidth = 1; for (let i = 0; i < 30; i++) { g.beginPath(); const x = Math.random() * w; g.moveTo(x, Math.random() * h); g.quadraticCurveTo(x + 20, h / 2, w * .25, h / 2); g.stroke(); }
    const cx = w * .25, cy = h / 2; // +z of the sphere maps here
    const ir = g.createRadialGradient(cx, cy, 2, cx, cy, 22); ir.addColorStop(0, '#0b2a1f'); ir.addColorStop(.5, '#2f7d5c'); ir.addColorStop(1, '#0e2b20');
    g.fillStyle = ir; g.beginPath(); g.ellipse(cx, cy, 12, 22, 0, 0, TAU); g.fill();
    g.fillStyle = '#000'; g.beginPath(); g.ellipse(cx, cy, 5, 9, 0, 0, TAU); g.fill();
  });
}
// teammates' floating eye badges
export function eyeBadge(state, color) {
  const c = document.createElement('canvas'); c.width = 128; c.height = 64; const g = c.getContext('2d');
  g.fillStyle = 'rgba(8,6,10,.75)'; g.beginPath(); g.roundRect(4, 4, 120, 56, 28); g.fill();
  g.strokeStyle = color; g.lineWidth = 4; g.stroke();
  g.strokeStyle = '#fff'; g.fillStyle = '#fff'; g.lineWidth = 5; g.lineCap = 'round';
  if (state === 'open') { g.beginPath(); g.moveTo(30, 32); g.quadraticCurveTo(64, 6, 98, 32); g.quadraticCurveTo(64, 58, 30, 32); g.stroke(); g.beginPath(); g.arc(64, 32, 9, 0, TAU); g.fill(); }
  else if (state === 'closed') { g.beginPath(); g.moveTo(30, 28); g.quadraticCurveTo(64, 50, 98, 28); g.stroke(); for (const x of [42, 64, 86]) { g.beginPath(); g.moveTo(x, 40 + (x === 64 ? 4 : 0)); g.lineTo(x + (x - 64) * .15, 50 + (x === 64 ? 4 : 0)); g.stroke(); } }
  else { g.globalAlpha = .55; g.beginPath(); g.moveTo(30, 32); g.quadraticCurveTo(64, 6, 98, 32); g.quadraticCurveTo(64, 58, 30, 32); g.stroke(); g.globalAlpha = 1; g.strokeStyle = '#ff5a4e'; g.beginPath(); g.moveTo(44, 14); g.lineTo(84, 50); g.stroke(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function nameTex(name, color) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 64; const g = c.getContext('2d');
  g.font = '700 34px Rubik, system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.lineWidth = 6; g.strokeStyle = 'rgba(0,0,0,.8)'; g.strokeText(name, 128, 32); g.fillStyle = color; g.fillText(name, 128, 32);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

// ---------- quad builder (one draw call per material for walls, floors, ceilings) ----------
class Quads {
  constructor() { this.p = []; this.n = []; this.u = []; this.c = []; }
  add(a, b, c, d, n, uv, col) { // a,b,c,d counter-clockwise seen from the normal side
    for (const [v, t] of [[a, uv[0]], [b, uv[1]], [c, uv[2]], [a, uv[0]], [c, uv[2]], [d, uv[3]]]) {
      this.p.push(...v); this.n.push(...n); this.u.push(...t); this.c.push(col.r, col.g, col.b);
    }
  }
  geo() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.u, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    return g;
  }
}

// ---------- the Mourner statue ----------
// Pose = [lean, twist, neckX, neckZ, mouth, crouch, [lShX, lShZ, lEl], [rShX, rShZ, rEl], fingerCurl]
export const POSES = [
  [0.22, 0, 0.62, 0, 0.1, 0, [-2.05, 0.55, -2.2], [-2.05, 0.55, -2.2], 1.5],       // 0 weeping, hands over face
  [0.3, 0, -0.2, 0, 0.8, 0, [-1.5, 0.1, -0.15], [-1.5, 0.1, -0.15], -0.3],         // 1 reaching for you
  [0.5, 0.35, -0.35, 0.12, 1, 0.08, [-2.6, 0.2, -0.4], [-0.9, -0.25, -0.75], 0.6],  // 2 lunging
  [0.1, -0.25, 0.08, 0.5, 0.3, 0, [0.05, 0.15, -0.2], [-1.5, -0.08, 0], -0.2],      // 3 pointing, head cocked
  [0.35, 0, -0.25, 0, 1, 0, [-2.5, -0.6, -0.75], [-2.5, -0.6, -0.75], 0.9],        // 4 clawing (the catch)
  [0.62, 0.15, -0.75, -0.18, 0.6, 0.3, [-1.15, 0.3, -0.3], [-0.95, -0.35, -0.45], 0.7], // 5 creeping low
  [0.05, 0, 0.75, 0.2, 0, 0, [0.02, 0.1, 0], [0.02, 0.1, 0], 0.15],                // 6 mourning, head hung, arms limp
];

let STONE = null, STONE_DARK = null, STONE_HOOD = null;
function stoneMats() {
  if (STONE) return;
  const t = stoneTex(3, 150);
  STONE = new THREE.MeshStandardMaterial({ map: t, bumpMap: t, bumpScale: 2.5, roughness: 0.95, color: 0xa29d91 });
  STONE_HOOD = STONE.clone(); STONE_HOOD.side = THREE.DoubleSide;
  STONE_DARK = new THREE.MeshBasicMaterial({ color: 0x020101 });
}
function robeGeo(pts, folds, seed) {
  const g = new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), 28);
  const p = g.attributes.position, R = rng(seed);
  const ph = R() * 6;
  for (let i = 0; i < p.count; i++) { // fabric folds that deepen toward the hem
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), a = Math.atan2(z, x), r = Math.hypot(x, z);
    const k = 1 + Math.sin(a * folds + ph + y * 2) * 0.08 * (1 - Math.min(1, y / 1.3)) + Math.sin(a * 3 + y * 7) * 0.02;
    p.setX(i, Math.cos(a) * r * k); p.setZ(i, Math.sin(a) * r * k);
  }
  g.computeVertexNormals(); return g;
}

// A Mourner: a tall, gaunt, hooded stone figure (~2 m) with long arms and claw fingers. Faces +z.
export class Statue {
  constructor(variant = 0) {
    stoneMats();
    const g = this.group = new THREE.Group();
    this.root = new THREE.Group(); this.root.scale.setScalar(0.95 + variant * 0.1); g.add(this.root);
    this.root.add(new THREE.Mesh(robeGeo([[0, 0], [0.4, 0], [0.38, 0.1], [0.29, 0.45], [0.21, 0.85], [0.17, 1.0], [0.1, 1.04], [0, 1.05]], 9, 1 + variant * 70), STONE));
    const torso = this.torso = new THREE.Group(); torso.position.y = 0.94; this.root.add(torso);
    torso.add(new THREE.Mesh(robeGeo([[0, -0.12], [0.17, -0.12], [0.18, 0.2], [0.23, 0.52], [0.19, 0.64], [0.07, 0.71], [0, 0.72]], 6, 3 + variant * 50), STONE));
    // shroud over the shoulders
    const shroud = new THREE.Mesh(robeGeo([[0.05, 0.78], [0.2, 0.7], [0.29, 0.55], [0.3, 0.42], [0.26, 0.36]], 11, 9 + variant * 30), STONE_HOOD); torso.add(shroud);
    const neck = this.neck = new THREE.Group(); neck.position.y = 0.7; torso.add(neck);
    const nk = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.06, 0.16, 10), STONE); nk.position.y = 0.07; neck.add(nk);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.14, 22, 18), STONE); head.scale.set(0.82, 1.32, 0.95); head.position.set(0, 0.25, 0.02); neck.add(head);
    // hood: a deep shell with its opening facing forward (+z), so the face sits in shadow
    const hood = new THREE.Mesh(new THREE.SphereGeometry(0.2, 22, 16, Math.PI * 0.75, Math.PI * 1.5, 0, Math.PI * 0.78), STONE_HOOD);
    hood.position.set(0, 0.27, -0.03); hood.scale.set(1, 1.35, 1.2); neck.add(hood);
    // hollow eyes, a long open mouth, a crack down the face
    for (const x of [-0.042, 0.042]) { const e = new THREE.Mesh(new THREE.SphereGeometry(0.03, 12, 10), STONE_DARK); e.scale.set(0.9, 1.5, 0.5); e.position.set(x, 0.29, 0.135); e.rotation.z = x > 0 ? -0.25 : 0.25; neck.add(e); }
    this.mouth = new THREE.Mesh(new THREE.SphereGeometry(0.03, 14, 10), STONE_DARK); this.mouth.position.set(0, 0.17, 0.128); neck.add(this.mouth);
    const crack = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.16, 0.01), STONE_DARK); crack.position.set(0.02, 0.33, 0.14); crack.rotation.z = 0.35; neck.add(crack);
    // arms
    this.arms = [-1, 1].map(side => {
      const sh = new THREE.Group(); sh.position.set(0.23 * side, 0.6, 0.0); torso.add(sh);
      const up = new THREE.Mesh(new THREE.CapsuleGeometry(0.048, 0.36, 4, 10), STONE); up.position.y = -0.21; sh.add(up);
      const el = new THREE.Group(); el.position.y = -0.44; sh.add(el);
      const fo = new THREE.Mesh(new THREE.CapsuleGeometry(0.038, 0.36, 4, 10), STONE); fo.position.y = -0.2; el.add(fo);
      const hand = new THREE.Group(); hand.position.y = -0.42; el.add(hand);
      const palm = new THREE.Mesh(new THREE.SphereGeometry(0.048, 10, 8), STONE); palm.scale.set(1, 1.3, 0.45); hand.add(palm);
      const fingers = [];
      for (let f = 0; f < 4; f++) {
        const k = new THREE.Group(); k.position.set((f - 1.5) * 0.022, -0.05, 0); hand.add(k);
        const len = 0.15 + (f === 1 || f === 2 ? 0.05 : 0);
        const fm = new THREE.Mesh(new THREE.CapsuleGeometry(0.009, len, 3, 6), STONE); fm.position.y = -len / 2 - 0.01; k.add(fm);
        const tip = new THREE.Mesh(new THREE.ConeGeometry(0.008, 0.05, 5), STONE_DARK); tip.rotation.x = Math.PI; tip.position.y = -len - 0.04; k.add(tip);
        fingers.push(k);
      }
      return { sh, el, fingers, side };
    });
    g.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = o.material !== STONE_DARK; } });
    this.pose = -1; this.setPose(0);
  }
  setPose(i) {
    if (i === this.pose) return; this.pose = i;
    const [lean, twist, nx, nz, mouth, crouch, L, Rr, curl] = POSES[i];
    this.torso.rotation.set(lean, twist, 0); this.torso.position.y = 0.94 - crouch;
    this.root.position.z = -lean * 0.15;
    this.neck.rotation.set(nx, 0, nz);
    this.mouth.scale.set(0.9 + mouth * 0.3, 0.6 + mouth * 2.6, 0.45);
    this.mouth.position.y = 0.17 - mouth * 0.03;
    for (const a of this.arms) {
      const p = a.side < 0 ? L : Rr;
      a.sh.rotation.set(p[0], 0, a.side < 0 ? p[1] : -p[1]); // positive = toward the body
      a.el.rotation.set(p[2], 0, 0);
      a.fingers.forEach((f, j) => { f.rotation.set(curl * 0.9, 0, (j - 1.5) * 0.12 * a.side); });
    }
  }
}

// ---------- teammates ----------
export class Avatar {
  constructor(name, color) {
    this.group = new THREE.Group();
    const col = new THREE.Color(color);
    const coat = new THREE.MeshStandardMaterial({ color: col.clone().multiplyScalar(0.22).lerp(new THREE.Color(0x2a2622), 0.5), roughness: 1 });
    const band = new THREE.MeshStandardMaterial({ color: col, roughness: 0.6, emissive: col, emissiveIntensity: 0.15 });
    const skin = new THREE.MeshStandardMaterial({ color: 0xb58d6e, roughness: 0.85 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x16151a, roughness: 1 });
    const M = (geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); return m; };
    this.body = new THREE.Group(); this.group.add(this.body);
    const torso = M(new THREE.CapsuleGeometry(0.19, 0.42, 4, 12), coat, 0, 1.12, 0); torso.scale.set(1.1, 1, 0.75); this.body.add(torso);
    const hips = M(new THREE.CylinderGeometry(0.19, 0.17, 0.2, 12), dark, 0, 0.82, 0); hips.scale.z = 0.8; this.body.add(hips);
    const collar = M(new THREE.TorusGeometry(0.11, 0.035, 8, 16), coat, 0, 1.42, 0); collar.rotation.x = Math.PI / 2; this.body.add(collar);
    this.legs = [-1, 1].map(s => { const l = new THREE.Group(); l.position.set(0.1 * s, 0.78, 0); l.add(M(new THREE.CapsuleGeometry(0.075, 0.55, 4, 8), dark, 0, -0.36, 0)); l.add(M(new THREE.BoxGeometry(0.12, 0.08, 0.24), dark, 0, -0.74, 0.05)); this.body.add(l); return l; });
    this.head = new THREE.Group(); this.head.position.y = 1.6; this.body.add(this.head);
    this.head.add(M(new THREE.SphereGeometry(0.13, 16, 12), skin, 0, 0, 0));
    const hair = M(new THREE.SphereGeometry(0.138, 16, 12, 0, TAU, 0, Math.PI * 0.55), new THREE.MeshStandardMaterial({ color: 0x1b120c, roughness: 1 }), 0, 0.01, -0.01); hair.rotation.x = -0.3; this.head.add(hair);
    // arms: the right one holds the flashlight forward, the left hangs; a band in the player's colour on both
    const armL = new THREE.Group(); armL.position.set(-0.25, 1.36, 0); armL.rotation.set(0.15, 0, 0.12); this.body.add(armL);
    armL.add(M(new THREE.CapsuleGeometry(0.06, 0.5, 4, 8), coat, 0, -0.3, 0)); armL.add(M(new THREE.CylinderGeometry(0.068, 0.068, 0.08, 10), band, 0, -0.14, 0)); armL.add(M(new THREE.SphereGeometry(0.055, 8, 8), skin, 0, -0.62, 0));
    const armR = new THREE.Group(); armR.position.set(0.25, 1.36, 0); armR.rotation.set(-1.25, 0, -0.08); this.body.add(armR);
    armR.add(M(new THREE.CapsuleGeometry(0.06, 0.5, 4, 8), coat, 0, -0.3, 0)); armR.add(M(new THREE.CylinderGeometry(0.068, 0.068, 0.08, 10), band, 0, -0.14, 0)); armR.add(M(new THREE.SphereGeometry(0.055, 8, 8), skin, 0, -0.62, 0));
    const torch = M(new THREE.CylinderGeometry(0.03, 0.04, 0.22, 10), new THREE.MeshStandardMaterial({ color: 0x1a1a1e, metalness: .5, roughness: .5 }), 0, -0.72, 0); armR.add(torch);
    this.group.traverse(o => { if (o.isMesh) o.castShadow = true; });
    // flashlight (no shadows for teammates, to keep it fast) + a faint beam
    this.light = new THREE.SpotLight(0xfff1d6, 55, 26, 0.42, 0.5, 1.6); this.light.position.set(0.26, 1.3, 0.5);
    this.light.target.position.set(0.26, 1.3, 5); this.body.add(this.light, this.light.target);
    const beam = new THREE.Mesh(new THREE.ConeGeometry(1.6, 7, 20, 1, true), new THREE.MeshBasicMaterial({ color: 0xfff0d0, transparent: true, opacity: 0.035, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
    beam.rotation.x = -Math.PI / 2; beam.position.set(0.26, 1.3, 4); this.beam = beam; this.body.add(beam);
    this.name = new THREE.Sprite(new THREE.SpriteMaterial({ map: nameTex(name, color), depthTest: false, transparent: true }));
    this.name.scale.set(1.2, 0.3, 1); this.name.position.y = 2.25; this.name.renderOrder = 5; this.group.add(this.name);
    this.color = color; this.eyeState = '';
    this.badge = new THREE.Sprite(new THREE.SpriteMaterial({ depthTest: false, transparent: true }));
    this.badge.scale.set(0.5, 0.25, 1); this.badge.position.y = 2.0; this.badge.renderOrder = 5; this.group.add(this.badge);
    this.setEyes('open'); this.walk = 0; this.prev = null;
  }
  setEyes(s) { if (s === this.eyeState) return; this.eyeState = s; this.badge.material.map?.dispose(); this.badge.material.map = eyeBadge(s, this.color); this.badge.material.needsUpdate = true; }
  update(dt, x, z, yaw, pitch, fl) {
    const g = this.group;
    const moved = this.prev ? Math.hypot(x - this.prev[0], z - this.prev[1]) : 0;
    this.prev = [x, z];
    g.position.x += (x - g.position.x) * Math.min(1, dt * 14); g.position.z += (z - g.position.z) * Math.min(1, dt * 14);
    let dy = yaw - this.body.rotation.y; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); this.body.rotation.y += dy * Math.min(1, dt * 12);
    this.head.rotation.x = -pitch * 0.8;
    this.light.target.position.set(0.26, 1.3 + Math.sin(pitch) * 5, 5);
    this.walk += moved * 3.2;
    const sw = Math.sin(this.walk) * Math.min(1, moved / (dt * 3 + 1e-4)) * 0.6;
    this.legs[0].rotation.x = sw; this.legs[1].rotation.x = -sw;
    this.body.position.y = Math.abs(Math.sin(this.walk)) * 0.04;
    this.light.intensity = fl ? 55 : 0; this.beam.visible = !!fl;
  }
  dispose(scene) { scene.remove(this.group); }
}

// ---------- the world ----------
export class World {
  constructor(canvasEl, { low = false } = {}) {
    this.low = low;
    const r = this.renderer = new THREE.WebGLRenderer({ canvas: canvasEl, antialias: !low, powerPreference: 'high-performance' });
    r.setPixelRatio(Math.min(devicePixelRatio, low ? 0.75 : 1.5));
    r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.15;
    r.shadowMap.enabled = !low; r.shadowMap.type = THREE.PCFSoftShadowMap;
    this.scene = new THREE.Scene(); this.scene.background = new THREE.Color(0x020203);
    this.scene.fog = new THREE.FogExp2(0x020203, 0.055);
    this.camera = new THREE.PerspectiveCamera(72, 1, 0.05, 90);
    this.camera.rotation.order = 'YXZ';
    this.scene.add(this.camera);
    this.resize(); addEventListener('resize', () => this.resize());
    this.build();
  }
  resize() { const w = innerWidth, h = innerHeight; this.renderer.setSize(w, h, false); this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); }

  build() {
    const S = this.scene, R = rng(7);
    S.add(new THREE.HemisphereLight(0x3a4466, 0x120c08, 0.26));
    const wallMat = new THREE.MeshStandardMaterial({ map: wallpaperTex(), vertexColors: true, roughness: 0.92 });
    const yardMat = new THREE.MeshStandardMaterial({ map: stoneTex(31, 110), roughness: 1, vertexColors: true });
    const floorT = floorTex(); const floorMat = new THREE.MeshStandardMaterial({ map: floorT, roughness: 0.78, vertexColors: true });
    const yardFloorT = stoneTex(41, 86); const yardFloorMat = new THREE.MeshStandardMaterial({ map: yardFloorT, roughness: 1, vertexColors: true });
    const ceilMat = new THREE.MeshStandardMaterial({ map: ceilingTex(), roughness: 1, vertexColors: true });
    const walls = new Quads(), yardWalls = new Quads(), floors = new Quads(), yard = new Quads(), ceil = new Quads();
    const white = new THREE.Color(1, 1, 1), jamb = new THREE.Color(0x6b5038);
    const isWall = (x, z) => ch(x, z) === '#';
    for (let z = 0; z < H; z++) for (let x = 0; x < W; x++) {
      const c = ch(x, z), x0 = x * CELL, x1 = x0 + CELL, z0 = z * CELL, z1 = z0 + CELL;
      if (c === '#') {
        for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nc = ch(x + dx, z + dz); if (nc === '#') continue;
          const room = roomAt(center(x + dx), center(z + dz));
          const outside = nc === 'X';
          const col = room ? new THREE.Color(room.tint).lerp(white, 0.35) : jamb;
          const Q = outside ? yardWalls : walls;
          const uS = a => a / CELL, vT = WALL_H / 4;
          if (dx === 1) Q.add([x1, 0, z1], [x1, 0, z0], [x1, WALL_H, z0], [x1, WALL_H, z1], [1, 0, 0], [[uS(z1), 0], [uS(z0), 0], [uS(z0), 1], [uS(z1), 1]], col);
          if (dx === -1) Q.add([x0, 0, z0], [x0, 0, z1], [x0, WALL_H, z1], [x0, WALL_H, z0], [-1, 0, 0], [[uS(z0), 0], [uS(z1), 0], [uS(z1), 1], [uS(z0), 1]], col);
          if (dz === 1) Q.add([x0, 0, z1], [x1, 0, z1], [x1, WALL_H, z1], [x0, WALL_H, z1], [0, 0, 1], [[uS(x0), 0], [uS(x1), 0], [uS(x1), 1], [uS(x0), 1]], col);
          if (dz === -1) Q.add([x1, 0, z0], [x0, 0, z0], [x0, WALL_H, z0], [x1, WALL_H, z0], [0, 0, -1], [[uS(x1), 0], [uS(x0), 0], [uS(x0), 1], [uS(x1), 1]], col);
          void vT;
        }
        continue;
      }
      const room = roomAt(center(x), center(z));
      const shade = new THREE.Color(1, 1, 1).multiplyScalar(0.85 + R() * 0.15);
      const uv = [[x0 / 5, z1 / 5], [x1 / 5, z1 / 5], [x1 / 5, z0 / 5], [x0 / 5, z0 / 5]];
      if (c === 'X' || c === 'G') yard.add([x0, 0, z1], [x1, 0, z1], [x1, 0, z0], [x0, 0, z0], [0, 1, 0], uv, shade);
      else floors.add([x0, 0, z1], [x1, 0, z1], [x1, 0, z0], [x0, 0, z0], [0, 1, 0], uv, room ? shade : shade.clone().multiplyScalar(0.8));
      if (c !== 'X') ceil.add([x0, WALL_H, z0], [x1, WALL_H, z0], [x1, WALL_H, z1], [x0, WALL_H, z1], [0, -1, 0], [[x0 / CELL, z0 / CELL], [x1 / CELL, z0 / CELL], [x1 / CELL, z1 / CELL], [x0 / CELL, z1 / CELL]], white);
    }
    const mk = (q, m, shadowRecv = true) => { const me = new THREE.Mesh(q.geo(), m); me.receiveShadow = shadowRecv; me.castShadow = true; S.add(me); return me; };
    mk(walls, wallMat); mk(yardWalls, yardMat); mk(floors, floorMat); mk(yard, yardFloorMat); mk(ceil, ceilMat);

    // ---- props ----
    const wood = new THREE.MeshStandardMaterial({ color: 0x3b2516, roughness: 0.75 });
    const darkWood = new THREE.MeshStandardMaterial({ color: 0x24160d, roughness: 0.8 });
    const books = new THREE.MeshStandardMaterial({ map: booksTex(), roughness: 0.9 });
    const stoneT = stoneTex(13, 120); const stone = new THREE.MeshStandardMaterial({ map: stoneT, bumpMap: stoneT, bumpScale: 2, roughness: 0.95 });
    const brass = new THREE.MeshStandardMaterial({ color: 0x8a6a2a, metalness: 0.8, roughness: 0.35 });
    const gold = new THREE.MeshStandardMaterial({ color: 0x7a5a1e, metalness: 0.7, roughness: 0.45 });
    const flame = new THREE.MeshBasicMaterial({ color: 0xffc46b });
    const box = (w, h, d, m, x, y, z, ry = 0) => { const me = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); me.position.set(x, y, z); me.rotation.y = ry; me.castShadow = me.receiveShadow = true; S.add(me); return me; };
    this.flames = [];
    const candle = (x, y, z, s = 1) => {
      box(0.05 * s, 0.22 * s, 0.05 * s, new THREE.MeshStandardMaterial({ color: 0xe8dcc0, roughness: 0.9 }), x, y + 0.11 * s, z);
      const f = new THREE.Mesh(new THREE.SphereGeometry(0.025 * s, 6, 6), flame); f.scale.y = 1.8; f.position.set(x, y + 0.26 * s, z); S.add(f); this.flames.push(f);
    };
    for (let z = 0; z < H; z++) for (let x = 0; x < W; x++) {
      const c = ch(x, z), cx = center(x), cz = center(z), room = roomAt(cx, cz)?.id;
      if (c === 'B') {
        const me = box(CELL, 3.1, CELL * 0.92, [darkWood, darkWood, darkWood, darkWood, books, books], cx, 1.55, cz);
        me.material = [books, books, darkWood, darkWood, books, books];
      } else if (c === 'P') {
        const col = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.5, WALL_H, 18), stone); col.position.set(cx, WALL_H / 2, cz); col.castShadow = col.receiveShadow = true; S.add(col);
        box(1.2, 0.3, 1.2, stone, cx, 0.15, cz); box(1.15, 0.3, 1.15, stone, cx, WALL_H - 0.15, cz);
      } else if (c === 'p') {
        box(0.9, 1.05, 0.9, stone, cx, 0.525, cz); box(1.05, 0.08, 1.05, stone, cx, 1.09, cz);
        // decoy bust: a stone head on the plinth (it never moves... right?)
        const st = new Statue(R()); st.group.scale.setScalar(0.48); st.setPose(R() < .5 ? 0 : 3); st.group.position.set(cx, 1.13, cz); st.group.rotation.y = R() * TAU; S.add(st.group);
      } else if (c === 'T') {
        if (room === 'chapel' && z === 16) { // altar
          box(CELL, 1.0, 1.3, stone, cx, 0.5, cz); box(CELL + 0.1, 0.08, 1.4, stone, cx, 1.04, cz);
          for (let i = 0; i < 3; i++) candle(cx - 0.7 + i * 0.7 + R() * 0.1, 1.08, cz + (R() - .5) * .5, 1.4);
        } else if (room === 'chapel') { // pew facing the altar (north)
          box(CELL, 0.12, 0.6, wood, cx, 0.48, cz); box(CELL, 0.75, 0.08, wood, cx, 0.8, cz + 0.32);
          box(0.08, 0.5, 0.6, darkWood, cx - CELL / 2 + 0.05, 0.25, cz); box(0.08, 0.5, 0.6, darkWood, cx + CELL / 2 - 0.05, 0.25, cz);
        } else if (room === 'dining') {
          box(CELL + 0.02, 0.1, 1.8, wood, cx, 0.82, cz);
          for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(0.1, 0.78, 0.1, darkWood, cx + sx * 1.1, 0.39, cz + sz * 0.8);
          for (const sz of [-1, 1]) { box(0.5, 0.06, 0.5, darkWood, cx, 0.5, cz + sz * 1.2); box(0.5, 0.9, 0.06, darkWood, cx, 0.95, cz + sz * 1.45); }
          if (x === 16) { box(0.1, 0.4, 0.1, brass, cx, 1.07, cz); for (let i = -1; i <= 1; i++) candle(cx + i * 0.22, 1.25, cz, 1.1); }
          else if (R() < 0.6) { const pl = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.12, 0.03, 16), new THREE.MeshStandardMaterial({ color: 0xbab3a6, roughness: .5 })); pl.position.set(cx + (R() - .5), 0.885, cz + (R() - .5) * .8); S.add(pl); }
        } else { // study desk
          box(CELL, 0.08, 1.3, wood, cx, 0.78, cz);
          for (const sx of [-1, 1]) box(0.1, 0.76, 1.2, darkWood, cx + sx * 1.1, 0.38, cz);
          if (x === 4) { box(0.4, 0.06, 0.3, new THREE.MeshStandardMaterial({ color: 0xd9ccb0, roughness: 1 }), cx + 0.3, 0.85, cz); candle(cx - 0.5, 0.82, cz + 0.2); }
        }
      }
    }
    // door lintels (thick stone arches over every doorway)
    for (let z = 1; z < H - 1; z++) for (let x = 1; x < W - 1; x++) {
      const c = ch(x, z); if (c === '#' || c === 'X') continue;
      const ew = isWall(x - 1, z) && isWall(x + 1, z), ns = isWall(x, z - 1) && isWall(x, z + 1);
      if (ew || ns) box(CELL, 0.75, CELL, darkWood, center(x), WALL_H - 0.375, center(z));
    }
    // rugs (lifted clear of the floor so they never flicker)
    const rug = (x, z, w, d, t, ry = 0) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshStandardMaterial({ map: t, roughness: 1, polygonOffset: true, polygonOffsetFactor: -2 })); m.rotation.set(-Math.PI / 2, 0, ry); m.position.set(x, 0.012, z); m.receiveShadow = true; S.add(m); };
    rug(center(16), center(18), 6, 10, rugTex());
    rug(center(16), center(12), 3.2, 70, rugTex('#3a1018', '#8a6a3a'), Math.PI / 2);
    rug(center(5), center(5), 4, 9, rugTex('#1f2b20', '#9a8450'));
    rug(center(27), center(19.5), 1.8, 16, rugTex('#4a1020', '#b08a3a'));
    // paintings on walls
    const ports = Array.from({ length: 8 }, (_, i) => new THREE.MeshStandardMaterial({ map: portraitTex(100 + i), roughness: 0.85 }));
    const frameGeo = new THREE.BoxGeometry(1, 1, 0.06);
    for (let z = 1; z < H - 1; z++) for (let x = 1; x < W - 1; x++) {
      if (ch(x, z) !== '#') continue;
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nc = ch(x + dx, z + dz); if (nc !== '.' && nc !== 'R' && nc !== 'M' && nc !== 'S') continue;
        const room = roomAt(center(x + dx), center(z + dz)); if (!room || room.id === 'yard') continue;
        // skip faces next to doorways
        const side = [[-dz, dx], [dz, -dx]];
        if (side.some(([sx, sz]) => ch(x + sx, z + sz) !== '#')) continue;
        const chance = { gallery: 0.85, dining: 0.4, foyer: 0.45, hall: 0.22, study: 0.3, library: 0.1, chapel: 0.15 }[room.id] || 0;
        if (R() > chance) continue;
        const wpx = center(x) + dx * CELL / 2, wpz = center(z) + dz * CELL / 2, ry = Math.atan2(dx, dz);
        const big = room.id === 'gallery' && R() < .4, fw = big ? 1.3 : 0.9, fh = big ? 1.7 : 1.15;
        const fr = new THREE.Mesh(frameGeo, gold); fr.scale.set(fw + 0.16, fh + 0.16, 1); fr.position.set(wpx + dx * 0.04, 2.25, wpz + dz * 0.04); fr.rotation.y = ry; fr.castShadow = true; S.add(fr);
        const pic = new THREE.Mesh(new THREE.PlaneGeometry(fw, fh), ports[R() * ports.length | 0]); pic.position.set(wpx + dx * 0.075, 2.25, wpz + dz * 0.075); pic.rotation.y = ry; S.add(pic);
      }
    }
    // wall sconces along the great hall
    for (const x of [4, 10, 16, 22, 28]) for (const [z, dz] of [[10, 1], [14, -1]]) {
      if (ch(x, z) !== '#') continue;
      const px = center(x), pz = center(z) + dz * (CELL / 2 + 0.12);
      box(0.12, 0.3, 0.12, brass, px, 2.4, pz); candle(px, 2.55, pz, 0.9);
    }
    // chandelier in the foyer
    const ch0 = new THREE.Group(); ch0.position.set(center(16), WALL_H - 1.1, center(18)); S.add(ch0);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.8, 0.04, 8, 32), brass); ring.rotation.x = Math.PI / 2; ch0.add(ring);
    const chain = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 1.1, 6), brass); chain.position.y = 0.55; ch0.add(chain);
    for (let i = 0; i < 8; i++) { const a = i / 8 * TAU, f = new THREE.Mesh(new THREE.SphereGeometry(0.035, 6, 6), flame); f.scale.y = 1.7; f.position.set(Math.cos(a) * 0.8, 0.12, Math.sin(a) * 0.8); ch0.add(f); this.flames.push(f); }
    this.chandelier = ch0;
    // stained glass in the chapel
    const glassT = canvas(128, 256, (g, w, h) => { const cols = ['#7a1020', '#16406a', '#a8781a', '#2d5a2a', '#4a1f6a']; for (let i = 0; i < 40; i++) { g.fillStyle = cols[i % 5]; g.beginPath(); g.moveTo(Math.random() * w, Math.random() * h); g.lineTo(Math.random() * w, Math.random() * h); g.lineTo(Math.random() * w, Math.random() * h); g.fill(); } g.strokeStyle = '#111'; g.lineWidth = 5; for (let y = 0; y < h; y += 40) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y + 20); g.stroke(); } g.beginPath(); g.moveTo(w / 2, 0); g.lineTo(w / 2, h); g.stroke(); });
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 2.6), new THREE.MeshBasicMaterial({ map: glassT, color: 0x8899aa }));
    glass.position.set(center(27), 2.1, 15 * CELL + 0.02); S.add(glass);
    // lamps that light rooms
    this.lamps = [];
    for (const rm of ROOMS) if (rm.lamp) {
      const [lx, lz, ly, col, k] = rm.lamp;
      const L = new THREE.PointLight(col, rm.id === 'yard' ? 28 : 22 * k, rm.id === 'yard' ? 22 : 16, 1.7);
      L.position.set(lx * CELL, ly, lz * CELL); S.add(L); this.lamps.push({ L, base: L.intensity, flick: rm.id !== 'yard' });
    }
    // sky over the courtyard
    const sky = new THREE.Mesh(new THREE.SphereGeometry(70, 32, 16, 0, TAU, 0, Math.PI / 2), new THREE.MeshBasicMaterial({ map: skyTex(), side: THREE.BackSide, fog: false }));
    sky.position.set(center(16), 0, center(23)); S.add(sky);
    const moon = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex('220,230,255'), fog: false, depthWrite: false }));
    moon.scale.set(14, 14, 1); moon.position.set(center(16) + 10, 42, center(23) + 30); S.add(moon);
    const moonCore = new THREE.Mesh(new THREE.CircleGeometry(2.2, 32), new THREE.MeshBasicMaterial({ color: 0xe8ecff, fog: false })); moonCore.position.copy(moon.position); moonCore.lookAt(center(16), 1.6, center(22)); S.add(moonCore);
    // the iron gate
    this.gate = new THREE.Group(); const gz = 22; this.gate.position.set(16 * CELL, 0, center(gz));
    const iron = new THREE.MeshStandardMaterial({ color: 0x1c1c20, metalness: 0.8, roughness: 0.5 });
    for (let i = 0; i < 9; i++) { const b = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 3.2, 6), iron); b.position.set(0.17 + i * 0.27, 1.6, 0); b.castShadow = true; this.gate.add(b); const tip = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.14, 6), iron); tip.position.set(b.position.x, 3.25, 0); this.gate.add(tip); }
    for (const y of [0.4, 2.0, 3.1]) { const bar = new THREE.Mesh(new THREE.BoxGeometry(CELL, 0.06, 0.06), iron); bar.position.set(CELL / 2, y, 0); this.gate.add(bar); }
    S.add(this.gate); this.gateOpen = 0;
    // dust in the air around you
    const N = this.low ? 250 : 600, dp = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) { dp[i * 3] = (Math.random() - .5) * 14; dp[i * 3 + 1] = Math.random() * 4; dp[i * 3 + 2] = (Math.random() - .5) * 14; }
    const dg = new THREE.BufferGeometry(); dg.setAttribute('position', new THREE.BufferAttribute(dp, 3));
    this.dust = new THREE.Points(dg, new THREE.PointsMaterial({ size: 0.025, color: 0xd8cfb8, transparent: true, opacity: 0.55, depthWrite: false, map: glowTex(), alphaTest: 0.01 }));
    S.add(this.dust);

    // ---- your flashlight ----
    const fl = this.flash = new THREE.SpotLight(0xfff3de, 95, 34, 0.6, 0.72, 1.5);
    fl.castShadow = !this.low; fl.shadow.mapSize.set(1024, 1024); fl.shadow.camera.near = 0.2; fl.shadow.camera.far = 34; fl.shadow.bias = -0.0004; fl.shadow.normalBias = 0.02;
    fl.position.set(0.2, -0.19, -0.62); this.camera.add(fl); fl.target.position.set(0.04, -0.12, -6); this.camera.add(fl.target); // just ahead of the lens, so it lights the room, not your hand
    // a wide, dim spill ring around the main beam, like a real torch
    const spill = this.spill = new THREE.SpotLight(0xfff0d8, 14, 22, 1.0, 1, 1.6);
    spill.position.copy(fl.position); this.camera.add(spill); spill.target = fl.target;
    const fill = this.fill = new THREE.PointLight(0xfff3de, 1.6, 7, 2); fill.position.set(0, 0.1, -1.6); this.camera.add(fill); // a little spill around you
    // flashlight model in your hand
    const hand = this.hand = new THREE.Group();
    const bodyM = new THREE.MeshStandardMaterial({ color: 0x1a1a1e, metalness: 0.5, roughness: 0.5 });
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.034, 0.26, 14), bodyM); tube.rotation.x = Math.PI / 2; hand.add(tube);
    const headM = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.036, 0.07, 14), bodyM); headM.rotation.x = Math.PI / 2; headM.position.z = -0.15; hand.add(headM);
    this.lens = new THREE.Mesh(new THREE.CircleGeometry(0.044, 16), new THREE.MeshBasicMaterial({ color: 0xfff6e0 })); this.lens.position.z = -0.186; hand.add(this.lens);
    const glove = new THREE.Mesh(new THREE.SphereGeometry(0.06, 12, 10), new THREE.MeshStandardMaterial({ color: 0x241a14, roughness: 1 })); glove.scale.set(1, 0.9, 1.5); glove.position.set(0, -0.015, 0.04); hand.add(glove);
    hand.position.set(0.21, -0.22, -0.38); hand.rotation.set(0.06, 0.1, 0); hand.scale.setScalar(0.8); this.camera.add(hand);
    // relics + jump-scare statue are added per round
    this.relicGroup = new THREE.Group(); S.add(this.relicGroup);
    this.glow = glowTex('190,255,220'); this.irisT = irisTex();
    this.scare = new Statue(0.9); this.scare.setPose(4); this.scare.group.visible = false; this.camera.add(this.scare.group);
  }

  makeRelics(list) {
    for (const c of [...this.relicGroup.children]) this.relicGroup.remove(c);
    const eyeMat = new THREE.MeshStandardMaterial({ map: this.irisT, roughness: 0.15, emissive: 0x405048, emissiveIntensity: 0.6 });
    const brass = new THREE.MeshStandardMaterial({ color: 0x6a5020, metalness: 0.8, roughness: 0.4 });
    this.relics = list.map(([cx, cz], i) => {
      const g = new THREE.Group(); g.position.set(center(cx), 0, center(cz));
      const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.22, 0.95, 12), brass); ped.position.y = 0.475; ped.castShadow = true; g.add(ped);
      const dish = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.12, 0.06, 16), brass); dish.position.y = 0.98; g.add(dish);
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.13, 24, 16), eyeMat); eye.position.y = 1.15; g.add(eye);
      const jar = new THREE.Mesh(new THREE.SphereGeometry(0.2, 20, 14), new THREE.MeshStandardMaterial({ color: 0xbfe8d8, transparent: true, opacity: 0.18, roughness: 0.05, depthWrite: false })); jar.position.y = 1.15; jar.scale.y = 1.25; g.add(jar);
      const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glow, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.8, fog: false }));
      halo.scale.set(1.3, 1.3, 1); halo.position.y = 1.15; g.add(halo);
      this.relicGroup.add(g);
      return { g, eye, halo, taken: false, id: i, x: g.position.x, z: g.position.z, fade: 1 };
    });
  }

  updateRelics(dt, taken, camPos, t) {
    for (const r of this.relics || []) {
      if (taken[r.id] && !r.taken) r.taken = true;
      if (r.taken) { r.fade = Math.max(0, r.fade - dt * 1.5); r.g.scale.setScalar(Math.max(0.001, r.fade)); r.g.visible = r.fade > 0; continue; }
      r.eye.lookAt(camPos.x, camPos.y, camPos.z); // it watches you
      r.halo.material.opacity = 0.55 + Math.sin(t * 2 + r.id) * 0.25;
    }
  }

  setGate(open, dt) {
    const target = open ? 1 : 0;
    this.gateOpen += Math.sign(target - this.gateOpen) * Math.min(Math.abs(target - this.gateOpen), dt * 0.45);
    this.gate.position.y = this.gateOpen * 3.3;
    this.gate.visible = this.gateOpen < 0.999;
  }

  tick(dt, t) {
    for (const f of this.flames) { f.scale.y = 1.6 + Math.sin(t * 17 + f.id) * 0.25 + Math.random() * 0.15; }
    for (const l of this.lamps) if (l.flick) l.L.intensity = l.base * (0.88 + Math.sin(t * 7.3 + l.base) * 0.05 + Math.random() * 0.07);
    const cp = this.camera.position, p = this.dust.geometry.attributes.position;
    for (let i = 0; i < p.count; i++) { // drifting dust that wraps around you
      let x = p.getX(i) + Math.sin(t * 0.3 + i) * 0.0015, y = p.getY(i) - 0.0012, z = p.getZ(i);
      if (y < 0) y += 4;
      if (x - cp.x > 7) x -= 14; if (x - cp.x < -7) x += 14; if (z - cp.z > 7) z -= 14; if (z - cp.z < -7) z += 14;
      p.setXYZ(i, x, y, z);
    }
    p.needsUpdate = true;
  }

  render() { this.renderer.render(this.scene, this.camera); }
}
