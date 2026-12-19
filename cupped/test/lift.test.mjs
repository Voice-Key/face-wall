// node cupped/test/lift.test.mjs : hands moving the cup must never look like a lift; real lifts must.
import { Background, foreground, trackCup, liftCheck, cupModel, cupPatch, colorMask } from '../js/see.js';
import { makeImg, table, drawCup, drawShadow, drawHandTop, drawArm, finish, reseed, half } from './render.mjs';
const OLD = process.argv.includes('old'); let oldBad = 0;
let fails = 0; const ok = (c, m) => { console.log((c ? '  ok  ' : '  FAIL') + ' ' + m); if (!c) fails++; };
const FW = 640, FH = 360, CUPR = 76, SKINS = [[236, 196, 168], [198, 140, 100], [120, 78, 50]];
const CUPS = [[205, 32, 44], [30, 90, 200], [235, 235, 230]], TABLES = ['wood', 'beige', 'grey', 'black'];
function scene({ tk, cup, scale = 1, shadow = [8, 6], hands = [], noise = 7 }) {
  const img = makeImg(FW, FH); table(img, tk, (Math.random() - 0.5) * 1.6, (Math.random() - 0.5) * 1.6);
  if (cup) { drawShadow(img, { x: cup.x + shadow[0], y: cup.y + shadow[1], r: CUPR, k: 0.65 }); drawCup(img, { x: cup.x, y: cup.y, r: CUPR * scale, color: cup.color }); }
  for (const h of hands) h(img);
  finish(img, { sigma: noise }); return img;
}
// every way a hand might hold or push the cup, seen from above
const grips = (x, y, skin) => [
  ['palm on top', [im => drawHandTop(im, { x, y, r: CUPR, skin })]],
  ['big palm on top', [im => drawHandTop(im, { x, y, r: CUPR * 1.3, skin })]],
  ['fingers over the far rim', [im => drawHandTop(im, { x, y: y + CUPR * 0.3, r: CUPR * 1.1, skin })]],
  ['grabbing the right side', [im => drawHandTop(im, { x: x + CUPR * 0.9, y, r: CUPR * 0.8, skin, armTo: [FW + 40, y + 60] })]],
  ['grabbing the left side', [im => drawHandTop(im, { x: x - CUPR * 0.9, y, r: CUPR * 0.8, skin, armTo: [-40, y + 80] })]],
  ['pushing from behind', [im => drawHandTop(im, { x, y: y + CUPR * 1.0, r: CUPR * 0.75, skin })]],
  ['two fingers on the rim', [im => drawArm(im, { hx: x + CUPR * 0.95, hy: y - CUPR * 0.2, ax: FW + 30, ay: y + 40, r: 16, skin }), im => drawArm(im, { hx: x + CUPR * 0.9, hy: y + CUPR * 0.25, ax: FW + 30, ay: y + 90, r: 16, skin })]],
  ['whole hand wrapped round', [im => drawHandTop(im, { x: x + CUPR * 0.5, y: y + CUPR * 0.3, r: CUPR * 1.25, skin })]],
  ['forearm across the cup', [im => drawArm(im, { hx: x - CUPR * 0.6, hy: y - CUPR * 0.4, ax: x + CUPR * 2.2, ay: FH + 50, r: 36, skin })]],
];

// like the game: cup colour read when it comes down (palm on top), then every check traces that colour
const models = new Map();
function modelFor(tk, color, skin, bg) {
  const key = tk + color + skin; if (models.has(key)) return models.get(key);
  const img = half(scene({ tk, cup: { x: 320, y: 175, color }, hands: [im => drawHandTop(im, { x: 320, y: 175, r: CUPR, skin })] }));
  const m = cupModel(img, bg, 160, 87.5, CUPR / 2);
  if (m.ok) { const R = CUPR / 2, P = cupPatch(colorMask(img, m, [160 - R * 1.9, 87.5 - R * 1.9, 160 + R * 1.9, 87.5 + R * 1.9]), img.width, img.height, 160, 87.5, R); m.r0 = P.cov >= 0.5 ? P.r : R; }
  models.set(key, m); return m;
}
function check(img, bg, tk, color, skin, guess) {
  const f = foreground(img, bg), R = CUPR / 2, t = trackCup(f.mask, f.w, f.h, guess, R), at = t.cov >= 0.25 ? [t.x, t.y] : guess, m = modelFor(tk, color, skin, bg);
  if (!m.ok) return null;
  const cm = colorMask(img, m, [at[0] - R * 1.9, at[1] - R * 1.9, at[0] + R * 1.9, at[1] + R * 1.9]);
  return liftCheck(cm, f.w, f.h, at[0], at[1], R, m.r0);
}
let skipped = 0; const skipList = new Set();
console.log('Hands moving the cup (no lift): single-frame false alarms');
let checks = 0, falseFrames = 0, worst = 0; const bad = {};
for (const tk of TABLES) {
  reseed(40); const cx = 320, cy = 175;
  const bg = new Background(); for (let i = 0; i < 8; i++) bg.add(half(scene({ tk })));
  for (const color of CUPS) for (const skin of SKINS) for (const [name, hands] of grips(cx, cy, skin)) for (let rep = 0; rep < 2; rep++) {
    const dx = (Math.random() - 0.5) * 60, dy = (Math.random() - 0.5) * 40;
    const g = grips(cx + dx, cy + dy, skin).find(q => q[0] === name)[1];
    const L = check(half(scene({ tk, cup: { x: cx + dx, y: cy + dy, color }, hands: g })), bg, tk, color, skin, [(cx + dx) / 2 + 2, (cy + dy) / 2 - 1]);
    if (!L) { skipped++; skipList.add(tk + '/' + color.join(',')); continue; }
    checks++; if (L.lifted) { falseFrames++; bad[name] = (bad[name] || 0) + 1; }
  }
}
ok(falseFrames <= checks * 0.01, `${falseFrames}/${checks} grip frames looked like a lift (needs 3 in a row to count)${falseFrames ? ' ' + JSON.stringify(bad) : ''}`);
console.log('Fast slides (motion blur, tracker a step behind)');
// average several renders along the move = what a phone camera sees during a quick slide
function blurred(tk, x, y, vx, vy, color, skin, grip, n = 7) {
  const acc = new Float32Array(FW * FH * 4);
  for (let i = 0; i < n; i++) {
    const k = i / (n - 1) - 0.5, X = x + vx * k, Y = y + vy * k, g = grips(X, Y, skin).find(q => q[0] === grip)[1];
    const im = scene({ tk, cup: { x: X, y: Y, color }, hands: g, noise: 0 }); for (let j = 0; j < acc.length; j++) acc[j] += im.data[j];
  }
  const out = makeImg(FW, FH); for (let j = 0; j < acc.length; j++) out.data[j] = acc[j] / n; finish(out, { sigma: 6 }); return out;
}
let bc = 0, bf = 0; const bbad = {};
for (const tk of ['wood', 'grey']) {
  reseed(91); const cx = 320, cy = 175;
  const bg = new Background(); for (let i = 0; i < 8; i++) bg.add(half(scene({ tk })));
  for (const blur of [12, 24, 40, 60]) for (const ang of [0, 0.8, 1.6, 2.6]) for (const grip of ['palm on top', 'grabbing the right side', 'whole hand wrapped round', 'pushing from behind']) for (const color of [CUPS[0], CUPS[2]]) {
    const vx = Math.cos(ang) * blur, vy = Math.sin(ang) * blur, skin = SKINS[(bc + 1) % 3];
    const img = half(blurred(tk, cx, cy, vx, vy, color, skin, grip)), pred = [(cx - vx * 0.5) / 2, (cy - vy * 0.5) / 2]; // tracker up to half a blur behind
    const L = check(img, bg, tk, color, skin, pred); if (!L) { skipped++; continue; }
    bc++; if (L.lifted) { bf++; bbad[`blur${blur}`] = (bbad[`blur${blur}`] || 0) + 1; }
    if (OLD) { const f = foreground(img, bg), R = CUPR / 2, t = trackCup(f.mask, f.w, f.h, pred, R), at = t.cov >= 0.25 ? [t.x, t.y] : pred; let big = 0; for (const k of [1.09, 1.18]) big = Math.max(big, trackCup(f.mask, f.w, f.h, at, R * k).cov); if (big > t.cov + 0.15 && big > 0.4) oldBad++; }
  }
}
ok(bf <= bc * 0.01, `${bf}/${bc} blurred fast-slide frames looked like a lift${bf ? ' ' + JSON.stringify(bbad) : ''}${OLD ? ` (old check: ${oldBad})` : ''}`);
console.log('Real lifts (cup raised toward the camera)');
let lc = 0, lh = 0; const miss = {};
for (const tk of TABLES) {
  reseed(77); const cx = 320, cy = 175;
  const bg = new Background(); for (let i = 0; i < 8; i++) bg.add(half(scene({ tk })));
  for (const scale of [1.12, 1.16, 1.22, 1.3]) for (const color of CUPS) for (const skin of SKINS) for (const hold of ['top', 'side']) {
    const sh = [8 + (scale - 1) * 110, 6 + (scale - 1) * 90];
    const hands = hold === 'top' ? [im => drawHandTop(im, { x: cx, y: cy, r: CUPR * scale * 0.9, skin })] : [im => drawHandTop(im, { x: cx + CUPR * scale * 0.9, y: cy, r: CUPR * 0.8 * scale, skin, armTo: [FW + 40, cy + 60] })];
    // the normal-size tracker runs first, as in the game (it may grab one side of the bigger rim)
    const L = check(half(scene({ tk, cup: { x: cx, y: cy, color }, scale, shadow: sh, hands })), bg, tk, color, skin, [cx / 2 + 1.5, cy / 2 - 1]);
    if (!L) { skipped++; continue; }
    lc++; if (L.lifted) lh++; else { const k = `x${scale}`; miss[k] = (miss[k] || 0) + 1; }
  }
}
for (const tk of ['wood', 'grey']) {
  reseed(5); const cx = 320, cy = 175, bg = new Background(); for (let i = 0; i < 8; i++) bg.add(half(scene({ tk })));
  for (const scale of [1.12, 1.16, 1.22]) for (const color of CUPS) {
    const hands = [im => drawArm(im, { hx: cx + 4, hy: cy + 8, ax: cx + 70, ay: FH + 60, r: 32, skin: SKINS[1] })];
    const L = check(half(scene({ tk, cup: { x: cx, y: cy, color }, scale, shadow: [22, 18], hands })), bg, tk, color, SKINS[1], [cx / 2 + 1.5, cy / 2 - 1]);
    if (!L) { skipped++; continue; }
    lc++; if (L.lifted) lh++; else { const k = `arm x${scale}`; miss[k] = (miss[k] || 0) + 1; }
  }
}
ok(lh >= lc * 0.85, `${lh}/${lc} lifted-cup frames caught${lh < lc ? ' (missed ' + JSON.stringify(miss) + ')' : ''}`);
console.log(`  (lift check off for cups too close to the table colour: ${[...skipList].join('; ') || 'none'})`);
console.log(fails ? `\n${fails} FAILED` : '\nall passed');
process.exit(fails ? 1 : 0);
