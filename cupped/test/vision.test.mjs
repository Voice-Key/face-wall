// node cupped/test/vision.test.mjs
import { Background, foreground, blobs, findDie, readPips, findCup, trackCup } from '../js/see.js';
import { makeImg, table, drawDie, drawCup, drawShadow, drawArm, finish, reseed, TABLES } from './render.mjs';

let fails = 0; const ok = (c, m) => { console.log((c ? '  ok  ' : '  FAIL') + ' ' + m); if (!c) fails++; };
let s0 = 5; const rnd = () => (s0 = (s0 * 16807) % 2147483647) / 2147483647;

console.log('Reading pips');
{
  const tables = ['wood', 'walnut', 'grey', 'felt', 'beige', 'black'];
  let right = 0, total = 0; const misses = {};
  for (const tk of tables) for (let n = 1; n <= 6; n++) for (let k = 0; k < 12; k++) {
    reseed(1000 + total); const img = makeImg(112, 112); table(img, tk);
    const size = 34 + rnd() * 42;
    drawDie(img, { x: 56 + (rnd() - 0.5) * 14, y: 56 + (rnd() - 0.5) * 14, size, rot: rnd() * Math.PI / 2, n, light: 0.65 + rnd() * 0.5 });
    finish(img, { sigma: 2 + rnd() * 5, blur: rnd() < 0.5, gain: 0.85 + rnd() * 0.3 });
    const r = readPips(img); total++;
    if (r.n === n) right++; else { const key = `${tk} ${n}→${r.n} @${size.toFixed(0)}px`; misses[key] = 1; }
  }
  ok(right / total >= 0.97, `pip count right ${right}/${total} (${(100 * right / total).toFixed(1)}%) over 6 table colours, sizes 34-76 px, rotations, light, blur, noise`);
  if (right < total) console.log('     misses:', Object.keys(misses).slice(0, 12).join(', '));
  // a black die with white pips
  let rb = 0; for (let n = 1; n <= 6; n++) { reseed(77 + n); const img = makeImg(112, 112); table(img, 'beige'); drawDie(img, { x: 56, y: 56, size: 56, rot: 0.3, n, body: [30, 30, 34], pip: [240, 240, 235] }); finish(img); if (readPips(img).n === n) rb++; }
  ok(rb === 6, `black die with white pips on a light table: ${rb}/6`);
  // small dice: how small can it go?
  for (const size of [22, 26, 30]) {
    let r2 = 0; for (let n = 1; n <= 6; n++) for (let k = 0; k < 5; k++) { reseed(300 + n * 10 + k); const img = makeImg(112, 112); table(img, 'wood'); drawDie(img, { x: 56, y: 56, size, rot: rnd(), n }); finish(img, { blur: true }); if (readPips(img).n === n) r2++; }
    console.log(`     die ${size} px across in the crop: ${r2}/30`);
  }
}

console.log('Table, die and cup');
const W = 320, H = 180, DIE = 13, CUPR = 38;
function frame({ tk = 'wood', die = null, cup = null, arm = true, gain = 1, shadow = true }) {
  const img = makeImg(W, H); table(img, tk);
  if (die) drawDie(img, { ...die, size: DIE });
  if (cup) {
    if (shadow) drawShadow(img, { x: cup.x + 7, y: cup.y + 6, r: CUPR, k: 0.62 });
    drawCup(img, { x: cup.x, y: cup.y, r: CUPR });
    if (arm) drawArm(img, { hx: cup.x + 2, hy: cup.y + 4, ax: cup.x + 40, ay: H + 30, r: 17 });
  }
  finish(img, { gain, sigma: 3 }); return img;
}
for (const tk of ['wood', 'grey', 'beige']) {
  reseed(9); const bg = new Background(); for (let i = 0; i < 6; i++) bg.add(frame({ tk }));
  // die appears
  const f1 = foreground(frame({ tk, die: { x: 150, y: 90, n: 5, rot: 0.2 }, gain: 0.94 }), bg);
  const B = blobs(f1.mask, W, H); const d = findDie(B.list);
  ok(d && Math.hypot(d.cx - 150, d.cy - 90) < 2 && B.list.length <= 2, `${tk}: die found alone on the table (${B.list.length} blob${B.list.length > 1 ? 's' : ''}, exposure shifted 6%)`);
  // cup comes down over it, with an arm and a shadow
  const f2 = foreground(frame({ tk, cup: { x: 153, y: 88 } }), bg);
  const cup = findCup(f2.mask, W, H, [150, 90], Math.sqrt(d ? d.area : 169));
  ok(cup && Math.hypot(cup.x - 153, cup.y - 88) < 5 && Math.abs(cup.r - CUPR) < CUPR * 0.2, `${tk}: cup found at ${cup ? cup.x.toFixed(0) + ',' + cup.y.toFixed(0) : '–'} r ${cup ? cup.r.toFixed(1) : '–'} (true 153,88 r ${CUPR})`);
  // slide it around: fast loops, exposure drifting
  let pos = [153, 88], v = [0, 0], err = 0, worst = 0, n = 0;
  for (let i = 1; i <= 90; i++) {
    const t = i / 30, x = 160 + Math.sin(t * 3.1) * 75, y = 90 + Math.sin(t * 4.3) * 28;
    const f = foreground(frame({ tk, cup: { x, y }, gain: 1 + Math.sin(t) * 0.08 }), bg);
    const r = trackCup(f.mask, W, H, [pos[0] + v[0], pos[1] + v[1]], CUPR);
    v = [r.x - pos[0], r.y - pos[1]]; pos = [r.x, r.y];
    const e = Math.hypot(r.x - x, r.y - y); err += e; worst = Math.max(worst, e); n++;
  }
  ok(worst < CUPR * 0.25, `${tk}: tracked a fast-moving cup (up to ${(75 * 3.1 / DIE).toFixed(0)} die widths/s): mean error ${(err / n).toFixed(1)} px, worst ${worst.toFixed(1)} px (= ${(worst / DIE).toFixed(2)} die widths)`);
}
console.log(fails ? `\n${fails} FAILED` : '\nall passed');
process.exit(fails ? 1 : 0);
